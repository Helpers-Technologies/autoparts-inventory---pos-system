import { createDecimalMoneyAccumulator, decimalMoneyNumber, decimalMoneySum } from "@partflow/decimal-money";
import type { InvoiceLine, ReturnLine, SalesInvoice, SalesReturn } from "../types";

type ReportSale = Pick<SalesInvoice, "total" | "shippingFee" | "vat">;

export function merchandiseRevenue(invoice: ReportSale): number {
  return invoice.vat
    ? decimalMoneyNumber(decimalMoneySum([invoice.vat.taxableBase, -invoice.vat.shippingBase]))
    : decimalMoneyNumber(decimalMoneySum([invoice.total, -(invoice.shippingFee ?? 0)]));
}

export function merchandiseReturnRevenue(returned: Pick<SalesReturn, "total" | "vatAmount">): number {
  return decimalMoneyNumber(decimalMoneySum([returned.total, -(returned.vatAmount ?? 0)]));
}

export function merchandiseReturnLineRevenue(line: ReturnLine): number {
  return decimalMoneyNumber(decimalMoneySum([line.subtotal, -(line.vatAmount ?? 0)]));
}

export function merchandiseLineRevenue(invoice: SalesInvoice, line: InvoiceLine, linesGross = 0): number {
  const recordedBase = invoice.vat?.lines.find(item => item.lineId === line.id)?.taxableBase;
  return recordedBase ?? (line.subtotal - (linesGross > 0 ? (invoice.discount ?? 0) * (line.subtotal / linesGross) : 0));
}

export function merchandiseReportTotals(invoices: ReportSale[], returns: Pick<SalesReturn, "total" | "vatAmount">[]) {
  const gross = createDecimalMoneyAccumulator();
  const shipping = createDecimalMoneyAccumulator();
  const refunded = createDecimalMoneyAccumulator();
  for (const invoice of invoices) {
    const fee = invoice.vat?.shippingBase ?? invoice.shippingFee ?? 0;
    gross.add(invoice.vat?.taxableBase ?? invoice.total);
    gross.add(fee, -1);
    shipping.add(fee);
  }
  for (const returned of returns) {
    refunded.add(returned.total);
    refunded.add(returned.vatAmount ?? 0, -1);
  }
  const net = createDecimalMoneyAccumulator(gross.value());
  net.add(refunded.value(), -1);
  return {
    gross: decimalMoneyNumber(gross.value()),
    net: decimalMoneyNumber(net.value()),
    shipping: decimalMoneyNumber(shipping.value()),
    refunded: decimalMoneyNumber(refunded.value()),
  };
}
