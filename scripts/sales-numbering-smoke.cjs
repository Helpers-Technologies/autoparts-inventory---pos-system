"use strict";
const assert = require("node:assert/strict");
const Database = require("better-sqlite3-multiple-ciphers");
const projection = require("../electron/query-projection.cjs");
const numbering = require("../electron/sales-numbering.cjs");
const P = "autoparts_inventory_v1::";

function fixture(chunked) {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
  projection.createSchema(db);
  const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?)");
  const records = [
    { id: "valid", invoiceNumber: "INV-1200", date: "2026-09-30", total: 10, amountReceived: 10, remaining: 0, customerId: "customer", lines: [{ productId: "p", quantity: 1 }] },
    { id: "old-a", invoiceNumber: "تلقائي", date: "2026-10-01", total: 30, amountReceived: 10, remaining: 20, customerId: "customer", lines: [{ productId: "p", quantity: 3 }] },
    { id: "old-b", invoiceNumber: "تلقائي", date: "2026-10-02", total: 40, amountReceived: 40, remaining: 0, customerId: "customer", lines: [{ productId: "p", quantity: 4 }] },
  ];
  if (chunked) {
    put.run(P + "salesInvoices", '"__partflow_chunked__"', "now");
    put.run(P + "salesInvoices#meta", JSON.stringify({ chunks: 2, total: 3, size: 2 }), "now");
    put.run(P + "salesInvoices#0000", JSON.stringify(records.slice(0, 2)), "now");
    put.run(P + "salesInvoices#0001", JSON.stringify(records.slice(2)), "now");
  } else put.run(P + "salesInvoices", JSON.stringify(records), "now");
  put.run(P + "salesReturns", JSON.stringify([{ id: "return", returnNumber: "RET-1", originalInvoiceId: "old-a", originalInvoiceNumber: "تلقائي", date: "2026-10-03", total: 10 }]), "now");
  put.run(P + "deliveryOrders", JSON.stringify([{ id: "delivery", invoiceId: "old-b", invoiceNumber: "تلقائي", codAmount: 40 }]), "now");
  projection.rebuildEntity(db, "salesInvoices");
  projection.rebuildEntity(db, "salesReturns");
  return { db, records };
}

for (const chunked of [false, true]) {
  const { db, records } = fixture(chunked);
  assert.equal(numbering.repairPlaceholderSalesNumbers(db, projection), 2);
  assert.equal(numbering.repairPlaceholderSalesNumbers(db, projection), 0);
  for (const original of records) {
    const actual = projection.recordDetail(db, "salesInvoices", original.id);
    const expectedNumber = original.id === "valid" ? "INV-1200" : original.id === "old-a" ? "INV-1201" : "INV-1202";
    assert.deepEqual(actual, { ...original, invoiceNumber: expectedNumber });
  }
  assert.equal(projection.recordDetail(db, "salesReturns", "return").originalInvoiceNumber, "INV-1201");
  assert.equal(JSON.parse(db.prepare("SELECT value FROM kv_store WHERE key=?").get(P + "deliveryOrders").value)[0].invoiceNumber, "INV-1202");
  assert.throws(() => db.transaction(() => { numbering.allocateSalesNumber(db, "now"); throw new Error("failed-sale"); }).immediate(), /failed-sale/);
  assert.equal(db.transaction(() => numbering.allocateSalesNumber(db, "now")).immediate(), "INV-1203");
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  db.close();
}

// A projection failure rolls back number allocation, canonical values and copies.
const { db } = fixture(true);
const before = db.prepare("SELECT * FROM kv_store ORDER BY key").all();
assert.throws(() => numbering.repairPlaceholderSalesNumbers(db, { ...projection, syncChangedEntities() { throw new Error("injected-projection-failure"); } }), /injected-projection-failure/);
assert.deepEqual(db.prepare("SELECT * FROM kv_store ORDER BY key").all(), before);
assert.equal(numbering.repairPlaceholderSalesNumbers(db, projection), 2);
db.close();
console.log(JSON.stringify({ ok: true, legacy: true, chunks: true, idempotent: true, rollback: true, references: true }));
