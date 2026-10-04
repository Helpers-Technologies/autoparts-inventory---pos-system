"use strict";

const PREFIX = "autoparts_inventory_v1::";
const PLACEHOLDERS = ["", "تلقائي", "auto", "AUTO", "automatic"];

// Caller owns the SQL transaction: failed sales must not consume a number.
function allocateSalesNumber(db, now) {
  db.exec("CREATE TABLE IF NOT EXISTS pf_invoice_sequences(scope TEXT PRIMARY KEY,last_value INTEGER NOT NULL,updated_at TEXT NOT NULL)");
  let sequence = db.prepare("SELECT last_value FROM pf_invoice_sequences WHERE scope='global'").get()?.last_value;
  if (!Number.isSafeInteger(sequence)) {
    sequence = 1000;
    for (const row of db.prepare("SELECT number FROM pf_query_records WHERE entity='salesInvoices'").all()) {
      const match = /^INV-(\d+)$/i.exec(String(row.number || ""));
      const value = match ? Number(match[1]) : 0;
      if (Number.isSafeInteger(value)) sequence = Math.max(sequence, value);
    }
  }
  let number;
  do {
    if (sequence >= Number.MAX_SAFE_INTEGER) throw new Error("invoice_sequence_exhausted");
    number = `INV-${++sequence}`;
  } while (db.prepare("SELECT 1 FROM pf_query_records WHERE entity='salesInvoices' AND number=? COLLATE NOCASE").get(number));
  db.prepare("INSERT INTO pf_invoice_sequences(scope,last_value,updated_at) VALUES('global',?,?) ON CONFLICT(scope) DO UPDATE SET last_value=excluded.last_value,updated_at=excluded.updated_at").run(sequence, now);
  return number;
}

// Repair only blank/placeholder numbers created by the old renderer path.
// IDs and all money/stock fields remain identical. Touch only affected chunks.
function repairPlaceholderSalesNumbers(db, projection) {
  const candidates = db.prepare(`SELECT id,chunk_index FROM pf_query_records WHERE entity='salesInvoices' AND (number IS NULL OR number IN (${PLACEHOLDERS.map(() => "?").join(",")})) ORDER BY date,id`).all(...PLACEHOLDERS);
  if (!candidates.length) return 0;
  projection.ensureEntity(db, "salesInvoices");
  const now = new Date().toISOString();
  return db.transaction(() => {
    const base = PREFIX + "salesInvoices";
    const plain = db.prepare("SELECT value FROM kv_store WHERE key=?").get(base)?.value;
    const legacy = plain && plain !== '"__partflow_chunked__"';
    const groups = new Map();
    const repaired = new Map();
    for (const candidate of candidates) {
      const key = legacy ? base : `${base}#${String(candidate.chunk_index).padStart(4, "0")}`;
      if (!groups.has(key)) {
        const raw = db.prepare("SELECT value FROM kv_store WHERE key=?").get(key)?.value;
        const rows = raw ? JSON.parse(raw) : null;
        if (!Array.isArray(rows)) throw new Error("invoice_number_repair_missing_chunk");
        groups.set(key, rows);
      }
      const invoice = groups.get(key).find(row => row.id === candidate.id);
      if (!invoice || (invoice.invoiceNumber != null && !PLACEHOLDERS.includes(invoice.invoiceNumber))) throw new Error("invoice_number_repair_stale_projection");
      invoice.invoiceNumber = allocateSalesNumber(db, now);
      repaired.set(invoice.id, invoice.invoiceNumber);
    }
    projection.ensureEntity(db, "salesReturns");
    const returnsBase = PREFIX + "salesReturns";
    const returnsPlain = db.prepare("SELECT value FROM kv_store WHERE key=?").get(returnsBase)?.value;
    const legacyReturns = returnsPlain && returnsPlain !== '"__partflow_chunked__"';
    const returnLocations = db.prepare("SELECT id,chunk_index FROM pf_query_records WHERE entity='salesReturns' AND reference_id=?");
    for (const [invoiceId, number] of repaired) {
      for (const location of returnLocations.all(invoiceId)) {
        const key = legacyReturns ? returnsBase : `${returnsBase}#${String(location.chunk_index).padStart(4, "0")}`;
        if (!groups.has(key)) {
          const raw = db.prepare("SELECT value FROM kv_store WHERE key=?").get(key)?.value;
          const rows = raw ? JSON.parse(raw) : null;
          if (!Array.isArray(rows)) throw new Error("invoice_number_repair_missing_return_chunk");
          groups.set(key, rows);
        }
        const row = groups.get(key).find(item => item.id === location.id);
        if (!row || row.originalInvoiceId !== invoiceId) throw new Error("invoice_number_repair_stale_return");
        row.originalInvoiceNumber = number;
      }
    }
    const changes = Object.fromEntries([...groups].map(([key, rows]) => [key, JSON.stringify(rows)]));
    // Delivery documents carry a display copy; their invoiceId stays the same.
    const deliveryKey = PREFIX + "deliveryOrders";
    const rawDelivery = db.prepare("SELECT value FROM kv_store WHERE key=?").get(deliveryKey)?.value;
    if (rawDelivery) {
      const orders = JSON.parse(rawDelivery);
      if (Array.isArray(orders) && orders.some(order => repaired.has(order.invoiceId))) {
        changes[deliveryKey] = JSON.stringify(orders.map(order => repaired.has(order.invoiceId) ? { ...order, invoiceNumber: repaired.get(order.invoiceId) } : order));
      }
    }
    const before = projection.captureChangedEntities(db, changes);
    const put = db.prepare("INSERT INTO kv_store(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
    for (const [key, value] of Object.entries(changes)) put.run(key, value, now);
    projection.syncChangedEntities(db, changes, before);
    // Whole legacy rows intentionally invalidate their projection; rebuild
    // them inside this same transaction before exposing the repaired data.
    for (const entity of ["salesInvoices", "salesReturns"]) {
      try { projection.ensureEntity(db, entity); }
      catch { projection.rebuildEntity(db, entity); }
    }
    projection.refreshCompletionMarker(db);
    return repaired.size;
  }).immediate();
}

module.exports = { allocateSalesNumber, repairPlaceholderSalesNumbers };
