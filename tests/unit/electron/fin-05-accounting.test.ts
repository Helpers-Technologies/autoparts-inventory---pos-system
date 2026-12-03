import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
describe("exact cash projection", () => {
  it("updates reports atomically through the production single-key storage handler", () => {
    const output = execFileSync(path.resolve("node_modules/.bin/electron.cmd"), ["scripts/fin-05-storage-ipc-smoke.cjs"], {
      cwd: process.cwd(), encoding: "utf8", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, shell: process.platform === "win32", timeout: 30_000,
    });
    expect(JSON.parse(output.trim()).ok).toBe(true);
  });
  it("preserves fractional cash through large offsets, live edits and rollback", () => {
    const output = execFileSync(path.resolve("node_modules/.bin/electron.cmd"), ["scripts/fin-05-accounting-smoke.cjs"], {
      cwd: process.cwd(), encoding: "utf8", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, shell: process.platform === "win32", timeout: 30_000,
    });
    expect(JSON.parse(output.trim()).ok).toBe(true);
  });
});
