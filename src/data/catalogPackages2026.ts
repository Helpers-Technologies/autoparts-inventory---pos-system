import type { FeatureKey } from "../lib/features";

/**
 * Official PartFlow 11.0 Catalog (2026 — DarTech Egypt) 4-tier package definitions.
 *
 * Kept separate from legacy `PACKAGE_FEATURES` in `src/lib/features.ts` so all
 * existing production `APLIC.` serials and entitlement tests remain 100% intact.
 * In Trial Mode, switching the simulated tier feeds `CATALOG_2026_FEATURES[tier]`
 * into the active trial `LicensePayload.features`, so every page, sidebar item,
 * and IPC gate behaves identically to the real package.
 */
export type CatalogTier = "starter" | "pro" | "business" | "enterprise";

export interface CatalogPlanDef {
  id: CatalogTier;
  nameEn: string;
  nameAr: string;
  taglineAr: string;
  badgeAr?: string;
  mostPopular?: boolean;
  annualEgp: number;
  lifetimeEgp: number | null; // null = Custom by branch (Enterprise)
  optionalMaintEgp: number | null;
  branchesLabelAr: string;
  lanLabelAr: string;
  highlightsAr: readonly string[];
  addOnsAvailableAr: readonly string[];
}

export const DARTECH_CONTACT = {
  brandName: "PartFlow 11.0",
  companyName: "DarTech",
  companyNameAr: "دار تيك",
  websiteUrl: "https://dartecheg.com",
  tryDomainUrl: "https://try-partflow.dartecheg.com",
  whatsappNumber: "01118445625",
  whatsappInternational: "201118445625",
  email: "sale@dartecheg.com",
  instagram: "@dartechegy",
} as const;

export const CATALOG_2026_FEATURES: Record<CatalogTier, readonly FeatureKey[]> = {
  starter: [
    "pos",
    "barcodeSystem",
    "salesInvoices",
    "purchaseInvoices",
    "returns",
    "quotations",
    "creditSales",
    "products",
    "inventory",
    "stocktakes",
    "alerts",
    "customers",
    "suppliers",
    "cashbox",
    "dues",
    "reports",
    "darkMode",
  ],
  pro: [
    "pos",
    "barcodeSystem",
    "salesInvoices",
    "purchaseInvoices",
    "returns",
    "quotations",
    "creditSales",
    "products",
    "inventory",
    "stocktakes",
    "alerts",
    "customers",
    "suppliers",
    "cashbox",
    "dues",
    "reports",
    "darkMode",
    // Pro additions (Catalog 2026 p.11-12)
    "vehicleCatalog",
    "partAlternatives",
    "warrantyCenter",
    "multiSalePrices",
    "pricingRules",
    "bulkProductTools",
    "posMultiHold",
    "expiryTracking",
    "employeePayroll",
    "employeesReport",
    "supplierCommissions",
    "excelExport",
    "dataImport",
  ],
  business: [
    "pos",
    "barcodeSystem",
    "salesInvoices",
    "purchaseInvoices",
    "returns",
    "quotations",
    "creditSales",
    "products",
    "inventory",
    "stocktakes",
    "alerts",
    "customers",
    "suppliers",
    "drivers",
    "cashbox",
    "dues",
    "reports",
    "darkMode",
    "vehicleCatalog",
    "partAlternatives",
    "warrantyCenter",
    "multiSalePrices",
    "pricingRules",
    "bulkProductTools",
    "posMultiHold",
    "expiryTracking",
    "employeePayroll",
    "employeesReport",
    "supplierCommissions",
    "excelExport",
    "dataImport",
    // Business additions (Catalog 2026 p.11-12)
    "purchasingAssistant",
    "advancedAnalytics",
    "marketingHub",
    "shippingManagement",
    "bostaIntegration",
    "whatsappIntegration",
    "activityLog",
    "advancedSecurity",
    "twoFactorAuth",
    "advancedAlerts",
  ],
  enterprise: [
    "pos",
    "barcodeSystem",
    "salesInvoices",
    "purchaseInvoices",
    "returns",
    "quotations",
    "creditSales",
    "products",
    "inventory",
    "stocktakes",
    "alerts",
    "customers",
    "suppliers",
    "drivers",
    "cashbox",
    "dues",
    "reports",
    "darkMode",
    "vehicleCatalog",
    "partAlternatives",
    "warrantyCenter",
    "multiSalePrices",
    "pricingRules",
    "bulkProductTools",
    "posMultiHold",
    "expiryTracking",
    "employeePayroll",
    "employeesReport",
    "supplierCommissions",
    "excelExport",
    "dataImport",
    "purchasingAssistant",
    "advancedAnalytics",
    "marketingHub",
    "shippingManagement",
    "bostaIntegration",
    "whatsappIntegration",
    "activityLog",
    "advancedSecurity",
    "twoFactorAuth",
    "advancedAlerts",
    // Enterprise additions (Catalog 2026 p.11-12)
    "mobileCompanion",
    "cloudBackup",
  ],
};

export const CATALOG_2026_PLANS: readonly CatalogPlanDef[] = [
  {
    id: "starter",
    nameEn: "Starter",
    nameAr: "الأساسية (Starter)",
    taglineAr: "للمحلات الصغيرة بكاشير واحد اللي عايزة تسيب الدفاتر الورق وتنظم شغلها فورًا",
    annualEgp: 4900,
    lifetimeEgp: 11900,
    optionalMaintEgp: 2200,
    branchesLabelAr: "فرع واحد",
    lanLabelAr: "جهاز واحد",
    highlightsAr: [
      "نقطة بيع سريعة (POS) + باركود + ورديات + قوالب طباعة 80mm و A4",
      "فواتير المبيعات والمشتريات والمرتجعات وعروض الأسعار والبيع الآجل",
      "مخزون متعدد الوحدات (قطعة / علبة / كرتونة) + رفوف + جرد دقيق بدون رصيد سالب",
      "العملاء والموردون والخزينة والمستحقات والتقارير الأساسية + الوضع المظلم",
    ],
    addOnsAvailableAr: [],
  },
  {
    id: "pro",
    nameEn: "Pro",
    nameAr: "الاحترافية (Pro)",
    taglineAr: "للمحلات المتخصصة: كتالوج السيارات والبدائل والأقساط والشيكات وشبكة الكاشير",
    badgeAr: "الأكثر طلبًا ⭐",
    mostPopular: true,
    annualEgp: 8900,
    lifetimeEgp: 21900,
    optionalMaintEgp: 3900,
    branchesLabelAr: "فرع واحد (قابل للتوسع)",
    lanLabelAr: "حتى 3 أجهزة كاشير (LAN)",
    highlightsAr: [
      "كل مميزات الأساسية + كتالوج 352 ماركة و 3,058 موديل سيارة + بدائل القطع",
      "جدول الأقساط + حافظة الشيكات وتنبيهات الاستحقاق + مركز الضمان وجراج العملاء",
      "شرائح أسعار متعددة (قطاعي/جملة/ورش) + تعديل أسعار جماعي + استيراد Excel حتى 50,000 صف",
      "مرتبات الموظفين وعمولات الموردين + شبكة كاشير داخلية مشفّرة حتى 3 أجهزة",
    ],
    addOnsAvailableAr: ["الفاتورة الإلكترونية (ETA/ZATCA)", "فرع إضافي", "تطبيق الموبايل", "النسخة السحابية"],
  },
  {
    id: "business",
    nameEn: "Business",
    nameAr: "الأعمال (Business)",
    taglineAr: "لتجار الجملة والمتاجر الأونلاين: الشحن وبوسطه والتحليلات والواتساب والفاتورة الإلكترونية",
    badgeAr: "أعلى عائد للنمو",
    annualEgp: 14900,
    lifetimeEgp: 38000,
    optionalMaintEgp: 5900,
    branchesLabelAr: "حتى فرعين",
    lanLabelAr: "شبكة LAN غير محدودة",
    highlightsAr: [
      "كل مميزات الاحترافية + مساعد المشتريات الذكي وتنبيهات البضاعة الراكدة (+90 يوم)",
      "تحليلات الربحية + مركز التسويق (تصنيف VIP) + رسائل واتساب بضغطة زر",
      "إدارة الشحن والربط المباشر مع بوسطه (Bosta) + سجل النشاط الكامل والمصادقة الثنائية 2FA",
      "الفاتورة الإلكترونية المعتمدة (ETA مصر و ZATCA السعودية) + حتى فرعين",
    ],
    addOnsAvailableAr: ["فرع إضافي", "تطبيق الموبايل", "النسخة السحابية"],
  },
  {
    id: "enterprise",
    nameEn: "Enterprise",
    nameAr: "المؤسسات (Enterprise)",
    taglineAr: "لسلاسل الفروع الكبيرة: تطبيق الموبايل والنسخة السحابية و 3+ فروع",
    badgeAr: "للشركات والفروع",
    annualEgp: 24900,
    lifetimeEgp: null,
    optionalMaintEgp: null,
    branchesLabelAr: "3+ فروع",
    lanLabelAr: "LAN مفتوح غير محدود",
    highlightsAr: [
      "كل مميزات الأعمال + تطبيق الموبايل (جرد بالباركود + لوحة المالك الحية)",
      "النسخة السحابية الكاملة المشفّرة مع إمكانية الاستعادة على أي جهاز جديد",
      "تحويلات مخزون غير محدودة ورؤية لحظية لكل الفروع",
      "أولوية نقل البيانات من الأنظمة القديمة (مثل سهل) وتدريب وتهيئة مخصصة",
    ],
    addOnsAvailableAr: ["تخصيص حسب عدد الفروع"],
  },
];

export interface ComparisonRow {
  labelAr: string;
  starter: string | boolean;
  pro: string | boolean;
  business: string | boolean;
  enterprise: string | boolean;
}

export const CATALOG_2026_COMPARISON: readonly ComparisonRow[] = [
  { labelAr: "نقطة بيع سريعة (POS) + باركود + قوالب طباعة + ضريبة اختيارية", starter: true, pro: true, business: true, enterprise: true },
  { labelAr: "المبيعات والمشتريات والمرتجعات وعروض الأسعار والبيع الآجل", starter: true, pro: true, business: true, enterprise: true },
  { labelAr: "تعدد الوحدات (قطعة/علبة/كرتونة) + الرفوف + الجرد", starter: true, pro: true, business: true, enterprise: true },
  { labelAr: "العملاء والموردون والخزينة والمستحقات والتقارير الأساسية", starter: true, pro: true, business: true, enterprise: true },
  { labelAr: "عمل أوفلاين + قاعدة بيانات مشفّرة + نسخ محلي + الوضع المظلم", starter: true, pro: true, business: true, enterprise: true },
  { labelAr: "كتالوج السيارات (352 ماركة / 3,058 موديل) + بدائل القطع", starter: false, pro: true, business: true, enterprise: true },
  { labelAr: "جدول الأقساط + حافظة الشيكات وتنبيهات الاستحقاق", starter: false, pro: true, business: true, enterprise: true },
  { labelAr: "مركز الضمان + جراج سيارات العملاء (VIN واللوحات)", starter: false, pro: true, business: true, enterprise: true },
  { labelAr: "شبكة كاشير محلية مشفّرة (LAN)", starter: "جهاز 1", pro: "حتى 3", business: "غير محدود", enterprise: "غير محدود" },
  { labelAr: "شرائح أسعار متعددة + تعديل جماعي + تعليق عدة فواتير", starter: false, pro: true, business: true, enterprise: true },
  { labelAr: "تواريخ الصلاحية + مرتبات الموظفين + عمولات الموردين + Excel", starter: false, pro: true, business: true, enterprise: true },
  { labelAr: "مساعد المشتريات الذكي + تحليلات الربح والمخزون الراكد (+90 يوم)", starter: false, pro: false, business: true, enterprise: true },
  { labelAr: "مركز التسويق (تصنيف VIP) + أكواد الخصم", starter: false, pro: false, business: true, enterprise: true },
  { labelAr: "إدارة الشحن + الربط المباشر مع بوسطه (Bosta) + السائقين", starter: false, pro: false, business: true, enterprise: true },
  { labelAr: "إرسال الفواتير وكشوف الحساب والعروض بضغطة زر على واتساب", starter: false, pro: false, business: true, enterprise: true },
  { labelAr: "سجل النشاط الكامل (Audit Log) + الأمان المتقدم + 2FA", starter: false, pro: false, business: true, enterprise: true },
  { labelAr: "الفاتورة الإلكترونية المعتمدة (ETA مصر و ZATCA السعودية)", starter: false, pro: "إضافة", business: true, enterprise: true },
  { labelAr: "إدارة الفروع والتحويلات المخزنية", starter: "فرع 1", pro: "إضافة", business: "فرعين", enterprise: "3+ فروع" },
  { labelAr: "تطبيق الموبايل (جرد بالباركود + لوحة المالك الحية)", starter: false, pro: "إضافة", business: "إضافة", enterprise: true },
  { labelAr: "النسخة السحابية المشفّرة والاستعادة على أي جهاز", starter: false, pro: "إضافة", business: "إضافة", enterprise: true },
];

export function getCatalogPlan(tier: CatalogTier): CatalogPlanDef {
  return CATALOG_2026_PLANS.find((p) => p.id === tier) ?? CATALOG_2026_PLANS[1];
}

/** Daily cost of the annual plan — makes the price feel tiny to a cautious merchant. */
export function getDailyCostEgp(annualEgp: number): number {
  return Math.round((annualEgp / 365) * 10) / 10;
}

/** 3-year & 5-year savings of choosing One-Time Lifetime over Annual subscription. */
export function getLifetimeSavings(plan: CatalogPlanDef): {
  threeYearSavingsEgp: number;
  fiveYearSavingsEgp: number;
  paybackMonths: number;
} | null {
  if (!plan.lifetimeEgp) return null;
  const threeYearSavingsEgp = plan.annualEgp * 3 - plan.lifetimeEgp;
  const fiveYearSavingsEgp = plan.annualEgp * 5 - plan.lifetimeEgp;
  const paybackMonths = Math.ceil((plan.lifetimeEgp / plan.annualEgp) * 12);
  return { threeYearSavingsEgp, fiveYearSavingsEgp, paybackMonths };
}

/** Estimates monthly leakage without an inventory system (ROI calculator). */
export function estimateMonthlyLeakageEgp(dailyInvoices: number, stockValueThousandsEgp: number): {
  monthlyLossEgp: number;
  yearlyLossEgp: number;
  paybackMonthsStarter: number;
  paybackMonthsPro: number;
} {
  // Conservative Egyptian auto-parts shop math:
  // ~1.5% missed/mispriced items on daily volume + ~0.8%/mo dead-stock/shrinkage on inventory value.
  const avgInvoiceEgp = 380;
  const monthlyRevenue = Math.max(1, dailyInvoices) * 26 * avgInvoiceEgp;
  const billingAndCreditLeak = monthlyRevenue * 0.012;
  const deadStockAndShrinkage = Math.max(50, stockValueThousandsEgp) * 1000 * 0.006;
  const monthlyLossEgp = Math.round((billingAndCreditLeak + deadStockAndShrinkage) / 100) * 100;
  const yearlyLossEgp = monthlyLossEgp * 12;
  return {
    monthlyLossEgp,
    yearlyLossEgp,
    paybackMonthsStarter: Math.max(1, Math.ceil(11900 / Math.max(500, monthlyLossEgp))),
    paybackMonthsPro: Math.max(1, Math.ceil(21900 / Math.max(500, monthlyLossEgp))),
  };
}

export interface QuizAnswers {
  branches: "1" | "2" | "3+";
  needsCatalogAndInstallments: boolean;
  needsShippingOrTaxOrWhatsapp: boolean;
  needsMobileAndCloud: boolean;
}

export function recommendCatalogTier(answers: QuizAnswers): {
  tier: CatalogTier;
  reasonAr: string;
} {
  if (answers.branches === "3+" || answers.needsMobileAndCloud) {
    return {
      tier: "enterprise",
      reasonAr: "لأنك محتاج إدارة 3+ فروع أو تطبيق الموبايل والنسخة السحابية الكاملة في باقة واحدة شاملة.",
    };
  }
  if (answers.branches === "2" || answers.needsShippingOrTaxOrWhatsapp) {
    return {
      tier: "business",
      reasonAr: "لأن شغلك محتاج فرعين أو شحن وبوسطه أو واتساب وفاتورة إلكترونية وتحليلات المخزون الراكد.",
    };
  }
  if (answers.needsCatalogAndInstallments) {
    return {
      tier: "pro",
      reasonAr: "الأكثر طلبًا لمحلات قطع الغيار: بتديك كتالوج 352 ماركة والبدائل والأقساط والشيكات والضمان وحتى 3 أجهزة كاشير.",
    };
  }
  return {
    tier: "starter",
    reasonAr: "بداية سريعة واقتصادية جدًا (13.4 ج.م/يوم فقط) لتنظيم الكاشير والباركود والمخزون والآجل بدون أي تعقيد.",
  };
}

export function buildPlanWhatsappUrl(opts: {
  tier?: CatalogTier;
  billing?: "annual" | "lifetime";
  machineCode?: string;
  extraNote?: string;
}): string {
  const plan = opts.tier ? getCatalogPlan(opts.tier) : null;
  const billingLabel = opts.billing === "lifetime" ? "ترخيص مدى الحياة" : opts.billing === "annual" ? "اشتراك سنوي" : "";
  const lines = [
    "السلام عليكم — مهتم بالاشتراك في نظام PartFlow 11.0 (DarTech)",
    plan ? `الباقة المختارة: ${plan.nameAr}${billingLabel ? ` (${billingLabel})` : ""}` : null,
    opts.machineCode ? `كود الجهاز: ${opts.machineCode}` : null,
    opts.extraNote || null,
  ].filter(Boolean);
  return `https://wa.me/${DARTECH_CONTACT.whatsappInternational}?text=${encodeURIComponent(lines.join("\n"))}`;
}
