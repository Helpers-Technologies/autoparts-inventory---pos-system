"use strict";
// Execute the production storage:set handler with real authorization and
// projections against isolated SQLite. No application window or user DB.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Database = require("better-sqlite3-multiple-ciphers");
const projection = require("../electron/query-projection.cjs");
const policy = require("../electron/storage-mutation-policy.cjs");
const { assertCashAggregate } = require("../electron/cash-aggregate-safety.cjs");
const db = new Database(":memory:");
db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
const P = policy.PREFIX;
const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
const read = (key) => db.prepare("SELECT value FROM kv_store WHERE key=?").get(key)?.value;
const readPending = (rows, key) => Object.hasOwn(rows, key) ? rows[key] : read(key);
put.run(P + "cashEntries", '"__partflow_chunked__"', "seed");
put.run(P + "cashEntries#meta", JSON.stringify({ chunks: 1, size: 500, total: 1 }), "seed");
put.run(P + "cashEntries#0000", JSON.stringify([{ id: "cash", date: "2026-10-13", type: "adjustment", amount: 0.004, description: "seed" }]), "seed");
projection.runUpgrade(db);
let user = { id: "owner", role: "owner" };
const handlers = new Map();
const context = vm.createContext({
  ipcMain: { handle: (name, callback) => handlers.set(name, callback) },
  isRendererStorageKey: (key) => Boolean(policy.describeKey(key)),
  canMutateRendererStorage: () => Boolean(user),
  hasOwnerSession: () => user?.role === "owner",
  describeRendererMutationKey: policy.describeKey,
  authorizedRendererRows: (_event, rows) => policy.authorizeStorageBatch(rows, { user, read }),
  assertPendingAccountingIntegrity: (rows) => assertCashAggregate(db, rows, (name, pending) => policy.readCollection(name, (key) => readPending(pending, key)), readPending),
  openDatabase: () => db, queryProjection: projection, STORE_PREFIX: P,
  storageSet: (key, value) => { put.run(key, value, "write"); return true; },
  storageRemove: (key) => { db.prepare("DELETE FROM kv_store WHERE key=?").run(key); return true; },
  cleanupMfaForMissingUsers: () => {}, HW_E2E: false,
});
const source = fs.readFileSync(path.join(__dirname, "../electron/main.cjs"), "utf8");
const start = source.indexOf('  ipcMain.handle("storage:set"');
const end = source.indexOf('  ipcMain.handle("storage:clear-prefix"', start);
assert(start > 0 && end > start);
vm.runInContext(source.slice(start, end), context);
const event = { sender: { id: 1 } };
const report = () => projection.dashboard(db, { cash: true }, new Date("2026-10-13T12:00:00"));
assert.equal(report().stats.cashBalance, 0.004);
const next = JSON.stringify([{ id: "cash", date: "2026-10-13", type: "adjustment", amount: 0.007, description: "changed" }]);
assert.equal(handlers.get("storage:set")(event, P + "cashEntries#0000", next), true);
assert.equal(report().stats.cashBalance, 0.007);
assert.equal(projection.inspectUpgrade(db).completionValid, true);
const before = db.prepare("SELECT * FROM kv_store ORDER BY key").all();
user = null;
assert.equal(handlers.get("storage:set")(event, P + "cashEntries#0000", next), false);
assert.deepEqual(db.prepare("SELECT * FROM kv_store ORDER BY key").all(), before);
user = { id: "owner", role: "owner" };
const overflow = JSON.stringify([{ id: "cash", date: "2026-10-13", type: "adjustment", amount: 1e308 }, { id: "cash-2", date: "2026-10-13", type: "adjustment", amount: 1e308 }]);
assert.equal(handlers.get("storage:set")(event, P + "cashEntries#0000", overflow), false);
assert.deepEqual(db.prepare("SELECT * FROM kv_store ORDER BY key").all(), before);
assert.equal(report().stats.cashBalance, 0.007);
// Maintenance removal must invalidate the previous financial snapshot.
assert.equal(handlers.get("storage:remove")(event, P + "cashEntries#0000"), true);
assert.throws(report, /projection_upgrade_required/);
assert.equal(projection.inspectUpgrade(db).completionValid, false);
// Normal persistence continues to reject a collection with a missing chunk;
// owner maintenance must clear the broken base/manifest before replacement.
assert.equal(handlers.get("storage:set")(event, P + "cashEntries#meta", JSON.stringify({ chunks: 0, size: 500, total: 0 })), false);
assert.equal(handlers.get("storage:remove")(event, P + "cashEntries#meta"), true);
assert.equal(handlers.get("storage:remove")(event, P + "cashEntries"), true);
assert.equal(handlers.get("storage:set")(event, P + "cashEntries", "[]"), true);
projection.runUpgrade(db);
assert.equal(report().stats.cashBalance, 0);
assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
db.close();
console.log(JSON.stringify({ ok: true, cases: ["production-storage-set", "single-chunk-live-report", "authorization", "rejected-overflow-has-no-writes", "maintenance-removal-invalidates-report"] }));
