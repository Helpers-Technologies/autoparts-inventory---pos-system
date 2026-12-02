import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createDecimalMoneyAccumulator, decimalMoneySum, decimalMoneyNumber } from "@partflow/decimal-money";

describe("serializable exact financial totals", () => {
  it("preserves fractional amounts across large offsetting movements and JSON", () => {
    const exact = decimalMoneySum([1e100, 0.004, -1e100]);
    expect(exact).toBe("0.004");
    expect(decimalMoneyNumber(JSON.parse(JSON.stringify(exact)) as string)).toBe(0.004);
    expect(decimalMoneySum(["0.00000000000000000001", "0.00000000000000000002"])).toBe("0.00000000000000000003");
  });
  it("keeps intermediate totals beyond the Number range until cancellation", () => {
    const total = createDecimalMoneyAccumulator();
    total.add(1e308); total.add(1e308); total.add(1e308, -1); total.add(1e308, -1); total.add(0.004);
    expect(total.value()).toBe("0.004");
    expect(() => decimalMoneyNumber(decimalMoneySum([1e308, 1e308]))).toThrow(/overflow/);
  });
  it("matches an independent integer oracle for fractional movements in either order", () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: -10000, max: 10000 }), { maxLength: 100 }), (units) => {
      const expected = units.reduce((sum, value) => sum + value, 0) / 1000;
      const amounts = units.map((value) => value / 1000);
      expect(decimalMoneyNumber(decimalMoneySum([1e100, ...amounts, -1e100]))).toBe(expected);
      expect(decimalMoneyNumber(decimalMoneySum([-1e100, ...amounts.reverse(), 1e100]))).toBe(expected);
    }), { numRuns: 100, seed: 51013 });
  });
  it.each(["Infinity", "NaN", "0x10", "", null])("rejects invalid stored decimal %s", (value) => {
    expect(() => decimalMoneySum([value as string])).toThrow(/invalid_money/);
  });
});
