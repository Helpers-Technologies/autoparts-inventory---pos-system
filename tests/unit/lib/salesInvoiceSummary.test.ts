import { describe, expect, it } from "vitest";
import { formatSalesSummaryCurrency, matchesSalesMetric, salesSummaryRows, salesSummaryTotals } from "../../../src/lib/salesInvoiceSummary";
import type { SalesInvoice, SalesReturn } from "../../../src/types";

const invoice = (id: string, total: number, amountReceived: number, extra = {}) => ({ id, total, amountReceived, remaining: total - amountReceived, ...extra }) as SalesInvoice;
const returned = (id: string, total: number) => ({ originalInvoiceId: id, total }) as SalesReturn;
describe("sales list net totals", () => {
  it("displays fractions without rounding, including scientific notation", () => {
    expect(formatSalesSummaryCurrency(1234.004, "ج.م")).toBe("1,234.004 ج.م");
    expect(formatSalesSummaryCurrency(1e-21, "ج.م")).toBe("0.000000000000000000001 ج.م");
  });
  it("removes a fully returned paid invoice and keeps the credit invoice outstanding", () => {
    const rows = salesSummaryRows([invoice("cash", 100, 0), invoice("credit", 80, 0)], [returned("cash", 100)]);
    expect(salesSummaryTotals(rows)).toEqual({ total: 80, received: 0, remaining: 80, returns: 100 });
    expect(rows.filter((row) => matchesSalesMetric(row, "total")).map((row) => row.id)).toEqual(["credit"]);
    expect(rows.filter((row) => matchesSalesMetric(row, "returns")).map((row) => row.id)).toEqual(["cash"]);
  });
  it("deducts partial and repeated returns only once and retains every fraction", () => {
    const rows = salesSummaryRows([invoice("a", 0.3, 0.1), invoice("b", 100, 40)], [returned("a", 0.04), returned("a", 0.006), returned("b", 20)]);
    expect(salesSummaryTotals(rows)).toEqual({ total: 80.254, received: 40.1, remaining: 40.154, returns: 20.046 });
    expect(rows[0].remaining).toBe(0.154);
  });
  it("excludes cancelled invoices and excess tender from the net invoice settlement", () => {
    const rows = salesSummaryRows([invoice("cancelled", 100, 100, { cancelled: true }), invoice("overpaid", 50, 80)], [returned("cancelled", 20)]);
    expect(salesSummaryTotals(rows)).toEqual({ total: 50, received: 50, remaining: 0, returns: 0 });
    expect(rows.filter((row) => matchesSalesMetric(row, "remaining"))).toHaveLength(0);
  });
});
