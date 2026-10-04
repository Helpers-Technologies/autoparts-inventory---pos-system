import { CASH_PAYMENT_METHODS } from "./format";
import type { CashierShift, PaymentMethod } from "../types";

export const NON_CASH_PAYMENT_METHODS = CASH_PAYMENT_METHODS.filter((method) => method !== "cash");

/** Validate and snapshot each non-cash amount separately from the drawer. */
export function reconcileShiftPayments(
  summary: CashierShift,
  actual: Partial<Record<PaymentMethod, number>>,
) {
  const closingPaymentMethodActuals: Partial<Record<PaymentMethod, number>> = {};
  const paymentMethodDifferences: Partial<Record<PaymentMethod, number>> = {};
  for (const method of NON_CASH_PAYMENT_METHODS) {
    const amount = actual[method];
    if (typeof amount !== "number" || !Number.isFinite(amount)) {
      throw new Error("أدخل مبلغًا فعليًا صحيحًا لكل وسيلة دفع، أو صفر إذا لم يوجد تحصيل");
    }
    const roundedAmount = Math.round(amount * 100) / 100;
    closingPaymentMethodActuals[method] = roundedAmount;
    paymentMethodDifferences[method] = Math.round(
      (roundedAmount - (summary.paymentMethodTotals?.[method] ?? 0)) * 100,
    ) / 100;
  }
  return { closingPaymentMethodActuals, paymentMethodDifferences };
}
