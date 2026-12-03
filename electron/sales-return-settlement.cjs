"use strict";

const { moneyAdd, moneySubtract, moneySum, moneyProportion } = require("./decimal-money.cjs");
const { salesReturnVatAmounts } = require("./sales-totals.cjs");

function canApplyDebtFirst(invoice) {
  return invoice.paymentType === "account" && !invoice.collectOnDelivery && invoice.remaining > 0;
}

function salesReturnAmounts(invoice, total, refundCollected, previousReturnsTotal = 0) {
  const returned = Math.min(invoice.total, moneyAdd(total, previousReturnsTotal));
  const effectiveTotal = Math.max(0, moneySubtract(invoice.total, returned));
  const paidAndCredit = moneyAdd(invoice.amountReceived, invoice.overpayment ?? 0);
  const cashRefund = refundCollected ? Math.min(total, paidAndCredit) : 0;
  const retained = Math.max(0, moneySubtract(paidAndCredit, cashRefund));
  const amountReceived = Math.min(effectiveTotal, retained);
  return {
    cashRefund, effectiveTotal, amountReceived,
    remaining: Math.max(0, moneySubtract(effectiveTotal, amountReceived)),
    overpayment: Math.max(0, moneySubtract(retained, amountReceived)),
  };
}

const isMoneyPayment = (method, notes) =>
  method !== "credit" && !(method === "other" && notes === "رصيد دائن مستخدم");

/** Refund actual collections through their original channels, never an assumed cash drawer. */
function getSalesRefundPayments(
  invoice, amount, returns = [], cashEntries = [],
) {
  const available = new Map();
  const add = (method, value) => available.set(method, moneyAdd(available.get(method) ?? 0, value));
  const payments = (invoice.paymentLog ?? []).filter((payment) => payment.amount > 0 && isMoneyPayment(payment.paymentMethod, payment.notes));
  const receipts = cashEntries.filter((entry) => entry.referenceId === invoice.id && entry.type === "sales-receipt" && entry.amount > 0 && isMoneyPayment(entry.paymentMethod));
  const hasHistoricalPayments = payments.length > 0 || receipts.length > 0;
  if (payments.length > 0) {
    for (const payment of payments) add(payment.paymentMethod, payment.amount);
  } else if (receipts.length > 0) {
    for (const receipt of receipts) add(receipt.paymentMethod ?? "cash", receipt.amount);
  } else if (!invoice.paymentLog?.length && isMoneyPayment(invoice.paymentMethod)) {
    add(invoice.paymentMethod ?? "cash", moneyAdd(invoice.amountReceived, invoice.overpayment ?? 0));
  }
  if (hasHistoricalPayments) {
    for (const ret of returns.filter((item) => item.originalInvoiceId === invoice.id)) {
      const ledgerRefunds = cashEntries.filter((entry) => entry.referenceId === ret.id && entry.amount < 0 && entry.type === "adjustment");
      if (ledgerRefunds.length > 0) {
        for (const entry of ledgerRefunds) add(entry.paymentMethod ?? "cash", entry.amount);
      } else {
        for (const payment of ret.refundPayments ?? []) add(payment.paymentMethod, -payment.amount);
      }
    }
  }
  const buckets = [...available].filter(([, value]) => value > 0);
  const total = moneySum(buckets.map(([, value]) => value));
  const requested = Math.min(Math.max(0, amount), moneyAdd(invoice.amountReceived, invoice.overpayment ?? 0), total);
  if (requested <= 0) return [];
  // Preserve sub-cent refunds. The last channel absorbs the Number division
  // residual, so allocations conserve the requested amount without cent rounding.
  let left = requested;
  return buckets.map(([paymentMethod, value], index) => {
    const allocation = index === buckets.length - 1 ? left : Math.min(left, moneyProportion(requested,value,total,'legacy-product'));
    left = moneySubtract(left, allocation);
    return { paymentMethod, amount: allocation };
  }).filter((allocation) => allocation.amount > 0);
}

// Called with canonical rows and the candidate posting inside the write transaction.
function validateSalesReturnSettlement({ original, settled, returned, previousReturns, cashEntries, postedEntries }) {
  const invalid = () => { throw new Error("invalid_sales_return_settlement"); };
  if (!original || original.cancelled || !settled ||
    original.customerId !== returned.customerId ||
    settled.customerId !== original.customerId || settled.branchId !== original.branchId ||
    settled.total !== original.total || settled.paymentType !== original.paymentType ||
    !Array.isArray(returned.lines) || returned.lines.length === 0 ||
    returned.total !== moneySum(returned.lines.map(line => line.subtotal)) ||
    (returned.settlementMode !== "debt-first" && returned.settlementMode !== "original-payment")) invalid();

  const refundCollected = returned.settlementMode === "original-payment";
  if (!refundCollected && !canApplyDebtFirst(original)) invalid();

  const prior = previousReturns.filter(row => row.originalInvoiceId === original.id);
  if (JSON.stringify(settled.vat) !== JSON.stringify(original.vat)) invalid();
  if (original.vat) {
    const lineById = new Map(original.lines.map(line => [line.id, line]));
    const vatById = new Map(original.vat.lines.map(line => [line.lineId, line]));
    const priorQty = new Map();
    for (const line of prior.flatMap(row => row.lines)) {
      priorQty.set(line.sourceLineId, moneyAdd(priorQty.get(line.sourceLineId) ?? 0, line.quantity));
    }
    for (const line of returned.lines) {
      const source = lineById.get(line.sourceLineId);
      const vat = vatById.get(line.sourceLineId);
      const earlier = priorQty.get(line.sourceLineId) ?? 0;
      const cumulative = moneyAdd(earlier, line.quantity);
      if (!source || !vat || source.productId !== line.productId || Boolean(source.isRetailUnit) !== Boolean(line.isRetailUnit) ||
          line.quantity <= 0 || cumulative > source.quantity) invalid();
      const amounts = salesReturnVatAmounts(vat, source, line.quantity, earlier);
      if (line.subtotal !== amounts.subtotal || line.vatAmount !== amounts.vatAmount) invalid();
      priorQty.set(line.sourceLineId, cumulative);
    }
    if (returned.vatRate !== original.vat.rate || returned.vatAmount !== moneySum(returned.lines.map(line => line.vatAmount))) invalid();
  } else if (returned.vatRate !== undefined || returned.vatAmount !== undefined || returned.lines.some(line => line.vatAmount !== undefined)) {
    invalid();
  }
  const previousTotal = moneySum(prior.map(row => row.total));
  if (returned.total > moneySubtract(original.total, previousTotal)) invalid();
  const expected = salesReturnAmounts(original, returned.total, refundCollected, previousTotal);
  const refunds = getSalesRefundPayments(original, expected.cashRefund, prior, cashEntries);
  const matchesRefunds = (actual) => Array.isArray(actual) && actual.length === refunds.length &&
    refunds.every(refund => actual.some(row => row?.paymentMethod === refund.paymentMethod && row.amount === refund.amount));

  if (!matchesRefunds(returned.refundPayments) ||
    moneySum(refunds.map(row => row.amount)) !== expected.cashRefund ||
    returned.refundAmount !== expected.cashRefund ||
    (returned.creditCreated ?? 0) !== (refundCollected ? 0 : Math.max(0, moneySubtract(expected.overpayment, original.overpayment ?? 0))) ||
    returned.refundCash !== refunds.some(row => row.paymentMethod === "cash") ||
    settled.amountReceived !== expected.amountReceived || settled.remaining !== expected.remaining ||
    (settled.overpayment ?? 0) !== expected.overpayment) invalid();

  const status = expected.remaining === 0 ? "paid" : expected.amountReceived === 0 ? "unpaid" : "partial";
  if (settled.status !== status || settled.paymentDueDate !== (expected.remaining > 0 ? original.paymentDueDate : undefined)) invalid();

  const postings = postedEntries.filter(entry => entry.referenceId === returned.id);
  if (postings.some(entry => entry.type !== "adjustment" || entry.amount >= 0 ||
    (original.branchId && entry.branchId !== original.branchId))) invalid();
  if (!matchesRefunds(postings.map(row => ({ paymentMethod: row.paymentMethod, amount: -row.amount })))) invalid();
}

module.exports = { canApplyDebtFirst, salesReturnAmounts, getSalesRefundPayments, validateSalesReturnSettlement };
