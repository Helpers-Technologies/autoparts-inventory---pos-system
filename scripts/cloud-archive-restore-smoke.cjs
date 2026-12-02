"use strict";
// Isolated SQLite + the production IPC handlers. No user DB or network access.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const Database = require("better-sqlite3-multiple-ciphers");
const projection = require("../electron/query-projection.cjs");
const restore = require("../electron/cloud-archive-restore.cjs");
const policy = require("../electron/storage-mutation-policy.cjs");
const { encryptBackupWithPassphrase, decryptBackupWithPassphrase } = require("../electron/backup-crypto.cjs");
const P = policy.PREFIX;
const db = new Database(":memory:");
db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
projection.createSchema(db);
const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
const owner = { id: "owner", role: "owner", username: "admin" };
const product = { id: "p1", name: "Filter", quantity: 5 };
const purchase = { id: "old-purchase", invoiceNumber: "PUR-1", supplierId: "v1", supplierName: "Vendor", date: "2026-10-01", total: 100, amountPaid: 20, remaining: 80, lines: [{ productId: "p1", quantity: 1, price: 100 }] };
const chunk = (name, rows) => ({
  [P + name]: '"__partflow_chunked__"',
  [P + name + "#meta"]: JSON.stringify({ chunks: Math.ceil(rows.length / 500), size: 500, total: rows.length }),
  ...(rows.length ? { [P + name + "#0000"]: JSON.stringify(rows) } : {}),
});
const state = {
  ...chunk("products", [product]), ...chunk("purchaseInvoices", [purchase]),
  ...chunk("salesInvoices", []), ...chunk("stockMovements", []), ...chunk("cashEntries", []),
  [P + "settings"]: JSON.stringify({ companyName: "Archived Shop", currency: "EGP", openingBalance: 0 }),
  [P + "users"]: JSON.stringify([owner]),
  [P + "branches"]: JSON.stringify([{ id: "archived-branch", name: "Branch" }]),
  ...chunk("branchStocks", [{ branchId: "archived-branch", productId: "p1", quantity: 5 }]),
};
const secret = "isolated owner passphrase";
const envelope = encryptBackupWithPassphrase(JSON.stringify({ archiveVersion: 1, state, capturedAt: "2026-10-01", appVersion: "10.5.6" }), secret);
const parsed = JSON.parse(decryptBackupWithPassphrase(envelope, secret));
const archive = { ok: true, ...parsed, keyCount: Object.keys(state).length };
put.run(P + "products", JSON.stringify([{ ...product, quantity: 99 }]), "now");
put.run(P + "purchaseInvoices", "[]", "now");
put.run(P + "salesReturns", "[]", "now");
put.run(P + "products#0009", JSON.stringify([{ id: "stale", quantity: 1 }]), "now");
put.run(P + "users", JSON.stringify([owner]), "now");
put.run("__license_token", "local-licence", "now");
put.run(P + "auth", "protected-session", "now");
const read = key => db.prepare("SELECT value FROM kv_store WHERE key=?").get(key)?.value ?? null;
const snapshot = () => db.prepare("SELECT * FROM kv_store ORDER BY key").all();
assert.throws(() => policy.authorizeStorageBatch({ [P + "purchaseInvoices"]: state[P + "purchaseInvoices"], [P + "purchaseInvoices#meta"]: state[P + "purchaseInvoices#meta"], [P + "purchaseInvoices#0000"]: state[P + "purchaseInvoices#0000"] }, { user: owner, read }), /purchase_requires_authoritative_command/);

const handlers = new Map();
const sessions = new Map([[1, owner]]);
const context = vm.createContext({
  ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
  getSessionUser: event => sessions.get(event.sender.id),
  fetchCloudArchive: async () => context.nextArchive,
  nextArchive: archive,
  prepareCloudArchiveRestore: restore.prepareCloudArchiveRestore,
  commitCloudArchiveRestore: restore.commitCloudArchiveRestore,
  archiveRestoreErrorCode: restore.archiveRestoreErrorCode,
  normalizeRendererStorageValue: (_key, value) => value,
  BRANCHES_STORAGE_KEY: P + "branches",
  getBranchLicenseStatusInternal: () => ({ branchLimit: 2 }),
  openDatabase: () => db, queryProjection: projection,
  cleanupMfaForMissingUsers: () => {},
  rendererSessions: sessions, rendererFinancialRevisions: new Map([[1, 5]]), financialRevision: 5,
  cloudArchiveInFlight: false, cloudArchiveRestoreInFlight: false,
  console: { log: () => {}, warn: () => {}, error: () => {} },
});
const source = fs.readFileSync(path.join(__dirname, "../electron/main.cjs"), "utf8");
const start = source.indexOf("  // ── Cloud archive ─");
const end = source.indexOf('  ipcMain.handle("license:list-mobile-devices"', start);
assert(start > 0 && end > start);
vm.runInContext(source.slice(start, end), context);
const event = { sender: { id: 1 } };
const payload = { passphrase: secret };

(async () => {
  const before = snapshot();
  const preview = await handlers.get("cloud-archive:preview-restore")(event, payload);
  assert.equal(preview.ok, true);
  assert.equal(preview.keyCount, Object.keys(state).length);
  assert.equal(preview.state, undefined);
  assert.deepEqual(snapshot(), before);

  context.nextArchive = { ...archive, state: { ...state, [P + "products#0000"]: "[]" } };
  const invalid = await handlers.get("cloud-archive:preview-restore")(event, payload);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error, "incomplete_archive");
  assert.deepEqual(snapshot(), before);

  context.nextArchive = { ok: false, error: "wrong_passphrase" };
  assert.equal((await handlers.get("cloud-archive:restore")(event, payload)).error, "wrong_passphrase");
  assert.equal(sessions.size, 1);
  assert.equal(context.cloudArchiveRestoreInFlight, false);
  assert.deepEqual(snapshot(), before);

  context.nextArchive = archive;
  context.cloudArchiveInFlight = true;
  assert.equal((await handlers.get("cloud-archive:restore")(event, payload)).error, "restore_in_progress");
  context.cloudArchiveInFlight = false;
  const result = await handlers.get("cloud-archive:restore")(event, payload);
  assert.equal(result.ok, true);
  assert.equal(result.requiresReload, true);
  assert.equal(read(P + "products#0009"), null);
  assert.equal(read(P + "salesReturns"), null);
  assert.equal(read("__license_token"), "local-licence");
  assert.equal(read(P + "auth"), "protected-session");
  assert.equal(policy.readCollection("products", read)[0].quantity, 5);
  assert.equal(policy.readCollection("purchaseInvoices", read)[0].id, "old-purchase");
  assert.equal(sessions.size, 0);
  assert.equal(context.rendererFinancialRevisions.size, 0);
  assert.equal(context.financialRevision, 6);
  assert.throws(() => policy.authorizeStorageBatch({ [P + "products"]: "[]" }, { user: context.getSessionUser(event), read }), /not_authorized/);
  projection.runUpgrade(db);
  assert.equal(projection.queryPage(db, "purchaseInvoices", { page: 0, pageSize: 30 }).rows[0].id, "old-purchase");
  const durable = snapshot();
  const changed = restore.prepareCloudArchiveRestore({ ...state, [P + "settings"]: JSON.stringify({ companyName: "Changed", currency: "EGP", openingBalance: 0 }) }, { user: owner });
  assert.throws(() => restore.commitCloudArchiveRestore(db, changed, () => { throw new Error("injected_transaction_failure"); }), /injected_transaction_failure/);
  assert.deepEqual(snapshot(), durable);
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  db.close();
  process.stdout.write(JSON.stringify({ ok: true, integrity: "ok", checks: ["encrypted-archive", "production-ipc", "historical-purchases", "preview-validation", "atomic-rollback", "stale-write-blocked", "projection", "protected-keys"] }));
})().catch(error => { console.error(error); process.exitCode = 1; });
