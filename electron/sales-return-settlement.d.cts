import type { CashEntry, PaymentMethod, SalesInvoice, SalesReturn } from "../src/types";

export type RefundPayment = { paymentMethod: PaymentMethod; amount: number };

export function canApplyDebtFirst(invoice: Pick<SalesInvoice, "paymentType" | "collectOnDelivery" | "remaining">): boolean;

export function salesReturnAmounts(
  invoice: Pick<SalesInvoice, "total" | "amountReceived" | "overpayment">,
  total: number,
  refundCollected: boolean,
  previousReturnsTotal?: number,
): { cashRefund: number; effectiveTotal: number; amountReceived: number; remaining: number; overpayment: number };

export function getSalesRefundPayments(
  invoice: SalesInvoice, amount: number, returns?: SalesReturn[], cashEntries?: CashEntry[],
): RefundPayment[];
