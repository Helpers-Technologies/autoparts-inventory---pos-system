import type { CashEntry, PaymentMethod, SalesInvoice, SalesReturn } from "../types";
import { PAYMENT_METHOD_LABELS } from "./format";

export function salesReturnMethods(ret: Pick<SalesReturn, "refundPayments" | "refundPaymentMethods" | "refundCash">): PaymentMethod[] {
  return [...new Set(ret.refundPayments?.map((payment) => payment.paymentMethod) ?? ret.refundPaymentMethods ?? (ret.refundCash ? ["cash" as const] : []))];
}

export function salesReturnLabel(ret: Pick<SalesReturn, "refundPayments" | "refundPaymentMethods" | "refundCash">): string {
  const methods = salesReturnMethods(ret);
  if (methods.length > 0) return `رد عبر ${methods.map((method) => PAYMENT_METHOD_LABELS[method] ?? method).join(" + ")}`;
  return ret.refundPayments || ret.refundPaymentMethods ? "تخفيض مديونية بدون رد مالي" : "تسوية تاريخية";
}

export interface RefundPayment {
  paymentMethod: PaymentMethod;
  amount: number;
}

const isMoneyPayment = (method?: PaymentMethod, notes?: string) =>
  method !== "credit" && !(method === "other" && notes === "رصيد دائن مستخدم");

/** Refund actual collections through their original channels, never an assumed cash drawer. */
export function getSalesRefundPayments(
  invoice: SalesInvoice,
  amount: number,
  returns: SalesReturn[] = [],
  cashEntries: CashEntry[] = [],
): RefundPayment[] {
  const available = new Map<PaymentMethod, number>();
  const add = (method: PaymentMethod, value: number) => available.set(method, (available.get(method) ?? 0) + Math.round(value * 100));
  const payments = (invoice.paymentLog ?? []).filter((payment) => payment.amount > 0 && isMoneyPayment(payment.paymentMethod, payment.notes));
  const receipts = cashEntries.filter((entry) => entry.referenceId === invoice.id && entry.type === "sales-receipt" && entry.amount > 0 && isMoneyPayment(entry.paymentMethod));
  const hasHistoricalPayments = payments.length > 0 || receipts.length > 0;
  if (payments.length > 0) {
    for (const payment of payments) add(payment.paymentMethod, payment.amount);
  } else if (receipts.length > 0) {
    for (const receipt of receipts) add(receipt.paymentMethod ?? "cash", receipt.amount);
  } else if (!invoice.paymentLog?.length && isMoneyPayment(invoice.paymentMethod)) {
    add(invoice.paymentMethod ?? "cash", invoice.amountReceived + (invoice.overpayment ?? 0));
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
  const buckets = [...available].filter(([, cents]) => cents > 0);
  const totalCents = buckets.reduce((sum, [, cents]) => sum + cents, 0);
  const requestedCents = Math.min(Math.round(Math.max(0, amount) * 100), Math.round(Math.max(0, invoice.amountReceived + (invoice.overpayment ?? 0)) * 100), totalCents);
  if (requestedCents <= 0) return [];
  // Largest remainders preserve exact cents when a mixed payment is refunded proportionally.
  const allocations = buckets.map(([paymentMethod, cents]) => {
    const exact = requestedCents * cents / totalCents;
    return { paymentMethod, cents: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = requestedCents - allocations.reduce((sum, item) => sum + item.cents, 0);
  const byRemainder = [...allocations].sort((a, b) => b.remainder - a.remainder);
  for (const allocation of byRemainder) {
    if (remaining <= 0) break;
    allocation.cents += 1;
    remaining -= 1;
  }
  return allocations.filter((allocation) => allocation.cents > 0).map((allocation) => ({ paymentMethod: allocation.paymentMethod, amount: allocation.cents / 100 }));
}
