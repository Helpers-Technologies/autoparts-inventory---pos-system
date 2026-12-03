"use strict";
const { moneyAdd, moneySubtract } = require("./decimal-money.cjs");

function calculateDeliverySettlement({ order, invoice, payoutEntry, paymentMethod, timestamp, makeId }) {
  if (!order) throw new Error("order_not_found");
  if (order.status !== "delivered") throw new Error("delivery_not_completed");
  if (!invoice || invoice.id !== order.invoiceId) throw new Error("invoice_not_found");
  if (invoice.cancelled) throw new Error("invoice_cancelled");
  for (const value of [order.codAmount, order.shippingFee, invoice.remaining, invoice.amountReceived]) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error("invalid_delivery_money");
  }
  const driverFee = order.method === "branch_driver" ? order.shippingFee : 0;
  if (driverFee > 0 && !order.driverId) throw new Error("driver_not_found");
  if (order.driverFeePaidAt && !payoutEntry) throw new Error("driver_payout_record_missing");
  const amount = order.codSettledAt ? 0 : Math.min(order.codAmount, invoice.remaining);
  if (invoice.remaining > amount) throw new Error("delivery_balance_not_fully_settled");
  if (!amount && !order.codSettledAt && order.codAmount > 0 && invoice.amountReceived <= 0) throw new Error("invoice_already_paid");
  const driverFeePaid = payoutEntry ? 0 : driverFee;
  if (order.codSettledAt && !driverFeePaid) throw new Error("cod_already_settled");
  const day = new Date(timestamp);
  const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const cashEntries = [];
  let nextInvoice = invoice;
  if (amount > 0) {
    nextInvoice = { ...invoice, amountReceived: moneyAdd(invoice.amountReceived, amount), remaining: moneySubtract(invoice.remaining, amount), status: "paid",
      paymentLog: [...(invoice.paymentLog || []), { id: makeId("slog"), date, amount, paymentMethod, notes: `توريد تحصيل أمر التوصيل ${order.orderNumber}` }] };
    cashEntries.push({ id: makeId("cash_cod"), type: "sales-receipt", amount, date, paymentMethod, referenceId: invoice.id,
      description: `توريد تحصيل أمر التوصيل ${order.orderNumber} — ${invoice.customerName}` });
  }
  if (driverFeePaid > 0) cashEntries.push({ id: `cash_driver_delivery_${order.id}`, type: "manual-remove", amount: -driverFeePaid, date, paymentMethod: "cash",
    referenceId: `driver-delivery:${order.id}`, description: `أجر توصيل ${order.driverName || "السائق"} — ${order.orderNumber} — ${invoice.invoiceNumber}` });
  const recordedFee = payoutEntry ? Math.abs(payoutEntry.amount) : driverFeePaid;
  const nextOrder = { ...order,
    codSettledAmount: order.codSettledAmount ?? (amount || Math.min(order.codAmount, invoice.amountReceived)),
    codSettledAt: order.codSettledAt || timestamp, codSettlementMethod: order.codSettlementMethod || paymentMethod,
    ...(recordedFee > 0 ? { driverFeePaidAmount: recordedFee, driverFeePaidAt: payoutEntry?.createdAt || order.driverFeePaidAt || timestamp,
      driverFeeCashEntryId: payoutEntry?.id || `cash_driver_delivery_${order.id}` } : {}),
    updatedAt: timestamp,
    events: [{ id: makeId("delivery-event"), status: "delivered", occurredAt: timestamp, source: "user",
      label: driverFeePaid > 0 ? `توريد التحصيل ${amount} وصرف أجر السائق ${driverFeePaid}` : `تم توريد مبلغ التحصيل (${amount})` }, ...(order.events || [])] };
  return { invoice: nextInvoice, order: nextOrder, cashEntries, amount, driverFeePaid };
}
module.exports = { calculateDeliverySettlement };
