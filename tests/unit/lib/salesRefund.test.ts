import { describe, expect, it } from "vitest";
import { getSalesRefundPayments, salesReturnLabel } from "../../../src/lib/salesRefund";
import type { CashEntry, PaymentMethod, SalesInvoice, SalesReturn } from "../../../src/types";

const invoice: SalesInvoice = {
  id: "sale-1", invoiceNumber: "INV-1", customerId: "customer-1", customerName: "عميل", date: "2026-10-04",
  createdAt: "2026-10-04T09:00:00Z", lines: [], total: 300, amountReceived: 300, remaining: 0,
  status: "paid", paymentType: "cash", priceType: "retail",
};

describe("automatic original-channel refunds", () => {
  it("preserves fractions smaller than a cent", () => {
    expect(getSalesRefundPayments({ ...invoice, amountReceived: 0.004 }, 0.004)).toEqual([{ paymentMethod: "cash", amount: 0.004 }]);
  });
  it.each(["cash", "card", "instapay", "vodafone"] as PaymentMethod[])("refunds %s through its original payment method", (paymentMethod) => {
    expect(getSalesRefundPayments({ ...invoice, paymentMethod }, 100)).toEqual([{ paymentMethod, amount: 100 }]);
  });

  it("splits a mixed payment proportionally without imposing cent rounding", () => {
    const payments = getSalesRefundPayments({ ...invoice, paymentLog: [
      { id: "one", date: invoice.date, paymentMethod: "card", amount: 100 },
      { id: "two", date: invoice.date, paymentMethod: "instapay", amount: 200 },
    ] }, 100);
    expect(payments).toEqual([{ paymentMethod: "card", amount: 33.33333333333333 }, { paymentMethod: "instapay", amount: 66.66666666666667 }]);
    expect(payments.reduce((sum, payment) => sum + payment.amount, 0)).toBe(100);
  });

  it("deducts earlier refunds exactly once and never refunds an exhausted channel", () => {
    const previousReturn: SalesReturn = { id: "return-1", returnNumber: "RET-1", originalInvoiceId: invoice.id, originalInvoiceNumber: invoice.invoiceNumber,
      customerId: invoice.customerId, customerName: invoice.customerName, date: invoice.date, createdAt: invoice.createdAt, total: 100, refundCash: false, lines: [],
      refundPayments: [{ paymentMethod: "card", amount: 100 }],
    };
    const cashEntry: CashEntry = { id: "refund-1", referenceId: previousReturn.id, type: "adjustment", amount: -100, date: invoice.date, description: "مرتجع", paymentMethod: "card" };
    const mixedInvoice = { ...invoice, amountReceived: 200, paymentLog: [
      { id: "one", date: invoice.date, paymentMethod: "card" as const, amount: 100 },
      { id: "two", date: invoice.date, paymentMethod: "instapay" as const, amount: 200 },
    ] };
    expect(getSalesRefundPayments(mixedInvoice, 100, [previousReturn], [cashEntry])).toEqual([{ paymentMethod: "instapay", amount: 100 }]);
    expect(getSalesRefundPayments(mixedInvoice, 100, [previousReturn])).toEqual([{ paymentMethod: "instapay", amount: 100 }]);
  });

  it("never pays out more than actually collected, and unpaid returns make no money movement", () => {
    expect(getSalesRefundPayments({ ...invoice, amountReceived: 60 }, 200)).toEqual([{ paymentMethod: "cash", amount: 60 }]);
    expect(getSalesRefundPayments({ ...invoice, amountReceived: 0 }, 200)).toEqual([]);
  });

  it("does not turn a historical balance payment into an invented cash payment", () => {
    expect(getSalesRefundPayments({ ...invoice, paymentMethod: "cash", paymentLog: [
      { id: "legacy", date: invoice.date, paymentMethod: "credit", amount: 300 },
    ] }, 100)).toEqual([]);
  });

  it("labels original-channel refunds and unpaid debt adjustments without wallet terminology", () => {
    expect(salesReturnLabel({ refundCash: false, refundPayments: [{ paymentMethod: "card", amount: 100 }] })).toBe("رد عبر فيزا / ماكينة");
    expect(salesReturnLabel({ refundCash: false, refundPayments: [] })).toBe("تخفيض مديونية بدون رد مالي");
    expect(salesReturnLabel({ refundCash: false, refundPaymentMethods: ["instapay"] })).toBe("رد عبر إنستاباي");
    expect(salesReturnLabel({ refundCash: false })).toBe("تسوية تاريخية");
  });
});
