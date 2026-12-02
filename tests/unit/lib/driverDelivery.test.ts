import { describe, expect, it } from "vitest";
import { calculateDeliverySettlement } from "@partflow/delivery-settlement";
import { driverDeliverySummary } from "../../../src/lib/driverDelivery";
import { outstandingDeliveryCod } from "../../../src/lib/shipping";
import type { CashEntry, DeliveryOrder, SalesInvoice } from "../../../src/types";
const order = { id: "order", invoiceId: "sale", orderNumber: "D1", method: "branch_driver", driverId: "driver", driverName: "Awad", status: "delivered", shippingFee: 0.004, codAmount: 0.3, events: [], updatedAt: "2026-10-14", createdAt: "2026-10-14" } as unknown as DeliveryOrder;
const invoice = { id: "sale", invoiceNumber: "S1", customerName: "Customer", total: 0.3, remaining: 0.3, amountReceived: 0 } as SalesInvoice;
const calculate = (orderPatch = {}, invoicePatch = {}) => calculateDeliverySettlement({ order: { ...order, ...orderPatch }, invoice: { ...invoice, ...invoicePatch }, paymentMethod: "cash", timestamp: "2026-10-14T12:00:00Z", makeId: (prefix) => prefix });
describe("driver delivery wages", () => {
  it("does not re-add settled, returned or cancelled orders to delivery collection dues", () => {
    expect(outstandingDeliveryCod({ ...order, codSettledAt: "2026-10-14", codSettledAmount: 0.2 }, 0)).toBe(0);
    expect(outstandingDeliveryCod({ ...order, status: "returned" })).toBe(0);
    expect(outstandingDeliveryCod({ ...order, status: "cancelled" })).toBe(0);
    expect(outstandingDeliveryCod({ ...order, codSettledAmount: 0.1 })).toBe(0.2);
    expect(outstandingDeliveryCod(order, 0.1)).toBe(0.1);
  });
  it("retains sub-cent wages and keeps them out of sales commission", () => {
    const result = calculate();
    expect(result.cashEntries.map((entry) => entry.amount)).toEqual([0.3, -0.004]);
    expect(driverDeliverySummary("driver", [result.order], result.cashEntries, "2026-10")).toEqual({ earned: 0.004, paid: 0.004, remaining: 0 });
  });
  it("shows delivered unpaid wages while ignoring undelivered and unrelated orders", () => {
    const orders = [order, { ...order, id: "pending", status: "in_transit" as const }, { ...order, id: "other", driverId: "other" }];
    expect(driverDeliverySummary("driver", orders, [])).toEqual({ earned: 0.004, paid: 0, remaining: 0.004 });
  });
  it("shows wages in the actual payout month rather than the sale month", () => {
    const result = calculate({ updatedAt: "2026-09-30" });
    const cash = result.cashEntries.map((entry) => ({ ...entry, date: "2026-10-01" }));
    expect(driverDeliverySummary("driver", [result.order], cash, "2026-09").earned).toBe(0);
    expect(driverDeliverySummary("driver", [result.order], cash, "2026-10").paid).toBe(0.004);
  });
  it("rejects cancelled invoices and incomplete collection before producing movements", () => {
    expect(() => calculate({}, { cancelled: true })).toThrow("invoice_cancelled");
    expect(() => calculate({ codAmount: 0.1 })).toThrow("delivery_balance_not_fully_settled");
  });
  it("rejects invalid fees or missing driver identity", () => {
    expect(() => calculate({ shippingFee: -1 })).toThrow("invalid_delivery_money");
    expect(() => calculate({ shippingFee: Infinity })).toThrow("invalid_delivery_money");
    expect(() => calculate({ driverId: undefined })).toThrow("driver_not_found");
  });
  it("pays a prepaid delivered order without booking a second receipt", () => {
    const result = calculate({ codAmount: 0 }, { remaining: 0, amountReceived: 0.3 });
    expect(result.amount).toBe(0);
    expect(result.cashEntries.map((entry) => entry.amount)).toEqual([-0.004]);
  });
  it("does not fabricate a paid balance from metadata when the ledger is missing", () => {
    expect(() => calculate({ driverFeePaidAt: "2026-10-14" })).toThrow("driver_payout_record_missing");
    expect(driverDeliverySummary("driver", [{ ...order, driverFeePaidAt: "2026-10-14", driverFeePaidAmount: 0.004 }], [] as CashEntry[]).remaining).toBe(0.004);
  });
});
