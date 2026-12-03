import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { provisionSahlReadAccount } = require("../../../electron/sahl-mysql.cjs");
const target = { found: true, host: "localhost", port: 3307, database: "sahl_test" };
const credentials = { user: "synthetic_admin", password: "synthetic-password" };

function setup() {
  const grants = ["GRANT USAGE ON *.* TO reader", "GRANT SELECT (`id`, `title`) ON sahl_test.items TO reader"];
  const administrator = {
    query: vi.fn(async (sql: string) => sql.includes("information_schema.COLUMNS") ? [[
      { table_name: "items", column_name: "id" },
      { table_name: "items", column_name: "title" },
      { table_name: "items", column_name: "password" },
      { table_name: "users", column_name: "pass" },
    ]] : [[]]),
    end: vi.fn(),
  };
  const reader = {
    query: vi.fn(async (sql: string) => sql === "SHOW GRANTS" ? [grants.map(value => ({ grant: value }))] : [[]]),
    end: vi.fn(),
  };
  const connect = vi.fn(async (config: { user: string }) => config.user === credentials.user ? administrator : reader);
  return { grants, administrator, reader, connect, saveProfile: vi.fn() };
}

it("provisions a local account with only importer columns and stores the tested reader profile", async () => {
  const test = setup();
  await expect(provisionSahlReadAccount(credentials, { target, ...test })).resolves.toEqual({ reused: false });
  const [configuration, readerConfiguration] = test.connect.mock.calls.map(([config]) => config);
  expect(configuration).toMatchObject({ host: "127.0.0.1", port: 3307, database: "sahl_test", user: credentials.user });
  expect(readerConfiguration.user).toMatch(/^sahl_reader_[a-f0-9]+$/);
  const ddl = test.administrator.query.mock.calls.map(([sql]) => sql);
  expect(ddl.filter(sql => sql.startsWith("GRANT"))).toEqual([
    "GRANT SELECT (`id`, `title`) ON `sahl_test`.`items` TO ?@?",
  ]);
  expect(test.reader.query).toHaveBeenCalledWith("SHOW GRANTS");
  expect(test.saveProfile).toHaveBeenCalledWith(expect.objectContaining({ user: readerConfiguration.user, database: "sahl_test" }));
  expect(test.saveProfile).not.toHaveBeenCalledWith(expect.objectContaining({ password: credentials.password }));
  expect(test.administrator.end).toHaveBeenCalledOnce();
  expect(test.reader.end).toHaveBeenCalledOnce();
});

it("reuses a working profile and removes only a newly created account if saving fails", async () => {
  const reused = setup();
  const existing = { host: "127.0.0.1", port: 3307, database: "sahl_test", user: "original-reader", password: "reader-password" };
  await expect(provisionSahlReadAccount(credentials, { target, existing, ...reused })).resolves.toEqual({ reused: true });
  expect(reused.administrator.query).not.toHaveBeenCalled();
  expect(reused.saveProfile).not.toHaveBeenCalled();

  const failed = setup();
  failed.saveProfile.mockImplementation(() => { throw new Error("write failed"); });
  await expect(provisionSahlReadAccount(credentials, { target, ...failed })).rejects.toThrow("sahl_mysql_profile_save_failed");
  const generatedUser = failed.connect.mock.calls[1][0].user;
  expect(failed.administrator.query).toHaveBeenCalledWith("DROP USER ?@?", [generatedUser, "127.0.0.1"]);
});

it("rejects an undetected or remote server before opening an administrative connection", async () => {
  const test = setup();
  for (const invalid of [{ ...target, found: false }, { ...target, host: "example.test" }]) {
    await expect(provisionSahlReadAccount(credentials, { target: invalid, ...test })).rejects.toThrow("sahl_read_account_local_required");
  }
  expect(test.connect).not.toHaveBeenCalled();
});
