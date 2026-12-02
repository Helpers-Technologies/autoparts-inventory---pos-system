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
const evidence=[];
for (const kind of ["sale","purchase"]) {
 reset();
 const name=nameFor(kind),paid=kind==="sale"?"amountReceived":"amountPaid";
 put(name,[{id:kind,invoiceNumber:"PRECISION",total:1e16,[paid]:9999999999999996,remaining:4,paymentLog:[]}]);
 const request={kind,invoiceId:kind,amount:0.01,operationId:"cent",paymentMethod:"cash"};
 const before=db.prepare("SELECT * FROM data ORDER BY name").all();
 for(let retry=0;retry<2;retry++){
  assert.throws(()=>commitPayment(db,request,deps()),/precision_loss/);
  assert.deepEqual(db.prepare("SELECT * FROM data ORDER BY name").all(),before);
 }
 const exact={...request,amount:4,operationId:"exact"};
 const result=commitPayment(db,exact,deps());
 assert.equal(result.invoice[paid],1e16);assert.equal(result.invoice.remaining,0);
 assert.equal(read("cashEntries").length,1);
 assert.equal(commitPayment(db,exact,deps()).replayed,true);
 assert.equal(read("cashEntries").length,1);
 evidence.push({kind,rejectedCentWithoutMutation:true,exactPayment:4,paid:result.invoice[paid],remaining:result.invoice.remaining,replayedOnce:true});
}
db.close();console.log(JSON.stringify({ok:true,evidence}));
