import { describe, expect, it } from "vitest";
import { salesReturnSubtotal, salesReturnUnitPrice, validateReturnLines } from "../../../src/lib/returnValidation";
import type { InvoiceLine, ReturnLine } from "../../../src/types";

const source: InvoiceLine = { id: "line", productId: "product", productName: "Part", unit: "unit", quantity: 2, price: 100, subtotal: 200, costPrice: 50.04985044865404 };
const request = (extra: Partial<ReturnLine> = {}): ReturnLine => ({ ...source, id: "return", sourceLineId: source.id, quantity: 1, subtotal: 100, ...extra });
describe("original-source return validation", () => {
  it("does not overflow intermediate discount multiplication for a finite return price", () => {
    const large = { ...source, quantity: 1, price: 1e200, subtotal: 1e200 };
    expect(salesReturnUnitPrice({ lines: [large], discount: 5e199 }, large)).toBe(5e199);
  });
  it("copies original cost and resolves legacy single-product requests", () => {
    expect(validateReturnLines([source], [request({ sourceLineId: undefined, costPrice: 0 })])[0]).toMatchObject({ sourceLineId: source.id, costPrice: source.costPrice });
  });
  it.each([0, -1, NaN, Infinity, 3])("rejects invalid quantity %s", (quantity) => {
    expect(() => validateReturnLines([source], [request({ quantity })])).toThrow();
  });
  it("caps cumulative and repeated request quantities", () => {
    expect(() => validateReturnLines([source], [request({ quantity: 2, subtotal: 200 })], [request()])).toThrow();
    expect(() => validateReturnLines([source], [request(), request(), request()])).toThrow();
  });
  it("rejects a forged product, price, subtotal, unit mode, or source", () => {
    for (const change of [{ productId: "unknown" }, { price: 110 }, { subtotal: 105 }, { isRetailUnit: true }, { sourceLineId: "unknown" }]) {
      expect(() => validateReturnLines([source], [request(change)])).toThrow();
    }
  });
  it("requires a source ID when the same product occurs on multiple lines", () => {
    const other = { ...source, id: "other", price: 80, subtotal: 160 };
    expect(() => validateReturnLines([source, other], [request({ sourceLineId: undefined })])).toThrow();
    expect(validateReturnLines([source, other], [request()])).toHaveLength(1);
  });
  it("allocates a discount across partial and full returns without rounding cost", () => {
    const invoice = { lines: [source], discount: 20 };
    const price = salesReturnUnitPrice(invoice, source);
    expect(price).toBe(90);
    expect(validateReturnLines([source], [request({ quantity: 2, price, subtotal: 180 })], [], (line) => salesReturnUnitPrice(invoice, line))[0]).toMatchObject({ subtotal: 180, costPrice: source.costPrice });
  });
  it.each([[3], [1, 2], [1, 1, 1]])("conserves the net merchandise amount for successive quantities %j", (...quantities) => {
    const line = { ...source, quantity: 3, price: 99.99, subtotal: 299.97, costPrice: 50 };
    const invoice = { lines: [line], discount: 10 };
    const prior: ReturnLine[] = [];
    for (const quantity of quantities) {
      const subtotal = salesReturnSubtotal(invoice, line, quantity, prior);
      prior.push(request({ quantity, subtotal, price: salesReturnUnitPrice(invoice, line), costPrice: line.costPrice }));
    }
    // Every subtotal in this fixture is represented in 10^-10 EGP or coarser.
    // Integer arithmetic checks the total independently of production helpers.
    expect(prior.reduce((sum, row) => sum + Math.round(row.subtotal * 1e10), 0)).toBe(2_899_700_000_000);
    expect(prior.every(row => row.subtotal > 0)).toBe(true);
    if (quantities.length > 1) expect(prior[0].subtotal * 100).not.toBe(Math.round(prior[0].subtotal * 100));
  });
});
