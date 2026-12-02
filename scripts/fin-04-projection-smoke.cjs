"use strict";
const assert = require("node:assert/strict");
const Database = require("better-sqlite3-multiple-ciphers");
const projection = require("../electron/query-projection.cjs");
const db = new Database(":memory:");
db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
const prefix = "autoparts_inventory_v1::";
const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
const date = "2026-10-13";
const soldLine = { id: "line", productId: "part", productName: "Part", quantity: 2, price: 100, subtotal: 200, costPrice: 50 };
const collections = {
  products: [{ id: "part", name: "Part", quantity: 10, purchasePrice: 99 }],
  salesInvoices: [
    { id: "sale", invoiceNumber: "S1", date, customerId: "customer", total: 180, discount: 20, amountReceived: 0, remaining: 0, lines: [soldLine] },
    { id: "credit", invoiceNumber: "S2", date, customerId: "credit-customer", total: 100, amountReceived: 100, remaining: 0, overpayment: 100, lines: [] },
    { id: "debt", invoiceNumber: "S3", date, customerId: "debt-customer", total: 80, amountReceived: 0, remaining: 80, lines: [] },
    { id: "cod", invoiceNumber: "S4", date, customerId: "debt-customer", total: 50, amountReceived: 0, remaining: 50, collectOnDelivery: true, lines: [] },
  ],
  purchaseInvoices: [
    { id: "purchase-credit", invoiceNumber: "P1", date, supplierId: "credit-supplier", total: 100, amountPaid: 100, remaining: 0, overpayment: 100, lines: [] },
    { id: "purchase-debt", invoiceNumber: "P2", date, supplierId: "debt-supplier", total: 80, amountPaid: 0, remaining: 80, lines: [] },
  ],
  salesReturns: [{ id: "return", returnNumber: "R1", date, originalInvoiceId: "sale", customerId: "customer", total: 180, lines: [{ ...soldLine, id: "rl", sourceLineId: "line", price: 90, subtotal: 180, costPrice: undefined }] }],
};
for (const [entity, rows] of Object.entries(collections)) put.run(`${prefix}${entity}`, JSON.stringify(rows), `${date}T10:00:00Z`);
projection.runUpgrade(db);
const permissions = { sales: true, purchases: true, cash: true, customers: true, suppliers: true };
const report = () => projection.dashboard(db, permissions, new Date(`${date}T12:00:00`));
assert.equal(report().stats.grossProfitMonth, 0, "full discounted return reverses original COGS even when historical return cost is missing");
assert.equal(report().stats.receivables, 80, "one customer's credit cannot hide another customer's debt or include COD");
assert.equal(report().stats.payables, 80, "supplier credits are not negative obligations");
assert.equal(projection.inspectUpgrade(db).completionValid, true);
// Normal whole-array renderer writes remain readable without restart.
const next = [...collections.salesInvoices, { id: "new", invoiceNumber: "S5", date, customerId: "new-customer", total: 0.004, amountReceived: 0, remaining: 0.004, lines: [] }];
const entries = { [`${prefix}salesInvoices`]: JSON.stringify(next) };
db.transaction(() => {
  const previous = projection.captureChangedEntities(db, entries);
  put.run(`${prefix}salesInvoices`, entries[`${prefix}salesInvoices`], `${date}T11:00:00Z`);
  projection.syncChangedEntities(db, entries, previous);
})();
assert.equal(projection.inspectUpgrade(db).completionValid, true);
assert.equal(projection.statement(db, "customer", "new-customer", {}).balance, 0.004);
assert.equal(projection.catalogSearch(db, "customers", { q: "", limit: 5 }) instanceof Array, true);
assert.equal(report().stats.receivables, 80.004);
const { assertCashAggregate } = require("../electron/cash-aggregate-safety.cjs");
const readPending = (rows, key) => Object.hasOwn(rows, key) ? rows[key] : db.prepare("SELECT value FROM kv_store WHERE key=?").get(key)?.value;
const readPlain = (name, rows) => JSON.parse(readPending(rows, `${prefix}${name}`) || "[]");
assert.throws(() => assertCashAggregate(db, { [`${prefix}cashEntries`]: JSON.stringify([{ amount: 1e308 }, { amount: 1e308 }]) }, readPlain, readPending), /overflow/);
assert.doesNotThrow(() => assertCashAggregate(db, { [`${prefix}cashEntries`]: JSON.stringify([{ amount: 1e308 }, { amount: -1e308 }]) }, readPlain, readPending));
put.run(`${prefix}cashEntries`, '"__partflow_chunked__"', `${date}T12:00:00Z`);
put.run(`${prefix}cashEntries#meta`, JSON.stringify({ chunks: 1, size: 500, total: 1 }), `${date}T12:00:00Z`);
put.run(`${prefix}cashEntries#0000`, JSON.stringify([{ id: "cash", date, amount: 1e308 }]), `${date}T12:00:00Z`);
projection.rebuildEntity(db, "cashEntries");
const forbidHistoryScan = () => { throw new Error("unexpected_full_cash_history_scan"); };
assert.throws(() => assertCashAggregate(db, { [`${prefix}cashEntries#0000`]: JSON.stringify([{ amount: 1e308 }, { amount: 1e308 }]) }, forbidHistoryScan, readPending), /overflow/);
assert.doesNotThrow(() => assertCashAggregate(db, { [`${prefix}cashEntries#0000`]: JSON.stringify([{ amount: 1e308 }, { amount: -1e308 }]) }, forbidHistoryScan, readPending));
assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
db.close();
console.log(JSON.stringify({ ok: true, integrity: "ok", cases: ["historical-cost-reversal", "discounted-full-return", "positive-party-obligations", "cod-exclusion", "plain-array-live-sync", "sub-cent-statement", "raw-cash-aggregate-overflow", "bounded-cash-validation"] }));
