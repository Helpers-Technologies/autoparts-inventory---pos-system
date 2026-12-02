import type { SalesInvoice } from "../types";

export function hasSettledCashPayment(invoice: SalesInvoice | undefined): boolean {
  return Boolean(invoice && !invoice.cancelled && invoice.paymentType === "cash" && invoice.remaining <= 0 && (invoice.amountReceived > 0 || (invoice.overpayment ?? 0) > 0));
}

export function assertSalesPaymentTermsEditable(invoice: SalesInvoice, patch: Pick<SalesInvoice, "paymentType" | "paymentDueDate">) {
  if (hasSettledCashPayment(invoice) && (patch.paymentType !== "cash" || Boolean(patch.paymentDueDate))) {
    throw new Error("الفاتورة مسددة كاش بالكامل؛ لا يمكن تحويلها إلى آجل أو إضافة تاريخ استحقاق");
  }
}
