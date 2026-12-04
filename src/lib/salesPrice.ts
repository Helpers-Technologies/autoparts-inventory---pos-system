import type { InvoiceLine, Product, SahlPriceTier, SalesInvoice, SalesPriceType } from "../types";

const sahlPriceLabels: Record<SahlPriceTier, string> = {
  sahlPrice3: "سعر سهل الثالث",
  sahlPrice4: "سعر سهل الرابع",
};
const sahlPriceTiers: SahlPriceTier[] = ["sahlPrice3", "sahlPrice4"];

export function sahlProductPrices(product?: Product) {
  return sahlPriceTiers.flatMap(tier => {
    const price = product?.[tier];
    return price === undefined ? [] : [{ tier, label: sahlPriceLabels[tier], price }];
  });
}

export function selectSalesLinePrice(product: Product, selection: string): {
  priceType: SalesPriceType; price: number; sahlPriceTier?: SahlPriceTier;
} | undefined {
  if (selection === "wholesale" || selection === "retail") {
    return { priceType: selection, price: salesLinePrice(product, selection), sahlPriceTier: undefined };
  }
  if (selection === "sahlPrice3" || selection === "sahlPrice4") {
    const price = product[selection];
    if (price !== undefined) return { priceType: "wholesale", price, sahlPriceTier: selection };
  }
}

export function selectSalesInvoiceUnit(product: Product, selection: string) {
  const unit = product.additionalUnits?.find(row => "unit:" + row.id === selection);
  if (unit) return {
    priceType: "wholesale" as const,
    sahlPriceTier: undefined,
    price: Number((product.wholesalePrice / (product.piecesPerUnit ?? 1) * unit.baseQuantity).toFixed(4)),
    unitConversion: { unitId: unit.id, baseQuantity: unit.baseQuantity },
  };
  const standard = selectSalesLinePrice(product, selection);
  return standard && { ...standard, unitConversion: undefined };
}

export function salesPriceTypeLabel(priceType: SalesPriceType) {
  return priceType === "retail" ? "تجزئة" : "جملة";
}

export function resolveSalesLinePriceType(
  line: Pick<InvoiceLine, "priceType" | "isRetailUnit">,
  fallback: SalesPriceType
): SalesPriceType {
  return line.priceType ?? (line.isRetailUnit ? "retail" : fallback);
}

export function salesInvoicePriceTypeLabel(
  invoice: Pick<SalesInvoice, "priceType" | "lines">
) {
  const types = new Set(invoice.lines.map(line => salesLinePriceTypeLabel(line, invoice.priceType)));
  if (types.size > 1) return "متعدد";
  return types.values().next().value ?? salesPriceTypeLabel(invoice.priceType);
}

export function salesLinePriceTypeLabel(line: InvoiceLine, fallback: SalesPriceType) {
  return line.sahlPriceTier ? sahlPriceLabels[line.sahlPriceTier] : salesPriceTypeLabel(resolveSalesLinePriceType(line, fallback));
}

export function aggregateSalesPriceType(lines: Pick<InvoiceLine, "priceType" | "isRetailUnit">[]) {
  return lines.length > 0 && lines.every((line) => resolveSalesLinePriceType(line, "wholesale") === "retail")
    ? "retail"
    : "wholesale";
}

/**
 * The unit price a sales line takes for a given tier.
 *
 * A piece-enabled product sold at retail is priced per PIECE, and its
 * retailPrice already carries that; everything else is the tier's own price.
 * This lived inside SalesInvoiceNewPage, where the only way to test it was to
 * copy it into the test — and the copy drifted while still claiming to be
 * identical. Shared, so there is exactly one rule.
 */
export function salesLinePrice(
  product: Pick<Product, "retailPrice" | "wholesalePrice" | "piecesPerUnit">,
  priceType: SalesPriceType,
): number {
  if (priceType === "retail" && product.piecesPerUnit) return product.retailPrice;
  return priceType === "retail" ? product.retailPrice : product.wholesalePrice;
}
