import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { finished } from "node:stream/promises";
import { createPackage } from "@electron/asar";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { default: afterPack } = require("../../../scripts/electron-builder-after-pack.cjs");
const version = "10.5.8-rc.21";
const { publicKey: expectedLicenseKey } = generateKeyPairSync("ed25519");
const { publicKey: unrelatedLicenseKey } = generateKeyPairSync("ed25519");

function licenseModule(key = expectedLicenseKey) {
  return 'module.exports = { LICENSE_PUBLIC_KEY: ' + JSON.stringify(key.export({ type: "spki", format: "pem" })) + ' };';
}
const requiredModules = [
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

beforeEach(() => {
  vi.stubEnv("HELPERS_EXE_SETTLE_MS", "0");
  vi.stubEnv("PARTFLOW_RELEASE_LICENSE_BASELINE_SHA256",
    createHash("sha256").update(expectedLicenseKey.export({ type: "spki", format: "der" })).digest("hex"));
});
afterEach(() => { vi.unstubAllEnvs(); });

async function packagedApp(missing?: string, packagedLicense = licenseModule()) {
  const root = await mkdtemp(path.join(tmpdir(), "partflow-asar-test-"));
  try {
    const source = path.join(root, "source");
    const appOutDir = path.join(root, "win-unpacked");
    const resources = path.join(appOutDir, "resources");
    const archive = path.join(resources, "app.asar");
    const license = "electron/license-public-key.cjs";
    const packageFiles = [
      "package.json", "electron/main.cjs", "electron/preload.cjs", license, "dist/index.html", ...requiredModules,
    ];
    for (const file of packageFiles) {
      if (file === missing) continue;
      const target = path.join(source, file);
      await mkdir(path.dirname(target), { recursive: true });
      const data = file === "package.json"
        ? JSON.stringify({ version, main: "electron/main.cjs" })
        : file === license ? packagedLicense : file;
      await writeFile(target, data);
    }
    await mkdir(resources, { recursive: true });
    await writeFile(path.join(appOutDir, "PartFlow.exe"), "");
    await finished(await createPackage(source, archive));
    await afterPack({
      electronPlatformName: "win32",
      appOutDir,
      packager: { appInfo: { productFilename: "PartFlow", version } },
    });
    return {
      actual: (await readFile(path.join(resources, "asar-integrity.sha256"), "utf8")).trim(),
      expected: createHash("sha256").update(await readFile(archive)).digest("hex"),
    };
  } finally {
    await rm(root, { recursive: true });
  }
}

it.each([
  "electron/sahl-mysql.cjs",
  "electron/print-template.cjs",
  "electron/sahl-catalog-reconciliation.cjs",
  "electron/sahl-staging.cjs",
  "electron/lan-cert.cjs",
  "electron/lan-network.cjs",
  "electron/installments-cheques.cjs",
  "electron/einvoicing/ipc.cjs",
  "node_modules/mysql2/promise.js",
  "node_modules/argon2/argon2.cjs",
  "node_modules/@phc/format/index.js",
  "node_modules/node-gyp-build/index.js",
  "node_modules/node-gyp-build/node-gyp-build.js",
])("rejects a Windows package missing %s", async missing => {
  await expect(packagedApp(missing)).rejects.toThrow(missing);
});

it("stores the digest of a complete Windows package", async () => {
  const { actual, expected } = await packagedApp();
  expect(actual).toBe(expected);
});

it("rejects a Windows package whose active key cannot verify existing licenses", async () => {
  await expect(packagedApp(undefined, licenseModule(unrelatedLicenseKey))).rejects.toThrow(/preserve the existing Windows license key/);
});

it("accepts licence rotation only when the app's verification keys retain the previous signer", async () => {
  const retained = [unrelatedLicenseKey, expectedLicenseKey].map(key => key.export({ type: "spki", format: "pem" }));
  const moduleWithBothKeys = 'module.exports = { LICENSE_PUBLIC_KEYS: ' + JSON.stringify(retained) + ' };';
  const { actual, expected } = await packagedApp(undefined, moduleWithBothKeys);
  expect(actual).toBe(expected);
});

it("rejects a malformed verification key even when the previous signer is also present", async () => {
  const keys = [expectedLicenseKey.export({ type: "spki", format: "pem" }), "invalid-key"];
  const moduleWithInvalidKey = 'module.exports = { LICENSE_PUBLIC_KEYS: ' + JSON.stringify(keys) + ' };';
  await expect(packagedApp(undefined, moduleWithInvalidKey)).rejects.toThrow(/public PEM keys/);
});

it("checks the packaged license key without inheriting signing variables from the build machine", async () => {
  const expected = JSON.stringify(expectedLicenseKey.export({ type: "spki", format: "pem" }));
  vi.stubEnv("AUTOPARTS_LICENSE_PUBLIC_KEY", unrelatedLicenseKey.export({ type: "spki", format: "pem" }).toString());
  const embedded = 'module.exports = { LICENSE_PUBLIC_KEY: process.env.AUTOPARTS_LICENSE_PUBLIC_KEY || ' + expected + ' };';
  const { actual, expected: packageHash } = await packagedApp(undefined, embedded);
  expect(actual).toBe(packageHash);
});
