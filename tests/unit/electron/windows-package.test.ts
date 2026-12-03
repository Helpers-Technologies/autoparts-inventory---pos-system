import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { createPackage } from "@electron/asar";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { default: afterPack } = require("../../../scripts/electron-builder-after-pack.cjs");
const version = "10.5.8-rc.18";
const requiredModules = [
  "electron/sahl-mysql.cjs",
  "electron/sahl-staging.cjs",
  "electron/einvoicing/ipc.cjs",
  "electron/einvoicing/service.cjs",
  "electron/einvoicing/eta-eg-provider.cjs",
  "electron/einvoicing/zatca-sa-provider.cjs",
  "node_modules/mysql2/package.json",
  "node_modules/mysql2/promise.js",
];

beforeEach(() => { vi.stubEnv("HELPERS_EXE_SETTLE_MS", "0"); });
afterEach(() => { vi.unstubAllEnvs(); });

async function packagedApp(missing?: string) {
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
      await writeFile(target, file === "package.json" ? JSON.stringify({ version, main: "electron/main.cjs" }) : file);
    }
    await mkdir(resources, { recursive: true });
    await writeFile(path.join(appOutDir, "PartFlow.exe"), "");
    await createPackage(source, archive);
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
  "electron/sahl-staging.cjs",
  "electron/einvoicing/ipc.cjs",
  "node_modules/mysql2/promise.js",
])("rejects a Windows package missing %s", async missing => {
  await expect(packagedApp(missing)).rejects.toThrow(missing);
});

it("stores the digest of a complete Windows package", async () => {
  const { actual, expected } = await packagedApp();
  expect(actual).toBe(expected);
});
