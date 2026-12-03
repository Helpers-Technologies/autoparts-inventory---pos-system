import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";

it("RC-REAL-02: exact party balances survive incremental updates, rebuilds and a v10 upgrade", () => {
  const output = execFileSync(path.resolve("node_modules/.bin/electron.cmd"), ["scripts/rc-party-balance-smoke.cjs"], {
    cwd: process.cwd(), env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8", shell: process.platform === "win32", timeout: 30_000,
  });
  expect(JSON.parse(output.trim())).toMatchObject({ ok: true, version: expect.any(Number) });
});
