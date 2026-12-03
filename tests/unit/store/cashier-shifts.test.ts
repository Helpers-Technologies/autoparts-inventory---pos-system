import { describe, expect, it } from "vitest";
import { computeShiftSummary } from "../../../src/store/_pure";
import { reconcileShiftPayments } from "../../../src/lib/shiftReconciliation";
import { buildShiftCardRows, EMPTY_SHIFT_FILTERS, filterShiftCardRows } from "../../../src/lib/shiftActivity";
import type { ShiftCardKind } from "../../../src/lib/shiftActivity";
import type { CashEntry, CashierShift, SalesInvoice, SalesReturn } from "../../../src/types";

const shift: CashierShift = {
  id: "shift-1",
  shiftNumber: 1,
  cashierId: "cashier-1",
  cashierName: "الكاشير الأول",
  cashierUsername: "cashier",
  openedAt: "2026-07-23T08:00:00.000Z",
  status: "open",
  openingCash: 500,
  expectedCash: 500,
  totalSalesCount: 0,
  totalSalesAmount: 0,
  totalCashSales: 0,
  totalVisaSales: 0,
  totalCreditSales: 0,
  totalRefunds: 0,
  totalExpenses: 0,
  salesInvoiceIds: [],
};

function invoice(id: string, total: number, overrides: Partial<SalesInvoice> = {}): SalesInvoice {
  return {
    id,
    invoiceNumber: id,
    date: "2026-07-23",
    customerId: "customer-1",
    customerName: "عميل",
    lines: [],
    total,
    amountReceived: total,
    remaining: 0,
    paymentType: "cash",
    paymentMethod: "cash",
    priceType: "retail",
    status: "paid",
    createdByUserId: "cashier-1",
    shiftId: "shift-1",
    createdAt: "2026-07-23T09:00:00.000Z",
    ...overrides,
  };
}

function entry(id: string, amount: number, overrides: Partial<CashEntry> = {}): CashEntry {
  return {
    id,
    type: "sales-receipt",
    amount,
    description: id,
    date: "2026-07-23",
    paymentMethod: "cash",
    shiftId: "shift-1",
    createdByUserId: "cashier-1",
    createdAt: "2026-07-23T09:00:00.000Z",
    ...overrides,
  };
}

describe("computeShiftSummary", () => {
  it("preserves fractional receipts, method totals and counted amounts", () => {
    const summary = computeShiftSummary({ shift: { ...shift, openingCash: 0.004 }, salesInvoices: [], salesReturns: [], cashEntries: [
      entry("cash-fraction", 0.004),
      entry("card-fraction-1", 0.004, { paymentMethod: "card" }),
      entry("card-fraction-2", 0.004, { paymentMethod: "card" }),
    ] });
    expect(summary.expectedCash).toBe(0.008);
    expect(summary.totalVisaSales).toBe(0.008);
    expect(summary.paymentMethodTotals?.card).toBe(0.008);
    const result = reconcileShiftPayments(summary, { card: 0.009, instapay: 0, vodafone: 0, bank: 0, other: 0 });
    expect(result.closingPaymentMethodActuals.card).toBe(0.009);
    expect(result.paymentMethodDifferences.card).toBe(0.001);
  });
  it("isolates the current cashier shift and reconciles physical cash correctly", () => {
    const salesInvoices = [
      invoice("cash-sale", 100),
      invoice("account-sale", 100, { paymentType: "account", amountReceived: 30, remaining: 70 }),
      invoice("electronic-sale", 80, { paymentMethod: "instapay" }),
      invoice("other-shift-sale", 999, { shiftId: "shift-2", createdByUserId: "cashier-2" }),
    ];
    const salesReturns: SalesReturn[] = [{
      id: "return-1",
      returnNumber: "RET-1",
      date: "2026-07-23",
      originalInvoiceId: "cash-sale",
      originalInvoiceNumber: "cash-sale",
      customerId: "customer-1",
      customerName: "عميل",
      lines: [],
      total: 10,
      refundCash: true,
      createdAt: "2026-07-23T10:00:00.000Z",
    }];
    const cashEntries = [
      entry("cash-receipt", 100, { referenceId: "cash-sale" }),
      entry("account-collection", 30, { referenceId: "account-sale" }),
      entry("electronic-receipt", 80, { referenceId: "electronic-sale", paymentMethod: "instapay" }),
      entry("cash-add", 20, { type: "manual-add" }),
      entry("sales-refund", -10, { type: "adjustment", referenceId: "return-1", description: "مرتجع مبيعات" }),
      entry("expense", -15, { type: "purchase-payment", description: "مصروف نقدي" }),
      entry("other-shift", 999, { shiftId: "shift-2", createdByUserId: "cashier-2" }),
    ];

    const summary = computeShiftSummary({ shift, salesInvoices, cashEntries, salesReturns });

    expect(summary.totalSalesCount).toBe(3);
    expect(summary.totalSalesAmount).toBe(280);
    expect(summary.totalCashSales).toBe(130);
    expect(summary.totalCashAdditions).toBe(20);
    expect(summary.totalVisaSales).toBe(80);
    expect(summary.totalCreditSales).toBe(70);
    expect(summary.totalRefunds).toBe(10);
    expect(summary.totalExpenses).toBe(15);
    expect(summary.expectedCash).toBe(625);
    expect(summary.salesInvoiceIds).not.toContain("other-shift-sale");
    const input = { shift, salesInvoices, cashEntries, salesReturns };
    const expected: [ShiftCardKind, number][] = [["opening", 500], ["cashSales", 130], ["additions", 20], ["nonCash", 80], ["credit", 70], ["refunds", 10], ["expenses", 15]];
    for (const [kind, total] of expected) {
      const rows = buildShiftCardRows(input, { kind });
      expect(rows.reduce((sum, row) => sum + row.amount, 0), kind).toBe(total);
      expect(rows.map((row) => row.id)).not.toContain("other-shift");
    }
    expect(buildShiftCardRows(input, { kind: "nonCash", method: "card" })).toEqual([]);
    expect(buildShiftCardRows(input, { kind: "nonCash", method: "instapay" })[0]).toMatchObject({ reference: "electronic-sale", party: "عميل", amount: 80 });
    expect(buildShiftCardRows(input, { kind: "refunds" })[0]).toMatchObject({ reference: "RET-1", type: "مرتجع مبيعات", amount: 10 });
    expect(buildShiftCardRows(input, { kind: "credit" })[0]).toMatchObject({ amount: 70, invoiceTotal: 100, received: 30, remaining: 70 });
  });

  it("matches legacy linked entries without mixing a different cashier's invoices", () => {
    const salesInvoices = [invoice("legacy", 100, { shiftId: undefined }), invoice("unrelated", 999, { shiftId: undefined, createdByUserId: "cashier-2" })];
    const cashEntries = [entry("legacy-payment", 100, { shiftId: undefined, referenceId: "legacy" }), entry("unrelated-payment", 999, { shiftId: undefined, referenceId: "unrelated" })];
    expect(buildShiftCardRows({ shift, salesInvoices, cashEntries, salesReturns: [] }, { kind: "cashSales" }).map((row) => row.id)).toEqual(["legacy-payment"]);
  });

  it("combines Arabic search, inclusive dates, amount, method, type and party filters with sorting", () => {
    const rows = buildShiftCardRows({ shift, salesInvoices: [invoice("INV-1", 100, { customerName: "أحمد" })], salesReturns: [], cashEntries: [
      entry("one", 50, { referenceId: "INV-1", description: "تحصيل أحمد", date: "2026-07-23", createdAt: "2026-07-23T09:00:00Z" }),
      entry("two", 80, { referenceId: "INV-1", description: "تحصيل أحمد", date: "2026-07-24", createdAt: "2026-07-24T10:00:00Z" }),
      entry("three", 10, { referenceId: "INV-1", description: "تحصيل أحمد", date: "2026-07-24", createdAt: "2026-07-24T11:00:00Z" }),
    ] }, { kind: "cashSales" });
    const filters = { ...EMPTY_SHIFT_FILTERS, query: "احمد INV", dateFrom: "2026-07-23", dateTo: "2026-07-24", minAmount: "20", maxAmount: "90", method: "cash", type: "تحصيل مبيعات", party: "أحمد", sort: "amount-desc" };
    expect(filterShiftCardRows(rows, filters).map((row) => row.id)).toEqual(["two", "one"]);
    expect(filterShiftCardRows(rows, { ...filters, dateFrom: "2026-07-24" }).map((row) => row.id)).toEqual(["two"]);
    expect(filterShiftCardRows(rows, { ...filters, sort: "amount-asc" }).map((row) => row.id)).toEqual(["one", "two"]);
    expect(filterShiftCardRows(rows, { ...EMPTY_SHIFT_FILTERS, sort: "date-asc" }).map((row) => row.id)).toEqual(["one", "two", "three"]);
    expect(rows.map((row) => row.id)).toEqual(["one", "two", "three"]);
    expect(filterShiftCardRows(rows, { ...filters, query: "غير موجود" })).toEqual([]);
    expect(filterShiftCardRows(rows, { ...EMPTY_SHIFT_FILTERS, query: "كاش ٨٠" }).map((row) => row.id)).toEqual(["two"]);
  });
});

describe("shift payment reconciliation", () => {
  const actual = { card: 95, instapay: 82, vodafone: 0 };

  it("keeps a card shortage separate from an InstaPay surplus and the cash drawer", () => {
    const summary = { ...shift, paymentMethodTotals: { card: 100, instapay: 80 } };
    const result = reconcileShiftPayments(summary, actual);
    expect(result.closingPaymentMethodActuals).toEqual(actual);
    expect(result.paymentMethodDifferences).toEqual({ card: -5, instapay: 2, vodafone: 0 });
    expect(summary.expectedCash).toBe(500);
    expect(actual).toEqual({ card: 95, instapay: 82, vodafone: 0 });
  });

  it.each([undefined, NaN, Infinity])("rejects invalid non-cash amounts (%s)", (amount) => {
    expect(() => reconcileShiftPayments(shift, { ...actual, card: amount })).toThrow();
  });

  it("reconciles a net outgoing non-cash refund without changing the physical drawer", () => {
    const summary = computeShiftSummary({ shift, salesInvoices: [], salesReturns: [], cashEntries: [entry("card-refund", -100, { type: "adjustment", paymentMethod: "card", description: "رد مبلغ مرتجع مبيعات" })] });
    expect(summary.paymentMethodTotals?.card).toBe(-100);
    expect(summary.expectedCash).toBe(500);
    const result = reconcileShiftPayments(summary, { card: -100, instapay: 0, vodafone: 0 });
    expect(result.paymentMethodDifferences.card).toBe(0);
    expect(buildShiftCardRows({ shift, salesInvoices: [], salesReturns: [], cashEntries: [entry("card-refund", -100, { type: "adjustment", paymentMethod: "card", description: "رد مبلغ مرتجع مبيعات" })] }, { kind: "nonCash", method: "card" })[0].amount).toBe(-100);
  });

  it("rounds reconciliation to currency precision and retains explicitly counted zero", () => {
    const result = reconcileShiftPayments({ ...shift, paymentMethodTotals: { card: 10.1 } }, { ...actual, card: 10.2, instapay: 0 });
    expect(result.paymentMethodDifferences.card).toBe(0.1);
    expect(result.closingPaymentMethodActuals.instapay).toBe(0);
  });
});
