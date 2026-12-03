export { getSalesRefundPayments, type RefundPayment } from "@partflow/sales-return-settlement";
import type { PaymentMethod, SalesReturn } from "../types";
import { PAYMENT_METHOD_LABELS } from "./format";

export function salesReturnMethods(ret: Pick<SalesReturn, "refundPayments" | "refundPaymentMethods" | "refundCash">): PaymentMethod[] {
  return [...new Set(ret.refundPayments?.map((payment) => payment.paymentMethod) ?? ret.refundPaymentMethods ?? (ret.refundCash ? ["cash" as const] : []))];
}

export function salesReturnLabel(ret: Pick<SalesReturn, "refundPayments" | "refundPaymentMethods" | "refundCash">): string {
  const methods = salesReturnMethods(ret);
  if (methods.length > 0) return `رد عبر ${methods.map((method) => PAYMENT_METHOD_LABELS[method] ?? method).join(" + ")}`;
  return ret.refundPayments || ret.refundPaymentMethods ? "تخفيض مديونية بدون رد مالي" : "تسوية تاريخية";
}
