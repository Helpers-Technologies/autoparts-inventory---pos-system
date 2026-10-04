import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  calculateCustomerAccountBalance,
  computeSalesPaymentView,
  normalizeInitialSalesPayment,
  requiresCreditSalesFeature,
} from "../../../src/store/_pure";

describe("COD licensing", () => {
  it("does not treat carrier collection as a licensed credit sale", () => {
    expect(requiresCreditSalesFeature("account", true)).toBe(false);
  });

  it("still requires the credit-sales feature for a normal account invoice", () => {
    expect(requiresCreditSalesFeature("account", false)).toBe(true);
    expect(requiresCreditSalesFeature("cash", false)).toBe(false);
  });

  it("forces a COD invoice to start uncollected even if cash defaults leak in", () => {
    expect(
      normalizeInitialSalesPayment({
        amountReceived: 232,
        overpayment: 15,
        paymentType: "cash",
        paymentMethod: "cash",
        collectOnDelivery: true,
      }),
    ).toEqual({
      amountReceived: 0,
      overpayment: undefined,
      paymentType: "account",
      paymentMethod: undefined,
    });
  });

  it("does not charge pending COD orders to the customer's credit account", () => {
    expect(
      calculateCustomerAccountBalance(
        [
          {
            customerId: "customer-1",
            remaining: 232,
            collectOnDelivery: true,
          },
          {
            customerId: "customer-1",
            remaining: 80,
            collectOnDelivery: false,
          },
        ],
        "customer-1",
      ),
    ).toBe(80);
  });
});

describe("computeSalesPaymentView", () => {
  it.each([[100, 0, 100, 0], [100, 70, 30, 0], [100, 100, 0, 0], [100, 130, 0, 30]])("counts only actual payments (%s / %s)", (invoiceNet, amountReceived, due, change) => {
    expect(computeSalesPaymentView({ invoiceNet, amountReceived })).toEqual({ totalEffective: amountReceived, remainingDue: due, customerChange: change });
  });
  it("keeps nonnegative payment math and exact conservation", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100000 }), fc.integer({ min: 0, max: 100000 }), (invoiceNet, amountReceived) => {
      const view = computeSalesPaymentView({ invoiceNet, amountReceived });
      return view.totalEffective === amountReceived && view.remainingDue >= 0 && view.customerChange >= 0 && view.totalEffective + view.remainingDue - view.customerChange === invoiceNet;
    }));
  });
});
