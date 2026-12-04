import { moneyProportion, moneyMultiply, moneySubtract, moneySum } from "@partflow/decimal-money";
import { salesReturnVatAmounts } from "@partflow/sales-totals";
import type { InvoiceLine, ReturnLine, SalesInvoice } from "../types";

type ReturnSource = Pick<SalesInvoice, "lines" | "discount" | "vat">;

export function salesReturnUnitPrice(invoice: ReturnSource, line: InvoiceLine): number {
  const vatLine = invoice.vat?.lines.find(item => item.lineId === line.id);
  if (vatLine) return moneyProportion(moneySum([vatLine.taxableBase, vatLine.amount]), 1, line.quantity);
  const gross = moneySum(invoice.lines.map((item) => item.subtotal));
  // Allocate the invoice discount proportionally across merchandise. Shipping
  // is not returned by a merchandise return. No currency rounding is applied.
  return gross > 0 ? moneyProportion(line.price, Math.max(0, moneySubtract(gross, invoice.discount ?? 0)), gross) : line.price;
}

export function salesReturnSubtotal(
  invoice: ReturnSource,
  line: InvoiceLine,
  quantity: number,
  previous: ReturnLine[],
): number {
  if (quantity === 0) return 0;
  if (invoice.vat) return salesReturnVatAllocation(invoice, line, quantity, previous).subtotal;
  const gross = moneySum(invoice.lines.map(item => item.subtotal));
  if (gross === 0) return 0;
  const net = Math.max(0, moneySubtract(gross, invoice.discount ?? 0));
  const lineIndex = invoice.lines.findIndex(item => item.id === line.id);
  const offset = moneySum(invoice.lines.slice(0, lineIndex).map(item => item.subtotal));
  const onlyMatchingLine = invoice.lines.filter(item =>
    item.productId === line.productId && Boolean(item.isRetailUnit) === Boolean(line.isRetailUnit),
  ).length === 1;
  const earlier = previous.filter(item =>
    item.sourceLineId ? item.sourceLineId === line.id
      : item.id === line.id || (onlyMatchingLine && item.productId === line.productId && Boolean(item.isRetailUnit) === Boolean(line.isRetailUnit)),
  );
  const returned = moneySum(earlier.map(item => item.quantity));
  const cumulative = moneySum([returned, quantity]);
  const sourceValue = cumulative === line.quantity ? line.subtotal : moneyMultiply(cumulative, line.price);
  const share = (value: number) => moneyProportion(net, value, gross, "return-allocation");
  const allocated = moneySubtract(share(moneySum([offset, sourceValue])), share(offset));
  return moneySubtract(allocated, moneySum(earlier.map(item => item.subtotal)));
}

export function salesReturnVatAllocation(invoice: ReturnSource, line: InvoiceLine, quantity: number, previous: ReturnLine[]) {
  const source = invoice.vat?.lines.find(item => item.lineId === line.id);
  if (!source) throw new Error("invalid_sales_vat");
  const returnedQuantity = moneySum(previous.filter(item => item.sourceLineId === line.id).map(item => item.quantity));
  return salesReturnVatAmounts(source, line, quantity, returnedQuantity);
}

export function sameFinancialValue(a: number, b: number): boolean {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Number.EPSILON * 8 * Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE);
}

export function hasReturnableSalesQuantity(source: InvoiceLine[], previous: ReturnLine[]): boolean {
  const remaining = new Map(source.map(line => [line.id, line.quantity]));
  for (const old of previous) {
    let quantity = old.quantity;
    for (const line of source.filter(line => old.sourceLineId ? line.id === old.sourceLineId : line.productId === old.productId && Boolean(line.isRetailUnit) === Boolean(old.isRetailUnit))) {
      const used = Math.min(quantity, remaining.get(line.id) ?? 0);
      remaining.set(line.id, moneySubtract(remaining.get(line.id) ?? 0, used));
      quantity = moneySubtract(quantity, used);
    }
  }
  return [...remaining.values()].some(quantity => quantity > 0);
}

/** Resolve to original line IDs before any stock, cash or sequence mutation. */
export function validateReturnLines(
  source: InvoiceLine[], requested: ReturnLine[], previous: ReturnLine[] = [],
  priceFor: (line: InvoiceLine) => number = (line) => line.price,
  subtotalFor: (line: InvoiceLine, quantity: number, prior: ReturnLine[]) => number =
    (line, quantity) => moneyMultiply(quantity, priceFor(line)),
): ReturnLine[] {
  if (!requested.length) throw new Error("يجب تحديد بنود المرتجع");
  const remaining = new Map(source.map((line) => [line.id, line.quantity]));
  for (const old of previous) {
    let qty = old.quantity;
    const candidates = source.filter((line) => old.sourceLineId ? line.id === old.sourceLineId : line.productId === old.productId && Boolean(line.isRetailUnit) === Boolean(old.isRetailUnit));
    for (const line of candidates) {
      const used = Math.min(qty, remaining.get(line.id) ?? 0);
      remaining.set(line.id, moneySubtract(remaining.get(line.id) ?? 0, used));
      qty = moneySubtract(qty, used);
    }
  }
  const allocated = [...previous];
  return requested.map((item) => {
    const candidates = source.filter((line) => line.id === (item.sourceLineId ?? item.id));
    const matching = candidates.length ? candidates : item.sourceLineId ? [] : source.filter((line) => line.productId === item.productId && Boolean(line.isRetailUnit) === Boolean(item.isRetailUnit));
    if (matching.length !== 1) throw new Error("بند المرتجع لا يطابق بندًا محددًا في الفاتورة الأصلية");
    const line = matching[0];
    if (line.productId !== item.productId || Boolean(line.isRetailUnit) !== Boolean(item.isRetailUnit) || !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > (remaining.get(line.id) ?? 0)) throw new Error("كمية المرتجع تتجاوز الكمية المتاحة في البند الأصلي");
    const price = priceFor(line);
    const subtotal = subtotalFor(line, item.quantity, allocated);
    if (!sameFinancialValue(item.price, price) || !sameFinancialValue(item.subtotal, subtotal)) throw new Error("قيمة بند المرتجع لا تطابق الفاتورة الأصلية");
    remaining.set(line.id, moneySubtract(remaining.get(line.id) ?? 0, item.quantity));
    const normalized = { ...item, sourceLineId: line.id, productName: line.productName, unit: line.unit, unitConversion: line.unitConversion, priceType: line.priceType, price, subtotal, costPrice: line.costPrice };
    allocated.push(normalized);
    return normalized;
  });
}
