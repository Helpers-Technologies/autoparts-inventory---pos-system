import { describe, it, expect } from "vitest";
import {
  CATALOG_2026_PLANS,
  CATALOG_2026_FEATURES,
  CATALOG_2026_COMPARISON,
  getCatalogPlan,
  getDailyCostEgp,
  getLifetimeSavings,
  estimateMonthlyLeakageEgp,
  recommendCatalogTier,
  buildPlanWhatsappUrl,
} from "../../../src/data/catalogPackages2026";
import { TRIAL_TIER_FEATURES } from "../../../electron/trial-core.cjs";

describe("Catalog 2026 Official Packages & Psychology Helpers", () => {
  it("matches the official 2026 DarTech Catalog prices verbatim", () => {
    expect(CATALOG_2026_PLANS).toHaveLength(4);
    expect(getCatalogPlan("starter")).toMatchObject({ annualEgp: 4900, lifetimeEgp: 11900, optionalMaintEgp: 2200 });
    expect(getCatalogPlan("pro")).toMatchObject({ annualEgp: 8900, lifetimeEgp: 21900, optionalMaintEgp: 3900, mostPopular: true });
    expect(getCatalogPlan("business")).toMatchObject({ annualEgp: 14900, lifetimeEgp: 38000, optionalMaintEgp: 5900 });
    expect(getCatalogPlan("enterprise")).toMatchObject({ annualEgp: 24900, lifetimeEgp: null });
  });

  it("keeps Electron main TRIAL_TIER_FEATURES strictly in sync with renderer CATALOG_2026_FEATURES", () => {
    for (const tier of ["starter", "pro", "business", "enterprise"] as const) {
      expect([...TRIAL_TIER_FEATURES[tier]]).toEqual([...CATALOG_2026_FEATURES[tier]]);
    }
    expect(CATALOG_2026_COMPARISON.length).toBe(20);
  });

  it("computes daily cost and 3-year/5-year lifetime savings accurately", () => {
    expect(getDailyCostEgp(4900)).toBe(13.4);
    const proSavings = getLifetimeSavings(getCatalogPlan("pro"));
    expect(proSavings).not.toBeNull();
    expect(proSavings!.threeYearSavingsEgp).toBe(8900 * 3 - 21900); // 4,800 EGP
    expect(proSavings!.fiveYearSavingsEgp).toBe(8900 * 5 - 21900); // 22,600 EGP
    expect(getLifetimeSavings(getCatalogPlan("enterprise"))).toBeNull();
  });

  it("recommends the right tier from the 4-question shop quiz and builds WhatsApp URLs", () => {
    expect(recommendCatalogTier({ branches: "1", needsCatalogAndInstallments: false, needsShippingOrTaxOrWhatsapp: false, needsMobileAndCloud: false }).tier).toBe("starter");
    expect(recommendCatalogTier({ branches: "1", needsCatalogAndInstallments: true, needsShippingOrTaxOrWhatsapp: false, needsMobileAndCloud: false }).tier).toBe("pro");
    expect(recommendCatalogTier({ branches: "2", needsCatalogAndInstallments: true, needsShippingOrTaxOrWhatsapp: false, needsMobileAndCloud: false }).tier).toBe("business");
    expect(recommendCatalogTier({ branches: "3+", needsCatalogAndInstallments: true, needsShippingOrTaxOrWhatsapp: true, needsMobileAndCloud: false }).tier).toBe("enterprise");

    const roi = estimateMonthlyLeakageEgp(25, 500);
    expect(roi.monthlyLossEgp).toBeGreaterThan(2000);
    expect(roi.yearlyLossEgp).toBe(roi.monthlyLossEgp * 12);

    const wa = buildPlanWhatsappUrl({ tier: "pro", billing: "lifetime", machineCode: "APW-1234" });
    expect(wa).toContain("https://wa.me/201118445625");
    expect(decodeURIComponent(wa)).toContain("APW-1234");
  });
});
