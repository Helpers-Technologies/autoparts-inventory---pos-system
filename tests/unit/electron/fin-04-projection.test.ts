import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("financial report regressions from FIN-01/03", () => {
  it("reconciles returns, positive obligations and live canonical writes", () => {
    const electron = path.resolve("node_modules/.bin/electron.cmd");
    const output = execFileSync(electron, ["scripts/fin-04-projection-smoke.cjs"], {
      cwd: process.cwd(), env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      encoding: "utf8", shell: process.platform === "win32", timeout: 30_000,
    });
    expect(JSON.parse(output.trim())).toMatchObject({ ok: true, integrity: "ok" });
  });
});
