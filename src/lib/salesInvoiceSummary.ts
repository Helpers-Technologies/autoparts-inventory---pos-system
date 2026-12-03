import { decimalMoneySum, moneySum, moneySubtract } from "@partflow/decimal-money";
import type { SalesInvoice, SalesReturn } from "../types";

export type SalesSummaryMetric = "total" | "received" | "remaining" | "returns";
export type SalesSummaryRow = SalesInvoice & { netTotal: number; returnTotal: number };

export function formatSalesSummaryCurrency(amount: number, currency = "ج.م") {
  const [whole, fraction = ""] = decimalMoneySum([amount]).split(".");
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction.padEnd(2, "0")} ${currency}`;
}

export function salesSummaryRows(invoices: SalesInvoice[], returns: SalesReturn[]): SalesSummaryRow[] {
  const byInvoice = new Map<string, number[]>();
  for (const item of returns) {
    const amounts = byInvoice.get(item.originalInvoiceId) ?? [];
    amounts.push(item.total);
    byInvoice.set(item.originalInvoiceId, amounts);
  }
  return invoices.map((invoice) => {
    const returnTotal = invoice.cancelled ? 0 : moneySum(byInvoice.get(invoice.id) ?? []);
    const netTotal = invoice.cancelled ? 0 : Math.max(0, moneySubtract(invoice.total, returnTotal));
    const remaining = invoice.cancelled ? 0 : Math.max(0, moneySubtract(netTotal, Math.min(invoice.amountReceived, netTotal)));
    return { ...invoice, returnTotal, netTotal, remaining };
  });
}

export function salesSummaryTotals(rows: SalesSummaryRow[]) {
  const active = rows.filter((row) => !row.cancelled);
  return {
    total: moneySum(active.map((row) => row.netTotal)),
    received: moneySum(active.map((row) => Math.min(row.amountReceived, row.netTotal))),
    remaining: moneySum(active.map((row) => Math.max(0, moneySubtract(row.netTotal, Math.min(row.amountReceived, row.netTotal))))),
    returns: moneySum(active.map((row) => row.returnTotal)),
  };
}

export function matchesSalesMetric(row: SalesSummaryRow, metric: SalesSummaryMetric | "") {
  if (!metric) return true;
  if (row.cancelled) return false;
  if (metric === "returns") return row.returnTotal > 0;
  if (metric === "received") return Math.min(row.amountReceived, row.netTotal) > 0;
  if (metric === "remaining") return row.netTotal > row.amountReceived;
  return row.netTotal > 0;
}
