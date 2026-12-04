"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");
const Database = require("better-sqlite3-multiple-ciphers");
const projection = require("../electron/query-projection.cjs");
const policy = require("../electron/storage-mutation-policy.cjs");
const { assertCashAggregate } = require("../electron/cash-aggregate-safety.cjs");
const { calculateDeliverySettlement } = require("../electron/delivery-settlement.cjs");
const { requireBranchAccess, selectPostingShift } = require("../electron/branch-scope.cjs");
const { projectCommittedRows } = require("../electron/branch-storage.cjs");
const db = new Database(":memory:");
db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
const P = policy.PREFIX;
const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
const read = (key) => db.prepare("SELECT value FROM kv_store WHERE key=?").get(key)?.value;
const invoice = { id: "sale", invoiceNumber: "S1", date: "2026-10-14", customerId: "c", customerName: "Customer", total: 200, amountReceived: 0, remaining: 200, status: "unpaid", paymentType: "account", collectOnDelivery: true, deliveryMethod: "branch_driver", lines: [] };
const order = { id: "order", orderNumber: "D1", invoiceId: "sale", invoiceNumber: "S1", method: "branch_driver", driverId: "driver", driverName: "Awad", status: "delivered", codAmount: 200, shippingFee: 100, events: [], createdAt: "2026-10-14", updatedAt: "2026-10-14" };
for (const [key, value] of Object.entries({ salesInvoices: [invoice], deliveryOrders: [order], cashEntries: [], auditLogs: [], drivers: [{ id: "driver", name: "Awad" }], settings: { openingBalance: 0 }, shifts: [{ id: "shift", status: "open", cashierId: "owner" }] })) put.run(P + key, JSON.stringify(value), "seed");
projection.runUpgrade(db);
let authorized = true;
let spend = true;
let failWrite = false;
const user = { id: "owner", name: "Owner", username: "admin", role: "owner" };
const handlers = new Map();
const source = fs.readFileSync(require.resolve("../electron/main.cjs"), "utf8");
const helpers = source.slice(source.indexOf("const BUSINESS_CHUNK_SIZE"), source.indexOf("function touchesBranchStockIntegrity"));
const handler = source.slice(source.indexOf('  ipcMain.handle("shipping:settle-cod"'), source.indexOf('  ipcMain.handle("sales:create"'));
const sandbox = {
  ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, STORE_PREFIX: P,
  storageGet: read, openDatabase: () => db, queryProjection: projection, calculateDeliverySettlement, crypto, HW_E2E: false,
  getSessionUser: () => authorized ? user : null,
  sessionCanMutateModule: (_event, module) => authorized && (module !== "cashbox" || spend),
  isFeatureLicensed: () => true,
  financialRevision: 0,
  rendererFinancialRevisions: new Map(),
  projectionQueriesAvailable: () => true,
  requireBranchAccess,
  postingShift: (actor, branchId) => selectPostingShift(sandbox.readEffectiveCollection("shifts"), actor, branchId),
  getStmtSet: () => ({ run: (...args) => { if (failWrite && args[0] === P + "deliveryOrders") throw new Error("injected_write_failure"); return put.run(...args); } }),
  authorizedRendererRows: (_event, rows) => policy.authorizeStorageBatch(rows, { user, read }),
  committedRowsForRenderer: (actor, rows) => projectCommittedRows(actor, rows, read),
  assertPendingAccountingIntegrity: (rows) => assertCashAggregate(db, rows, sandbox.readEffectiveCollection, (pending, key) => Object.hasOwn(pending, key) ? pending[key] : read(key)),
};
vm.createContext(sandbox);
vm.runInContext(`${helpers}\nthis.readEffectiveCollection = readEffectiveCollection;\n${handler}`, sandbox);
const settle = () => handlers.get("shipping:settle-cod")({}, { orderId: "order", paymentMethod: "instapay" });
const dump = () => JSON.stringify(db.prepare("SELECT * FROM kv_store ORDER BY key").all());
let before = dump();
authorized = false;
assert.equal(settle().error, "not_authorized");
assert.equal(dump(), before);
authorized = true; spend = false;
assert.equal(settle().error, "driver_payout_not_authorized");
assert.equal(dump(), before, "denied payout must not book the receipt alone");
spend = true; failWrite = true;
assert.equal(settle().error, "injected_write_failure");
assert.equal(dump(), before, "failure after cash preparation rolls back receipt, payout and invoice");
failWrite = false;
const result = settle();
assert.equal(result.ok, true, result.error);
assert.equal(result.amount, 200);
assert.equal(result.driverFeePaid, 100);
assert.deepEqual(result.cashEntries.map((row) => [row.amount, row.paymentMethod, row.shiftId]), [[200, "instapay", "shift"], [-100, "cash", "shift"]]);
assert.equal(projection.recordDetail(db, "salesInvoices", "sale").remaining, 0);
assert.equal(JSON.parse(read(P + "deliveryOrders"))[0].driverFeePaidAmount, 100);
// Hydration may migrate old whole arrays into chunks; reports must stay current.
const conversion = {};
sandbox.writeWholeChunkedRows("salesInvoices", JSON.parse(read(P + "salesInvoices")), conversion);
sandbox.writeWholeChunkedRows("cashEntries", JSON.parse(read(P + "cashEntries")), conversion);
const conversionBefore = projection.captureChangedEntities(db, conversion);
for (const [key, value] of Object.entries(conversion)) put.run(key, value, "2026-10-14T12:00:00Z");
projection.syncChangedEntities(db, conversion, conversionBefore);
assert.equal(projection.inspectUpgrade(db).completionValid, true);
before = dump();
assert.equal(settle().error, "cod_already_settled");
assert.equal(dump(), before);
// Old already-collected orders receive only the missing driver payout.
const oldInvoice = { ...invoice, id: "old-sale", amountReceived: 200, remaining: 0, status: "paid" };
const oldOrder = { ...order, id: "old-order", invoiceId: "old-sale", codSettledAt: "2026-10-14T10:00:00Z", codSettledAmount: 200 };
const entries = { [P + "salesInvoices"]: JSON.stringify([projection.recordDetail(db, "salesInvoices", "sale"), oldInvoice]), [P + "deliveryOrders"]: JSON.stringify([result.order, oldOrder]) };
const previous = projection.captureChangedEntities(db, entries);
for (const [key, value] of Object.entries(entries)) put.run(key, value, "next");
projection.syncChangedEntities(db, entries, previous);
const recovered = handlers.get("shipping:settle-cod")({}, { orderId: "old-order", paymentMethod: "cash" });
assert.equal(recovered.ok, true, recovered.error);
assert.equal(recovered.amount, 0);
assert.deepEqual(recovered.cashEntries.map((row) => row.amount), [-100]);
assert.equal(projection.inspectUpgrade(db).completionValid, true);
// Receipt and fee can cross a cash chunk boundary without rewriting history.
const padded = sandbox.readEffectiveCollection("cashEntries");
while (padded.length < 499) padded.push({ id: `padding-${padded.length}`, type: "adjustment", amount: 0, date: "2026-10-14" });
const fractionalInvoice = { ...invoice, id: "fraction-sale", total: 0.3, remaining: 0.3 };
const fractionalOrder = { ...order, id: "fraction-order", invoiceId: "fraction-sale", shippingFee: 0.004, codAmount: 0.3 };
const chunked = {};
sandbox.writeWholeChunkedRows("cashEntries", padded, chunked);
sandbox.writeWholeChunkedRows("salesInvoices", [...sandbox.readEffectiveCollection("salesInvoices"), fractionalInvoice], chunked);
chunked[P + "deliveryOrders"] = JSON.stringify([...JSON.parse(read(P + "deliveryOrders")), fractionalOrder]);
const chunkedBefore = projection.captureChangedEntities(db, chunked);
for (const [key, value] of Object.entries(chunked)) put.run(key, value, "2026-10-14T13:00:00Z");
projection.syncChangedEntities(db, chunked, chunkedBefore);
const fractional = handlers.get("shipping:settle-cod")({}, { orderId: "fraction-order", paymentMethod: "cash" });
assert.equal(fractional.ok, true, fractional.error);
assert.equal(fractional.driverFeePaid, 0.004);
assert.equal(fractional.order.driverFeeCashChunkIndex, 1);
assert.equal(JSON.parse(read(P + "cashEntries#meta")).total, 501);
assert.equal(handlers.get("shipping:settle-cod")({}, { orderId: "fraction-order", paymentMethod: "cash" }).error, "cod_already_settled");
assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
db.close();
console.log(JSON.stringify({ ok: true }));
