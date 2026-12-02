import { moneyAdd, moneySubtract, moneySum, moneyProportion } from "@partflow/decimal-money";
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
  const add = (method: PaymentMethod, value: number) => available.set(method, moneyAdd(available.get(method) ?? 0, value));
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
