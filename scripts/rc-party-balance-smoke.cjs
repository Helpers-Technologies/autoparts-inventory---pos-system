"use strict";
const assert = require("node:assert/strict");
const Database = require("better-sqlite3-multiple-ciphers");
const projection = require("../electron/query-projection.cjs");
const db = new Database(":memory:");
db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
const prefix = "autoparts_inventory_v1::";
const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
let revision = 0;
function write(entity, rows) {
  const entries = { [prefix + entity]: JSON.stringify(rows) };
  db.transaction(() => {
    const previous = projection.captureChangedEntities(db, entries);
    put.run(prefix + entity, entries[prefix + entity], String(++revision));
    projection.syncChangedEntities(db, entries, previous);
  })();
}
projection.runUpgrade(db);
for (const [entity, kind, partyKey] of [["salesInvoices", "customer", "customerId"], ["purchaseInvoices", "supplier", "supplierId"]]) {
  const invoice = (id, remaining, overpayment = 0, extra = {}) => ({ id, [partyKey]: "party", date: "2026-10-15", total: 0.1, remaining, overpayment, lines: [], ...extra });
  const rows = [invoice("a", 0.1), invoice("b", 0, 0.01)];
  const balance = () => projection.statement(db, kind, "party").balance;
  write(entity, rows);
  assert.equal(balance(), 0.09);
  rows[0].remaining = 0;
  write(entity, rows);
  assert.equal(balance(), -0.01, "incremental cancellation must preserve exactly one cent of credit");
  rows.push(invoice("offset", 0.01));
  write(entity, rows);
  assert.equal(balance(), 0, "offsetting one-cent debt must settle exactly");
  assert.equal(projection.duesParties(db, { kind, direction: "positive" }).rows.length, 0);
  assert.equal(projection.duesParties(db, { kind, direction: "negative" }).rows.length, 0);
  // Zero net with an open invoice stays available to statement/dues consumers.
  assert.equal(db.prepare("SELECT balance_exact FROM pf_party_balances WHERE entity=?").get(entity).balance_exact, "0");
  rows.push(invoice("tiny", 0.004));
  write(entity, rows);
  assert.equal(balance(), 0.004, "sub-cent amounts must not be rounded away");
  rows[rows.length - 1].cancelled = true;
  write(entity, rows);
  assert.equal(balance(), 0);
  if (kind === "customer") {
    rows.push(invoice("cod", 100, 0, { collectOnDelivery: true }));
    write(entity, rows);
    assert.equal(balance(), 0, "COD is excluded");
  }
  projection.rebuildEntity(db, entity);
  assert.equal(balance(), 0, "full rebuild agrees with incremental updates");
}
assert.equal(projection.dashboard(db, { customers: true, suppliers: true }, new Date("2026-10-15T12:00:00")).stats.receivables, 0);
assert.equal(projection.dashboard(db, { customers: true, suppliers: true }, new Date("2026-10-15T12:00:00")).stats.payables, 0);
const canonical = db.prepare("SELECT * FROM kv_store ORDER BY key").all();
// Simulate a v10 projection with the observed residual and no exact column.
db.prepare("UPDATE pf_party_balances SET balance=5.204170427930421e-18").run();
db.exec("ALTER TABLE pf_party_balances DROP COLUMN balance_exact");
db.prepare("UPDATE pf_query_projection_meta SET version=10").run();
db.prepare("UPDATE pf_projection_completion SET version=10").run();
projection.runUpgrade(db);
assert.equal(db.prepare("SELECT version FROM pf_projection_completion").get().version, projection.VERSION);
assert.equal(projection.statement(db, "customer", "party").balance, 0);
assert.equal(projection.statement(db, "supplier", "party").balance, 0);
assert.deepEqual(db.prepare("SELECT * FROM kv_store ORDER BY key").all(), canonical);
assert.equal(projection.inspectUpgrade(db).completionValid, true);
assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
db.close();
console.log(JSON.stringify({ ok: true, version: projection.VERSION, cases: ["customer-credit", "supplier-credit", "exact-zero", "sub-cent", "cancellation", "cod", "rebuild", "v10-upgrade-canonical-preserved"] }));
