"use strict";

function invoiceEditLock(
  invoice,
  returns,
  movements = [],
  kind = "sale",
  cashEntries = [],
  oldestFirst = true,
  installmentSchedules = [],
  cheques = [],
) {
  if (!invoice) return undefined;
  if (returns.some(item => item.originalInvoiceId === invoice.id)) return "return";
  const payments = (invoice.paymentLog ?? []).filter(row => row.amount > 0);
  const recordedLater = cashEntries.some(row => row.referenceId === invoice.id &&
    row.amount !== 0 && /^(دفعة |توريد )/.test(row.description ?? ""));
  if (recordedLater || payments.length > 1 || payments.some(row =>
    kind === "purchase" || row.operationId || row.notes || row.date !== invoice.date || !row.id?.startsWith("slog_"))) return "payment";
  const hasActiveInstallmentSchedule = (installmentSchedules ?? []).some(schedule => {
    if (!schedule || schedule.invoiceId !== invoice.id) return false;
    if (schedule.cancelled === true || schedule.status === "cancelled") return false;
    if (!Array.isArray(schedule.items) || schedule.items.length === 0) return true;
    return schedule.items.some(item => item?.status !== "cancelled");
  });
  if (hasActiveInstallmentSchedule) return "installment";
  const hasActiveCheque = (cheques ?? []).some(cheque =>
    cheque && cheque.invoiceId === invoice.id && cheque.status !== "cancelled",
  );
  if (hasActiveCheque) return "cheque";
  if (kind !== "purchase") return undefined;

  const productIds = new Set(invoice.lines.map(line => line.productId));
  // Canonical movements are oldest first. A business date is only a fallback
  // for older invoices without a receiving record in the ledger.
  let receiptIndex = -1;
  for (let i = 0; i < movements.length; i += 1) {
    const row = movements[i];
    if (row.referenceId === invoice.id && row.referenceType === "purchase" && row.type === "purchase") receiptIndex = i;
  }
  return movements.some((row, index) => row.referenceId !== invoice.id && productIds.has(row.productId) &&
    (row.quantity !== 0 || row.looseDelta) &&
    (oldestFirst && receiptIndex >= 0 ? index > receiptIndex : row.date >= invoice.date)) ? "stock" : undefined;
}

function isOnlyInvoiceNotesPatch(invoice, patch) {
  return Object.keys(patch).every(key => key === "notes" || JSON.stringify(invoice[key]) === JSON.stringify(patch[key]));
}

module.exports = { invoiceEditLock, isOnlyInvoiceNotesPatch };
