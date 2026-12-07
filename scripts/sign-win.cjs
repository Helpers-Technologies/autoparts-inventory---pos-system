// Custom Windows code-signing hook for electron-builder.
//
// It exists to work around two problems specific to this project's environment:
//
//  1. asar-integrity crash: electron-builder (v26) + Electron 39 embed an
//     asar-integrity hash that does not match what Electron recomputes at
//     runtime, so the packaged app dies on launch with
//     "FATAL ... Integrity check failed for asar archive". electron-builder
//     ignores `electronFuses.enableEmbeddedAsarIntegrityValidation: false`
//     and force-enables the validation fuse. This hook runs AFTER
//     electron-builder's @electron/fuses step (signing is the last per-file
//     step), so flipping the fuse off here on the main app executable sticks.
//
//  2. unreachable timestamp server: some build machines cannot reach the public
//     RFC-3161 timestamp servers. We now TRY each known TSA in turn (so the
//     signature keeps validating after the cert expires when the build host has
//     connectivity) and only fall back to signing WITHOUT a timestamp if every
//     TSA is unreachable — that fallback preserves the previous behaviour and
//     stays valid until the cert expires.
//
// Signing itself supports two modes, chosen automatically:
//  - Store-based (the developer's own machine): the cert is already imported
//    into the local certificate store, referenced by SHA1 thumbprint.
//  - File-based (CI): when WIN_CSC_LINK (path to a .pfx) and
//    WIN_CSC_KEY_PASSWORD are set, sign directly from that file instead —
//    lets a runner sign without importing anything into a cert store first.
//
// Configured via package.json -> build.win.signtoolOptions.sign.

const { existsSync, readdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");

const CERT_SHA1 = "E950B2D3C22831B0EDE52E0F69D7C0C422BCBE02";
const MAIN_EXE_NAME = "PartFlow.exe"; // must match package.json build.productName

// Public RFC-3161 timestamp authorities, tried in order. A timestamped
// signature stays valid after the signing certificate expires.
const TIMESTAMP_URLS = [
  "http://timestamp.digicert.com",
  "http://timestamp.sectigo.com",
  "http://time.certum.pl",
  "http://tsa.starfieldtech.com",
];

// Where signtool.exe may live. Both locations used to be hardcoded down to
// one SDK build number and one developer's home directory, so installing any
// other Windows SDK version — or building as a different user — found nothing
// and silently shipped an UNSIGNED installer. The only clue was one warning
// line in a very long build log. Everything below is discovered instead.
function signtoolCandidates() {
  const found = [];

  // Explicit override wins, for a machine that keeps it somewhere else.
  if (process.env.SIGNTOOL_PATH) found.push(process.env.SIGNTOOL_PATH);

  // Windows SDK: .../Windows Kits/10/bin/<version>/<arch>/signtool.exe.
  // Newest version first so a freshly installed SDK is preferred.
  for (const programFiles of [
    process.env["ProgramFiles(x86)"],
    process.env.ProgramFiles,
  ]) {
    const binDir = programFiles
      ? path.join(programFiles, "Windows Kits", "10", "bin")
      : null;
    if (!binDir || !existsSync(binDir)) continue;
    const versions = readdirSync(binDir)
      .filter((name) => /^10\./.test(name))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      for (const arch of ["x64", "x86"]) {
        found.push(path.join(binDir, version, arch, "signtool.exe"));
      }
    }
  }

  // electron-builder ships its own copy in the winCodeSign cache — any
  // version of it, not just the one that happened to be cached in 2026.
  const cacheRoot = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "electron-builder", "Cache", "winCodeSign")
    : null;
  if (cacheRoot && existsSync(cacheRoot)) {
    for (const entry of readdirSync(cacheRoot)) {
      for (const arch of ["x64", "x86"]) {
        found.push(path.join(cacheRoot, entry, "windows-10", arch, "signtool.exe"));
      }
    }
  }

  return found;
}

function findSigntool() {
  return signtoolCandidates().find((candidate) => existsSync(candidate)) ?? null;
}

const VENDOR_SIGNED_SUPPORT_BINARIES = new Set(["anydesk.exe", "rustdesk.exe", "teamviewerqs.exe"]);

exports.default = async function sign(configuration) {
  const file = configuration.path;
  if (VENDOR_SIGNED_SUPPORT_BINARIES.has(path.basename(file).toLowerCase())) {
    console.log(`[sign-win] preserving original vendor signature for ${path.basename(file)}`);
    return;
  }

  // Disable the broken asar-integrity validation fuse on the main app exe only.
  // Flipping a fuse rewrites the PE, so it must happen before we sign the file.
  if (path.basename(file) === MAIN_EXE_NAME) {
    await flipFuses(file, {
      version: FuseVersion.V1,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
      resetAdHocDarwinSignature: false,
    });
    console.log(`[sign-win] disabled asar-integrity fuse on ${MAIN_EXE_NAME}`);

    // Compensating control for the disabled fuse above: write a sibling hash
    // of app.asar that electron/main.cjs verifies at startup (see
    // verifyAsarIntegrityOrExit). Weaker than the real fuse — it only catches
    // accidental corruption / naive tampering, not a motivated attacker who
    // also patches the check out of a modified archive — but it's better than
    // nothing while the upstream electron-builder/Electron bug is unfixed.
    const resourcesDir = path.join(path.dirname(file), "resources");
    const asarPath = path.join(resourcesDir, "app.asar");
    if (existsSync(asarPath)) {
      const hash = createHash("sha256").update(readFileSync(asarPath)).digest("hex");
      writeFileSync(path.join(resourcesDir, "asar-integrity.sha256"), `${hash}\n`, "utf8");
      console.log(`[sign-win] wrote asar-integrity.sha256 (${hash.slice(0, 12)}...)`);
    } else {
      console.warn(`[sign-win] app.asar not found at ${asarPath} — skipping integrity hash`);
    }
  }

  const requireSigning = process.env.CI === "true" || process.env.PARTFLOW_REQUIRE_SIGNING === "1";
  const signtool = findSigntool();
  const baseName = path.basename(file);

  // No signtool binary at all on this machine.
  if (!signtool) {
    const msg = `[sign-win] signtool.exe not found — skipping signature for ${baseName} (unsigned build)`;
    if (requireSigning) {
      throw new Error(`${msg} (signing required in CI / PARTFLOW_REQUIRE_SIGNING=1)`);
    }
    console.warn(msg);
    return;
  }

  // File-based (CI) if a pfx + password were provided via env, otherwise
  // fall back to store-based (the developer's own machine, by thumbprint).
  const cscLink = process.env.WIN_CSC_LINK;
  const cscPassword = process.env.WIN_CSC_KEY_PASSWORD;
  const identityArgs = cscLink && cscPassword
    ? ["/f", cscLink, "/p", cscPassword]
    : ["/sha1", CERT_SHA1];

  // Try each timestamp authority; fall back to an untimestamped signature only
  // if all of them are unreachable (preserves the previous build behaviour).
  let timestamped = false;
  for (const tsUrl of TIMESTAMP_URLS) {
    try {
      execFileSync(
        signtool,
        ["sign", ...identityArgs, "/fd", "sha256", "/tr", tsUrl, "/td", "sha256", file],
        { stdio: "pipe" }
      );
      timestamped = true;
      console.log(`[sign-win] signed ${baseName} (timestamped via ${tsUrl})`);
      break;
    } catch {
      console.warn(`[sign-win] timestamp server unreachable: ${tsUrl} — trying next…`);
    }
  }

  if (!timestamped) {
    try {
      execFileSync(
        signtool,
        ["sign", ...identityArgs, "/fd", "sha256", file],
        { stdio: "pipe" }
      );
      console.warn(
        `[sign-win] signed ${baseName} WITHOUT a timestamp (no TSA reachable) — ` +
          `signature stops validating once the certificate expires.`
      );
    } catch (error) {
      // signtool.exe exists (e.g. it ships with the Windows SDK on GitHub's
      // windows-latest runners) but the certificate itself isn't in this
      // machine's store — e.g. any machine that isn't the developer's own.
      // When CI=true or PARTFLOW_REQUIRE_SIGNING=1, fail closed so unsigned
      // release artifacts are never shipped silently.
      const detail = error && error.stderr ? error.stderr.toString().trim() : String(error);
      const msg = `[sign-win] signing certificate not available — skipping signature for ${baseName} (unsigned build). signtool said: ${detail}`;
      if (requireSigning) {
        throw new Error(`${msg} (signing required in CI / PARTFLOW_REQUIRE_SIGNING=1)`);
      }
      console.warn(msg);
    }
  }
};
