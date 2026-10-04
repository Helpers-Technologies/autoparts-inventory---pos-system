import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";

it("restores an encrypted archive through production IPC into isolated SQLite", () => {
  const repo = process.cwd();
  const electron = path.join(repo, "node_modules", ".bin", process.platform === "win32" ? "electron.cmd" : "electron");
  const output = execFileSync(electron, ["scripts/cloud-archive-restore-smoke.cjs"], {
    cwd: repo, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8", shell: process.platform === "win32", timeout: 30_000,
  });
  expect(JSON.parse(output)).toMatchObject({ ok: true, integrity: "ok" });
});
