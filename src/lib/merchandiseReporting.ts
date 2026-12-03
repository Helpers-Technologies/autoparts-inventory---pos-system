import { createDecimalMoneyAccumulator, decimalMoneyNumber, decimalMoneySum } from "@partflow/decimal-money";
import type { SalesInvoice, SalesReturn } from "../types";

type ReportSale = Pick<SalesInvoice, "total" | "shippingFee">;

export function merchandiseRevenue(invoice: ReportSale): number {
  return decimalMoneyNumber(decimalMoneySum([invoice.total, -(invoice.shippingFee ?? 0)]));
}

export function merchandiseReportTotals(invoices: ReportSale[], returns: Pick<SalesReturn, "total">[]) {
  const gross = createDecimalMoneyAccumulator();
  const shipping = createDecimalMoneyAccumulator();
  const refunded = createDecimalMoneyAccumulator();
  for (const invoice of invoices) {
    const fee = invoice.shippingFee ?? 0;
    gross.add(invoice.total);
    gross.add(fee, -1);
    shipping.add(fee);
  }
  for (const returned of returns) refunded.add(returned.total);
  const net = createDecimalMoneyAccumulator(gross.value());
  net.add(refunded.value(), -1);
  return {
    gross: decimalMoneyNumber(gross.value()),
    net: decimalMoneyNumber(net.value()),
    shipping: decimalMoneyNumber(shipping.value()),
    refunded: decimalMoneyNumber(refunded.value()),
  };
}
