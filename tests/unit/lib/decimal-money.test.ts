import { describe, expect, it } from "vitest";
import { moneyAdd, moneySubtract, moneyMultiply, moneySum, splitSalesTender, moneyProportion } from "@partflow/decimal-money";

describe("decimal financial arithmetic without currency rounding", () => {
  it("preserves sub-cent values and decimal cancellation", () => {
    expect(moneyAdd(0.1, 0.2)).toBe(0.3);
    expect(moneySubtract(0.3, 0.1)).toBe(0.2);
    expect(moneyMultiply(0.333, 0.1)).toBe(0.0333);
    expect(moneySum([0.004, 0.004, 0.004])).toBe(0.012);
    expect(moneyAdd(1e-8, 2e-8)).toBe(3e-8);
  });
  it("rejects derived overflow and nonfinite values", () => {
    expect(() => moneyAdd(1e308, 1e308)).toThrow(/overflow/);
    expect(() => moneyMultiply(1e308, 10)).toThrow(/overflow/);
    expect(() => moneyAdd(NaN, 1)).toThrow(/invalid_money/);
  });
  it("rejects an exact nonzero product that cannot survive Number conversion", () => {
    expect(() => moneyMultiply(1e-300, 1e-30)).toThrow(/underflow/);
    expect(moneySum([Number.MIN_VALUE, -Number.MIN_VALUE])).toBe(0);
  });
  it.each(["25", null])("does not coerce invalid subtraction input %s into money", (value) => {
    expect(() => moneySubtract(100, value as unknown as number)).toThrow(/invalid_money/);
  });
  it("enforces decimal representability rather than a business maximum", () => {
    expect(moneyAdd(Number.MAX_SAFE_INTEGER, 1)).toBe(9007199254740992);
    expect(() => moneyAdd(Number.MAX_SAFE_INTEGER, 2)).toThrow(/precision_loss/);
    expect(() => moneySubtract(1e16, 0.01)).toThrow(/precision_loss/);
    expect(moneyAdd(0.0001, 0.0002)).toBe(0.0003);
  });
  it("simplifies proportional discounts before converting a derived unit price", () => {
    expect(moneyProportion(37.92, 113.46, 113.76)).toBe(37.82);
    expect(moneyProportion(100, 1, 3)).toBeCloseTo(100 / 3, 12);
    expect(moneyProportion(1, 1, 3)).toBe(1 / 3);
    expect(() => moneyProportion(Number.MIN_VALUE, 1, 3)).toThrow(/underflow/);
  });
  it("conserves unsplit and split excess tender", () => {
    expect(splitSalesTender(100, 150)).toEqual({ paid: 100, overpayment: 50, collected: 150, remaining: 0 });
    expect(splitSalesTender(100, 100, 50)).toEqual(splitSalesTender(100, 150));
    expect(splitSalesTender(100, 0, 0, true)).toEqual({ paid: 0, overpayment: 0, collected: 0, remaining: 100 });
  });
});
