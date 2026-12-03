import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";
it("commits driver payout and delivery receipt once, with permission checks and rollback", () => {
  const output = execFileSync(path.resolve("node_modules/.bin/electron.cmd"), ["scripts/driver-delivery-settlement-smoke.cjs"], {
    cwd: process.cwd(), encoding: "utf8", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, shell: process.platform === "win32", timeout: 30_000,
  });
  expect(JSON.parse(output.trim()).ok).toBe(true);
});
