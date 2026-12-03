"use strict";
const assert = require("node:assert/strict");
const Database = require("better-sqlite3-multiple-ciphers");
const projection = require("../electron/query-projection.cjs");
const fs = require("node:fs");
const vm = require("node:vm");
const main = fs.readFileSync(require.resolve("../electron/main.cjs"), "utf8");
const cleaner = main.slice(main.indexOf("  const cleanQueryInput ="), main.indexOf('  ipcMain.handle("query:page"'));
const cleanQueryInput = vm.runInNewContext(`${cleaner}; cleanQueryInput;`);
const db = new Database(":memory:");
db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
const prefix = "autoparts_inventory_v1::";
const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
const date = "2026-10-14";
const sales = [
  { id: "full", invoiceNumber: "S1", customerId: "a", total: 100, amountReceived: 0, remaining: 0 },
  { id: "partial", invoiceNumber: "S2", customerId: "a", total: 100, amountReceived: 40, remaining: 40 },
  { id: "fraction", invoiceNumber: "S3", customerId: "b", total: 0.3, amountReceived: 0.1, remaining: 0.154 },
  { id: "cancelled", invoiceNumber: "S4", customerId: "b", total: 50, amountReceived: 50, remaining: 0, cancelled: true },
].map((row) => ({ ...row, date, customerName: row.customerId, lines: [] }));
const returns = [
  { id: "r1", originalInvoiceId: "full", total: 100 },
  { id: "r2", originalInvoiceId: "partial", total: 20 },
  { id: "r3", originalInvoiceId: "fraction", total: 0.04 },
  { id: "r4", originalInvoiceId: "fraction", total: 0.006 },
  { id: "r5", originalInvoiceId: "cancelled", total: 10 },
].map((row) => ({ ...row, date: "2026-10-15", returnNumber: row.id, lines: [] }));
put.run(`${prefix}salesInvoices`, JSON.stringify(sales), date);
put.run(`${prefix}salesReturns`, JSON.stringify(returns), date);
projection.runUpgrade(db);
const report = (input = {}) => projection.queryPage(db, "salesInvoices", cleanQueryInput({ salesNet: true, from: date, to: date, ...input }));
assert.deepEqual(report().totals, { total: 80.254, paid: 40.1, remaining: 40.154, returns: 120.046 });
assert.equal(report({ salesMetric: "total" }).total, 2);
assert.equal(report({ salesMetric: "returns" }).total, 3);
assert.equal(report({ salesMetric: "received" }).total, 2);
assert.equal(report({ salesMetric: "remaining" }).total, 2);
assert.equal(report({ partyId: "a" }).totals.total, 80);
assert.deepEqual(report({ pageSize: 1, page: 1, salesMetric: "returns" }).rows.map((row) => row.id), ["full"]);
assert.deepEqual(report({ salesMetric: "returns" }).totals, report().totals, "drilldown must not alter summary totals");
// A live return edit updates the next query without rebuilding or restarting.
const entries = { [`${prefix}salesReturns`]: JSON.stringify(returns.map((row) => row.id === "r2" ? { ...row, total: 30 } : row)) };
db.transaction(() => {
  const previous = projection.captureChangedEntities(db, entries);
  put.run(`${prefix}salesReturns`, entries[`${prefix}salesReturns`], `${date}T12:00:00Z`);
  projection.syncChangedEntities(db, entries, previous);
})();
assert.equal(report().totals.total, 70.254);
assert.equal(report().totals.remaining, 30.154);
assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
db.close();
console.log(JSON.stringify({ ok: true }));
