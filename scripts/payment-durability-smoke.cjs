"use strict";
const assert = require("node:assert/strict");
const Database = require("better-sqlite3-multiple-ciphers");
const { commitPayment, assertPaymentHistory, reservePayment, acknowledgePayment } = require("../electron/financial-payments.cjs");
const db = new Database(":memory:");
db.exec("CREATE TABLE data(name TEXT PRIMARY KEY, value TEXT NOT NULL)");
const read = name => JSON.parse(db.prepare("SELECT value FROM data WHERE name=?").get(name)?.value || "[]");
const put = (name, rows) => db.prepare("INSERT OR REPLACE INTO data VALUES(?,?)").run(name, JSON.stringify(rows));
const reset = () => {
  db.exec("DROP TABLE IF EXISTS financial_payment_operations");
  db.exec("DROP TABLE IF EXISTS financial_payment_intents");
  put("salesInvoices", [{ id: "sale", invoiceNumber: "S", total: 180, amountReceived: 40, remaining: 140, paymentLog: [] }]);
  put("purchaseInvoices", [{ id: "purchase", invoiceNumber: "P", total: 280, amountPaid: 100, remaining: 180, paymentLog: [] }]);
  put("cashEntries", []); put("auditLogs", []);
};
const nameFor = kind => kind === "sale" ? "salesInvoices" : "purchaseInvoices";
const deps = (stage) => ({ actor: { id: "owner", name: "Owner" }, timestamp: "2026-10-14T12:00:00Z",
  checkpoint: point => { if (point === stage) throw new Error("injected:" + point); },
  readInvoice: (kind, id) => read(nameFor(kind)).find(row => row.id === id),
  readCash: id => read("cashEntries").find(row => row.id === id),
  readAudit: id => read("auditLogs").find(row => row.id === id),
  snapshot: kind => Object.fromEntries([nameFor(kind), "cashEntries", "auditLogs"].map(name => [name, JSON.stringify(read(name))])),
  write: (kind, invoice, cash, audit, checkpoint) => {
    put(nameFor(kind), read(nameFor(kind)).map(row => row.id === invoice.id ? invoice : row)); checkpoint("after_invoice");
    put("cashEntries", [...read("cashEntries"), cash]); checkpoint("after_cash");
    put("auditLogs", [...read("auditLogs"), audit]); checkpoint("after_audit");
    return {};
  },
});
const command = kind => ({ kind, operationId: "same-request", invoiceId: kind, amount: kind === "sale" ? 60 : 180, paymentMethod: "cash" });
const evidence = [];
for (const kind of ["sale", "purchase"]) {
  for (const stage of ["before_persistence", "after_invoice", "after_cash", "after_audit", "before_commit"]) {
    reset(); const before = db.prepare("SELECT * FROM data ORDER BY name").all();
    assert.throws(() => commitPayment(db, command(kind), deps(stage)), /injected/);
    assert.deepEqual(db.prepare("SELECT * FROM data ORDER BY name").all(), before);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='financial_payment_operations'").get()) assert.equal(db.prepare("SELECT count(*) n FROM financial_payment_operations").get().n, 0);
    evidence.push({ kind, stage, status: "PASS", invariant: "invoice+cash+audit+receipt roll back" });
  }
  reset(); assert.throws(() => commitPayment(db, command(kind), deps("after_commit_before_response")), /injected/);
  const firstState = db.prepare("SELECT * FROM data ORDER BY name").all();
  const replay = commitPayment(db, command(kind), deps());
  assert.equal(replay.replayed, true); assert.deepEqual(db.prepare("SELECT * FROM data ORDER BY name").all(), firstState);
  assert.equal(read("cashEntries").length, 1); assert.equal(read("auditLogs").length, 1);
  assert.equal(replay.invoice.remaining, kind === "sale" ? 80 : 0);
  assert.equal(replay.invoice[kind === "sale" ? "amountReceived" : "amountPaid"], kind === "sale" ? 100 : 280);
  assert.throws(() => commitPayment(db, { ...command(kind), amount: 61 }, deps()), /payment_operation_conflict/);
  assert.deepEqual(db.prepare("SELECT * FROM data ORDER BY name").all(), firstState);
  evidence.push({ kind, stage: "lost-response-retry-and-conflicting-ID", status: "PASS" });
  const prefix = "autoparts_inventory_v1::";
  const collection = (name, rows) => rows[prefix + name] ? JSON.parse(rows[prefix + name]) : read(name);
  assert.throws(() => assertPaymentHistory(db, { [prefix + nameFor(kind)]: JSON.stringify([{ ...replay.invoice, paymentLog: [] }]) }, collection), /stale_payment_snapshot/);
  assert.throws(() => assertPaymentHistory(db, { [prefix + "cashEntries"]: "[]" }, collection), /stale_payment_snapshot/);
  assert.doesNotThrow(() => assertPaymentHistory(db, { [prefix + nameFor(kind)]: JSON.stringify([replay.invoice]) }, collection));
  evidence.push({ kind, stage: "stale-invoice-and-cash-protection", status: "PASS" });
}
reset();
const over = commitPayment(db, { ...command("sale"), amount: 200 }, deps());
assert.equal(over.invoice.amountReceived, 180); assert.equal(over.invoice.overpayment, 60); assert.equal(over.cashEntries[0].amount, 200);
const returned = { ...over.invoice, amountReceived: 80, remaining: 0, overpayment: 60 };
put("salesInvoices", [returned]);
assert.deepEqual(commitPayment(db, { ...command("sale"), amount: 200 }, deps()).invoice, JSON.parse(JSON.stringify(returned)));
evidence.push({ stage: "overpayment-and-replay-after-return", status: "PASS" });
const beforeRestoreReplay = db.prepare("SELECT * FROM data ORDER BY name").all();
db.exec("DROP TABLE financial_payment_operations");
assert.equal(commitPayment(db, { ...command("sale"), amount: 200 }, deps()).replayed, true);
assert.deepEqual(db.prepare("SELECT * FROM data ORDER BY name").all(), beforeRestoreReplay);
evidence.push({ stage: "replay-from-restored-canonical-payment-log", status: "PASS" });
for (const amount of [NaN, Infinity, -Infinity, 0, -1, null, "60"]) assert.throws(() => commitPayment(db, { ...command("sale"), amount }, deps()), /invalid_money/);
for (const paymentMethod of ["credit", "bank", "other"]) assert.throws(() => commitPayment(db, { ...command("sale"), paymentMethod }, deps()), /payment_method_unavailable/);
evidence.push({ stage: "invalid-money-and-payment-methods", status: "PASS" });
reset();
const originalIntent = reservePayment(db, command("sale"), deps().actor);
assert.throws(() => commitPayment(db, originalIntent, deps("after_commit_before_response")), /injected/);
const recoveredIntent = reservePayment(db, { ...command("sale"), operationId: "fresh-browser-token" }, deps().actor);
assert.equal(recoveredIntent.operationId, originalIntent.operationId);
assert.equal(commitPayment(db, recoveredIntent, deps()).replayed, true);
assert.equal(read("cashEntries").length, 1);
assert.equal(acknowledgePayment(db, originalIntent.operationId, { id: "other-user" }).ok, false);
assert.equal(acknowledgePayment(db, originalIntent.operationId, deps().actor).ok, true);
const nextIntent = reservePayment(db, { ...command("sale"), operationId: "second-confirmed-receipt" }, deps().actor);
// A late acknowledgment of the old receipt must not erase the next intent.
acknowledgePayment(db, originalIntent.operationId, deps().actor);
assert.equal(db.prepare("SELECT operation_id FROM financial_payment_intents").get().operation_id, nextIntent.operationId);
const second = commitPayment(db, nextIntent, deps());
assert.equal(second.invoice.amountReceived, 160); assert.equal(second.invoice.remaining, 20);
assert.equal(read("cashEntries").length, 2);
assert.equal(read("cashEntries").reduce((sum, row) => sum + row.amount, 0), 120);
evidence.push({ stage: "fresh-token-recovery-visible-ack-and-legitimate-repeat", status: "PASS" });
db.close();
console.log(JSON.stringify({ ok: true, evidence }));
