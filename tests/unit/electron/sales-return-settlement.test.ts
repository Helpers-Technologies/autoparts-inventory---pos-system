import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { validateSalesReturnSettlement } = require("../../../electron/sales-return-settlement.cjs");

function debtReturn() {
  const original = {
    id: "invoice", customerId: "customer", branchId: "branch", date: "2026-12-02",
    total: 300, amountReceived: 100, remaining: 200, status: "partial", paymentType: "account",
  };
  return {
    original,
    settled: { ...original, remaining: 100 },
    returned: {
      id: "return", originalInvoiceId: original.id, customerId: original.customerId,
      total: 100, lines: [{ subtotal: 100 }], refundCash: false, refundAmount: 0,
      refundPayments: [], settlementMode: "debt-first", creditCreated: 0,
    },
    previousReturns: [],
    cashEntries: [{ referenceId: original.id, amount: 100, type: "sales-receipt", paymentMethod: "cash" }],
    postedEntries: [] as Array<{ referenceId: string; amount: number; type: string; paymentMethod: string }>,
  };
}

describe("authoritative sales return settlement", () => {
  it("accepts the debt-only transaction without a cash posting", () => {
    expect(() => validateSalesReturnSettlement(debtReturn())).not.toThrow();
  });

  it("rejects stale debt after another collection", () => {
    const plan = debtReturn();
    plan.original.amountReceived = 200;
    plan.original.remaining = 100;
    expect(() => validateSalesReturnSettlement(plan)).toThrow("invalid_sales_return_settlement");
  });

  it("rejects a payout when the return is posted to outstanding debt", () => {
    const plan = debtReturn();
    plan.postedEntries.push({
      referenceId: plan.returned.id, type: "adjustment", amount: -100, paymentMethod: "cash",
    });
    expect(() => validateSalesReturnSettlement(plan)).toThrow("invalid_sales_return_settlement");
  });
});
