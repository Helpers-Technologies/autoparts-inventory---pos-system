const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { runInNewContext } = require("node:vm");

const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_SETTLE_MS = 3500;
// Release rc.16 and License Studio use this public-key fingerprint.
const RELEASE_LICENSE_BASELINE_SHA256 = "d91dd95095f3e3625867e753b2d9c17e1d103b7206f025bb2527c4f14baceee5";

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function canOpenForWrite(filePath) {
  let handle;
  try {
    handle = await fs.open(filePath, "r+");
    return true;
  } catch (error) {
    if (error && (error.code === "EBUSY" || error.code === "EPERM" || error.code === "EACCES")) {
      return false;
    }
    throw error;
  } finally {
    if (handle) await handle.close();
  }
}

async function waitForWritable(filePath) {
  const timeoutMs = Number(process.env.HELPERS_EXE_UNLOCK_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  const settleMs = Number(process.env.HELPERS_EXE_SETTLE_MS || DEFAULT_SETTLE_MS);
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (await canOpenForWrite(filePath)) {
      if (settleMs > 0) await delay(settleMs);
      return;
    }
    await delay(500);
  }

  throw new Error(
    `Timed out waiting for packaged executable to become writable: ${filePath}. ` +
      "Close any running packaged app and retry npm run dist:win."
  );
}

async function hashFile(filePath) {
  const hash = crypto.createHash("sha256");
  const handle = await fs.open(filePath, "r");
  try {
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

function verifyPackagedLicenseKeys(raw) {
  const expected = process.env.PARTFLOW_RELEASE_LICENSE_BASELINE_SHA256 ?? RELEASE_LICENSE_BASELINE_SHA256;
  if (!/^[0-9a-f]{64}$/i.test(expected)) throw new Error("Expected a SHA-256 Windows license key fingerprint");
  const compiled = { exports: {} };
  runInNewContext(raw.toString("utf8"), { module: compiled, process: { env: {} } }, {
    filename: "electron/license-public-key.cjs",
    timeout: 1000,
    contextCodeGeneration: { strings: false, wasm: false },
  });
  const { LICENSE_PUBLIC_KEY, LICENSE_PUBLIC_KEYS } = compiled.exports;
  const keys = Array.isArray(LICENSE_PUBLIC_KEYS) ? LICENSE_PUBLIC_KEYS : [LICENSE_PUBLIC_KEY];
  const fingerprints = keys.map(key => {
    if (typeof key !== "string" || !key.trim().startsWith("-----BEGIN PUBLIC KEY-----")) {
      throw new Error("The packaged license keys must be public PEM keys");
    }
    try {
      const publicKey = crypto.createPublicKey(key);
      if (publicKey.asymmetricKeyType !== "ed25519") throw new Error("Expected Ed25519");
      const spki = publicKey.export({ type: "spki", format: "der" });
      return crypto.createHash("sha256").update(spki).digest("hex");
    } catch (cause) {
      throw new Error("The packaged license keys must be valid Ed25519 public keys", { cause });
    }
  });
  if (!fingerprints.includes(expected.toLowerCase())) {
    throw new Error("The installer must preserve the existing Windows license key");
  }
}

async function verifyPackagedEntrypoints(asarPath, expectedVersion) {
  const { extractFile, statFile } = await import("@electron/asar");
  const files = [
    "package.json",
    "electron/main.cjs",
    "electron/preload.cjs",
    "electron/license-public-key.cjs",
    "dist/index.html",
    "electron/sahl-mysql.cjs",
    "electron/print-template.cjs",
    "electron/sahl-catalog-reconciliation.cjs",
    "electron/sahl-staging.cjs",
    "electron/lan-cert.cjs",
    "electron/lan-network.cjs",
    "electron/installments-cheques.cjs",
    "electron/einvoicing/ipc.cjs",
    "electron/einvoicing/service.cjs",
    "electron/einvoicing/eta-eg-provider.cjs",
    "electron/einvoicing/zatca-sa-provider.cjs",
    "node_modules/mysql2/package.json",
    "node_modules/mysql2/promise.js",
    "node_modules/argon2/argon2.cjs",
    "node_modules/@phc/format/index.js",
    "node_modules/node-gyp-build/index.js",
    "node_modules/node-gyp-build/node-gyp-build.js",
  ];
  for (const name of files) {
    const archiveEntry = path.normalize(name);
    let raw, expectedHash;
    try {
      raw = extractFile(asarPath, archiveEntry);
      expectedHash = statFile(asarPath, archiveEntry).integrity?.hash;
    } catch (cause) {
      throw new Error(`Cannot read required ASAR file ${name}`, { cause });
    }
    const actualHash = crypto.createHash("sha256").update(raw).digest("hex");
    if (!expectedHash || actualHash !== expectedHash) throw new Error(`Invalid ASAR content for ${name}`);
    if (name === "electron/license-public-key.cjs") verifyPackagedLicenseKeys(raw);
    if (name === "package.json") {
      const manifest = JSON.parse(raw.toString("utf8"));
      if (manifest.version !== expectedVersion || manifest.main !== "electron/main.cjs") {
        throw new Error("Packaged manifest version or entry point differs from the build");
      }
    }
  }
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;

  const exePath = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.exe`
  );

  await waitForWritable(exePath);

  // Signing hooks can run before app.asar exists in newer electron-builder
  // releases. Generate the startup integrity sidecar here, after packaging has
  // completed, so every supported builder version puts it in the final app and
  // installer payload.
  const resourcesDir = path.join(context.appOutDir, "resources");
  const asarPath = path.join(resourcesDir, "app.asar");
  const integrityPath = path.join(resourcesDir, "asar-integrity.sha256");
  await verifyPackagedEntrypoints(asarPath, context.packager.appInfo.version);
  const hash = await hashFile(asarPath);
  await fs.writeFile(integrityPath, `${hash}\n`, "utf8");
  console.log(`[after-pack] wrote asar-integrity.sha256 (${hash.slice(0, 12)}...)`);
};
