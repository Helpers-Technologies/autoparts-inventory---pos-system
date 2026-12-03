import { expect, it } from "vitest";
import { createRequire } from "node:module";
import { salesReturnVatAmounts } from "@partflow/sales-totals";
import { merchandiseReportTotals } from "../../../src/lib/merchandiseReporting";
import { salesTotalsView } from "../../../src/lib/salesTotals";

const require = createRequire(import.meta.url);
const { calculateInvoiceTaxBreakdown } = require("../../../electron/einvoicing/tax-math.cjs");

it("adds exclusive VAT after discount while retaining the shipping tax split", () => {
  const sale = salesTotalsView([{ quantity: 1, price: 100 }], 10, 10, { mode: "exclusive", rate: 14 });
  expect(sale).toMatchObject({
    gross: 100, invoiceNet: 114,
    vat: { mode: "exclusive", rate: 14, taxableBase: 100, amount: 14, shippingBase: 10, shippingTax: 1.4 },
  });
});

it("extracts inclusive VAT without increasing the amount the customer pays", () => {
  const sale = salesTotalsView([{ quantity: 2, price: 57 }], 0, 0, { mode: "inclusive", rate: 14 });
  expect(sale).toMatchObject({
    gross: 114, invoiceNet: 114,
    vat: { mode: "inclusive", rate: 14, taxableBase: 100, amount: 14, shippingBase: 0, shippingTax: 0 },
  });
});

it("keeps ordinary invoice calculations tax-free when the operator leaves VAT unset", () => {
  const sale = salesTotalsView([{ quantity: 1, price: 99.99 }], 0, 10);
  expect(sale.invoiceNet).toBe(109.99);
  expect(sale.vat).toBeUndefined();
});

it("conserves rounded VAT and merchandise revenue across separate partial returns", () => {
  const line = { id: "L1", quantity: 3, price: 0.05 };
  const sale = salesTotalsView([line], 0, 0, { mode: "exclusive", rate: 14 });
  const vat = sale.vat!;
  const portions = [0, 1, 2].map(prior => salesReturnVatAmounts(vat.lines[0], line, 1, prior));
  expect(portions).toEqual([
    { subtotal: 0.06, vatAmount: 0.01 },
    { subtotal: 0.05, vatAmount: 0 },
    { subtotal: 0.06, vatAmount: 0.01 },
  ]);
  const returns = portions.map(portion => ({ total: portion.subtotal, vatAmount: portion.vatAmount }));
  expect(merchandiseReportTotals([{ total: sale.invoiceNet, vat }], returns))
    .toEqual({ gross: 0.15, net: 0, shipping: 0, refunded: 0.15 });
  const fiscal = calculateInvoiceTaxBreakdown({
    originalInvoiceId: "INV", vatRate: 14,
    lines: [{ quantity: 1, price: 0.057, ...portions[0] }],
  }, { vatRate: 10, taxInclusive: false });
  expect(fiscal).toMatchObject({ vatRate: 14, taxAmount: 0.01, taxExclusiveAmount: 0.05, payableAmount: 0.06 });
});

it("keeps fiscal documents aligned with stored VAT and never allocates beyond the discount", () => {
  const lines = Array.from({ length: 4 }, (_, id) => ({ id: String(id), quantity: 1, price: 0.01 }));
  const sale = salesTotalsView(lines, 0.02, 0, { mode: "exclusive", rate: 14 });
  const fiscal = calculateInvoiceTaxBreakdown({ lines, discount: 0.02, vat: sale.vat }, {
    vatRate: 20, taxInclusive: true,
  });
  expect(fiscal).toMatchObject({ vatRate: 14, taxInclusive: false, totalDiscountGross: 0.02, payableAmount: sale.invoiceNet });
  expect(fiscal.lines.map((line: { discountGross: number }) => line.discountGross)).toEqual([0.01, 0.01, 0, 0]);
});
