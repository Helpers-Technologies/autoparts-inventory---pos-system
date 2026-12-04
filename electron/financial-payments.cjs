"use strict";
const { moneyAdd, moneySubtract } = require("./decimal-money.cjs");

function schema(db) {
  db.exec("CREATE TABLE IF NOT EXISTS financial_payment_operations(operation_id TEXT PRIMARY KEY, request TEXT NOT NULL, receipt TEXT NOT NULL)");
}

function reservePayment(db, command, actor) {
  const request = requestFor(command, actor), identity = JSON.stringify(request);
  const scope = JSON.stringify([actor.id, request.kind, request.invoiceId]);
  return db.transaction(() => {
    schema(db);
    db.exec("CREATE TABLE IF NOT EXISTS financial_payment_intents(scope TEXT PRIMARY KEY, operation_id TEXT UNIQUE NOT NULL, request TEXT NOT NULL)");
    const completed = db.prepare("SELECT request FROM financial_payment_operations WHERE operation_id=?").get(command.operationId);
    if (completed) {
      if (completed.request !== identity) throw new Error("payment_operation_conflict");
      return command;
    }
    const pending = db.prepare("SELECT operation_id,request FROM financial_payment_intents WHERE scope=?").get(scope);
    if (pending) {
      if (pending.request !== identity) {
        const old = JSON.parse(pending.request);
        throw new Error(`هناك دفعة سابقة لم تُحسم نتيجتها بمبلغ ${old.amount} ووسيلة ${old.paymentMethod} وملاحظات «${old.notes || ''}». أعد المحاولة بنفس بياناتها قبل تسجيل دفعة جديدة.`);
      }
      return { ...command, operationId: pending.operation_id };
    }
    db.prepare("INSERT INTO financial_payment_intents VALUES(?,?,?)").run(scope, command.operationId, identity);
    return command;
  }).immediate();
}

function acknowledgePayment(db, operationId, actor) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='financial_payment_operations'").get()) return { ok: false };
  const row = db.prepare("SELECT request FROM financial_payment_operations WHERE operation_id=?").get(operationId);
  if (!row || JSON.parse(row.request).actorId !== actor.id) return { ok: false };
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='financial_payment_intents'").get()) {
    db.prepare("DELETE FROM financial_payment_intents WHERE operation_id=?").run(operationId);
  }
  return { ok: true };
}

function rejectUncommittedIntent(db, command, actor, hasCanonicalLog) {
  const identity = JSON.stringify(requestFor(command, actor));
  const row = db.prepare("SELECT request FROM financial_payment_operations WHERE operation_id=?").get(command.operationId);
  if (row) return row.request === identity ? true : undefined;
  if (hasCanonicalLog) return undefined;
  db.prepare("DELETE FROM financial_payment_intents WHERE operation_id=? AND request=?").run(command.operationId, identity);
  return false;
}

/** The request identity is stable across restart and lost IPC responses. */
function requestFor(command, actor) {
  if (!command || !["sale", "purchase"].includes(command.kind) || typeof command.invoiceId !== "string" || !command.invoiceId) throw new Error("invalid_payment_request");
  if (typeof command.operationId !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(command.operationId)) throw new Error("invalid_payment_operation_id");
  if (typeof command.amount !== "number" || !Number.isFinite(command.amount) || command.amount <= 0) throw new Error("invalid_money:amount");
  const paymentMethod = command.paymentMethod ?? "cash";
  if (!["cash", "card", "instapay", "vodafone", "cheque"].includes(paymentMethod)) throw new Error("payment_method_unavailable");
  if (command.notes !== undefined && typeof command.notes !== "string") throw new Error("invalid_payment_notes");
  return { kind: command.kind, invoiceId: command.invoiceId, amount: command.amount,
    paymentMethod, notes: command.notes?.trim() || "", actorId: actor.id };
}

/** All writes, including the idempotency receipt, share one IMMEDIATE transaction. */
function commitPayment(db, command, deps) {
  const request = requestFor(command, deps.actor);
  const identity = JSON.stringify(request);
  const checkpoint = deps.checkpoint ?? (() => {});
  let result;
  db.transaction(() => {
    checkpoint("before_persistence");
    schema(db);
    let prior = db.prepare("SELECT request,receipt FROM financial_payment_operations WHERE operation_id=?").get(command.operationId);
    // JSON backups carry the operation identity on the canonical payment log.
    // Reconstruct its lookup receipt after an explicit owner data restore.
    if (!prior) {
      const restored = deps.readInvoice(request.kind, request.invoiceId)?.paymentLog?.find(log => log.operationId === command.operationId);
      if (restored) {
        if (restored.operationRequest !== identity) throw new Error("payment_operation_conflict");
        const cash = deps.readCash?.(`paycash_${command.operationId}`);
        if (!cash || cash.amount !== (request.kind === "sale" ? request.amount : -request.amount) || cash.referenceId !== request.invoiceId || cash.paymentMethod !== request.paymentMethod) throw new Error("payment_cash_record_missing");
        const audit = deps.readAudit?.(`payaudit_${command.operationId}`);
        const receipt = JSON.stringify({ kind: request.kind, invoiceId: request.invoiceId, log: restored, cash, audit });
        db.prepare("INSERT INTO financial_payment_operations VALUES(?,?,?)").run(command.operationId, identity, receipt);
        prior = { request: identity, receipt };
      }
    }
    if (prior) {
      if (prior.request !== identity) throw new Error("payment_operation_conflict");
      const receipt = JSON.parse(prior.receipt);
      // Return the current invoice, not an old snapshot that could undo a later return.
      result = { ok: true, replayed: true, operationId: command.operationId,
        invoice: deps.readInvoice(request.kind, request.invoiceId), cashEntries: [receipt.cash], auditEntries: receipt.audit ? [receipt.audit] : [],
        committedRows: deps.snapshot(request.kind) };
      if (!result.invoice) throw new Error("payment_invoice_missing");
      return;
    }
    const invoice = deps.readInvoice(request.kind, request.invoiceId);
    if (!invoice) throw new Error("invoice_not_found");
    if (invoice.cancelled) throw new Error("invoice_cancelled");
    const paidField = request.kind === "sale" ? "amountReceived" : "amountPaid";
    for (const value of [invoice.total, invoice.remaining, invoice[paidField], invoice.overpayment ?? 0]) {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error("invalid_payment_invoice_money");
    }
    deps.validateInvoice?.(invoice, request);
    const applied = Math.min(request.amount, invoice.remaining);
    const excess = moneySubtract(request.amount, applied);
    const remaining = Math.max(0, moneySubtract(invoice.remaining, applied));
    const day = new Date(deps.timestamp);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const log = { id: `paylog_${command.operationId}`, operationId: command.operationId, operationRequest: identity, date,
      amount: request.amount, paymentMethod: request.paymentMethod, notes: request.notes || undefined };
    const updated = { ...invoice, [paidField]: moneyAdd(invoice[paidField], applied), remaining,
      overpayment: excess > 0 ? moneyAdd(invoice.overpayment ?? 0, excess) : invoice.overpayment,
      status: remaining <= 0 ? "paid" : "partial", paymentLog: [...(invoice.paymentLog ?? []), log] };
    const cash = { id: `paycash_${command.operationId}`, type: request.kind === "sale" ? "sales-receipt" : "purchase-payment",
      amount: request.kind === "sale" ? request.amount : -request.amount, referenceId: invoice.id, date,
      paymentMethod: request.paymentMethod, createdAt: deps.timestamp, createdByUserId: deps.actor.id,
      description: `Payment ${invoice.invoiceNumber}`, ...(deps.shiftId ? { shiftId: deps.shiftId } : {}) };
    const audit = { id: `payaudit_${command.operationId}`, action: request.kind === "sale" ? "invoice_sale_updated" : "invoice_purchase_updated",
      entityLabel: invoice.invoiceNumber, details: `Payment ${request.amount}`, timestamp: deps.timestamp,
      userId: deps.actor.id, userName: deps.actor.name || deps.actor.username };
    const committedRows = deps.write(request.kind, updated, cash, audit, checkpoint);
    const receipt = { kind: request.kind, invoiceId: invoice.id, log, cash, audit };
    db.prepare("INSERT INTO financial_payment_operations VALUES(?,?,?)").run(command.operationId, identity, JSON.stringify(receipt));
    checkpoint("before_commit");
    result = { ok: true, replayed: false, operationId: command.operationId, invoice: updated,
      cashEntries: [cash], auditEntries: [audit], committedRows };
  }).immediate();
  checkpoint("after_commit_before_response");
  return result;
}

/** Reject delayed snapshots that remove/alter already committed native receipts. */
function assertPaymentHistory(db, rows, readCollection, prefix = "autoparts_inventory_v1::") {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='financial_payment_operations'").get()) return;
  const touches = name => Object.keys(rows).some(key => key === prefix + name || key.startsWith(prefix + name + "#"));
  if (!["salesInvoices", "purchaseInvoices", "cashEntries"].some(touches)) return;
  const cash = touches("cashEntries") ? new Map(readCollection("cashEntries", rows).map(row => [row.id, row])) : null;
  const invoices = {};
  for (const kind of ["sale", "purchase"]) {
    const name = kind === "sale" ? "salesInvoices" : "purchaseInvoices";
    if (touches(name)) invoices[kind] = new Map(readCollection(name, rows).map(row => [row.id, row]));
  }
  for (const row of db.prepare("SELECT receipt FROM financial_payment_operations").all()) {
    const receipt = JSON.parse(row.receipt);
    if (invoices[receipt.kind]) {
      const invoice = invoices[receipt.kind].get(receipt.invoiceId);
      const log = invoice?.paymentLog?.find(item => item.id === receipt.log.id);
      if (!log || ["id", "operationId", "operationRequest", "date", "amount", "paymentMethod", "notes"].some(key => log[key] !== receipt.log[key])) throw new Error("stale_payment_snapshot");
    }
    if (cash) {
      const entry = cash.get(receipt.cash.id);
      if (!entry || ["id", "type", "amount", "referenceId", "date", "paymentMethod", "shiftId", "createdByUserId"].some(key => entry[key] !== receipt.cash[key])) throw new Error("stale_payment_snapshot");
    }
  }
}

module.exports = { commitPayment, assertPaymentHistory, requestFor, reservePayment, acknowledgePayment, rejectUncommittedIntent };
