"use strict";

const { createHash } = require("node:crypto");

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
}

function durableOperation(db, kind, actorId, id, payload) {
  if (id === undefined) return null;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error("invalid_invoice_operation");
  const request = createHash("sha256").update(JSON.stringify(canonicalize({
    kind, actorId, ...payload,
  }))).digest("hex");
  db.exec(`CREATE TABLE IF NOT EXISTS invoice_create_operations (
    kind TEXT NOT NULL, id TEXT NOT NULL, actor_id TEXT NOT NULL, request TEXT NOT NULL, receipt TEXT NOT NULL,
    PRIMARY KEY (kind, id)
  )`);
  return {
    read() {
      const row = db.prepare("SELECT request, receipt FROM invoice_create_operations WHERE kind = ? AND id = ?").get(kind, id);
      if (!row) return null;
      if (row.request !== request) throw new Error("invoice_operation_conflict");
      return JSON.parse(row.receipt);
    },
    record(receipt) {
      db.prepare("INSERT INTO invoice_create_operations VALUES (?, ?, ?, ?, ?)").run(kind, id, actorId, request, JSON.stringify(receipt));
    },
  };
}

function invoiceOperation(db, kind, actorId, command) {
  const { operationId, invoiceId, invoice, shiftId, deliveryOrder, quotationId } = command;
  return durableOperation(db, kind, actorId, operationId ?? invoiceId, { invoiceId, invoice, shiftId, deliveryOrder, quotationId });
}

function recoverInvoiceOperation(db, kind, actorId, id) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'invoice_create_operations'").get()) return null;
  const row = db.prepare("SELECT receipt FROM invoice_create_operations WHERE kind = ? AND id = ? AND actor_id = ?").get(kind, id, actorId);
  return row ? JSON.parse(row.receipt) : null;
}

function isInvoiceFiscallyLocked(db, invoiceId, sourceType = "salesInvoice") {
  if (!db || !invoiceId) return false;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'einv_documents'").get()) return false;
  const row = db.prepare(
    "SELECT status FROM einv_documents WHERE source_type = ? AND source_id = ? AND status IN ('valid', 'cleared', 'reported') LIMIT 1",
  ).get(sourceType, String(invoiceId));
  return Boolean(row);
}

function assertNotFiscallyLocked(db, invoiceId, sourceType = "salesInvoice") {
  if (isInvoiceFiscallyLocked(db, invoiceId, sourceType)) {
    throw new Error("einvoice_locked_use_credit_note");
  }
}

module.exports = {
  invoiceOperation,
  recoverInvoiceOperation,
  durableOperation,
  isInvoiceFiscallyLocked,
  assertNotFiscallyLocked,
};
