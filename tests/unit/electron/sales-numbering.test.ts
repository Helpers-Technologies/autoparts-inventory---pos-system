import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";

it("repairs placeholder invoice numbers atomically without changing money, stock, IDs or valid numbers", () => {
  const electron = path.join(process.cwd(), "node_modules", ".bin", process.platform === "win32" ? "electron.cmd" : "electron");
  const output = execFileSync(electron, ["scripts/sales-numbering-smoke.cjs"], {
    cwd: process.cwd(), env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8", shell: process.platform === "win32", timeout: 30_000,
  });
  expect(JSON.parse(output)).toMatchObject({ ok: true, legacy: true, chunks: true, idempotent: true, rollback: true, references: true });
});
