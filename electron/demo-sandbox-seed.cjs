"use strict";
/**
 * Realistic Egyptian Auto-Parts Demo Sandbox Seed (`سنتر النور لقطع غيار السيارات`).
 *
 * Populates the isolated `autoparts-demo-sandbox.secure.sqlite` database once
 * when empty so a prospective merchant immediately sees living POS items,
 * popular Egyptian car parts (Sunny, Elantra, Corolla, Cerato, Tiggo, BYD F3),
 * cross-reference alternatives, low-stock alerts, overdue credit, dead stock,
 * and profit numbers — without touching their real trial workspace or quota.
 */

const DEMO_SEED_VERSION = "2026-demo-v1";

function daysAgoIso(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function buildDemoSandboxEntries(storePrefix, ownerPasswordHash) {
  const now = new Date().toISOString();
  const branchId = "branch_main";

  const branches = [
    {
      id: branchId,
      code: "MAIN",
      name: "الفرع الرئيسي — التوفيقية",
      address: "شارع التوفيقية، وسط البلد، القاهرة",
      phone: "01118445625",
      isMain: true,
      active: true,
      createdAt: daysAgoIso(120),
    },
  ];

  const users = [
    {
      id: "demo_owner_1",
      name: "أحمد المنصور (حساب تجربة)",
      username: "admin",
      passwordHash: ownerPasswordHash,
      role: "owner",
      active: true,
      branchId,
      createdAt: daysAgoIso(120),
    },
  ];

  const settings = {
    companyName: "Al-Nour Auto Parts (Demo)",
    companyNameAr: "سنتر النور لقطع غيار السيارات (تجريبي)",
    phone: "01118445625",
    address: "شارع التوفيقية، القاهرة",
    currency: "ج.م",
    taxRate: 14,
    vatEnabled: false,
    lowStockThreshold: 10,
    demoSandbox: true,
    demoSeedVersion: DEMO_SEED_VERSION,
  };

  const categories = [
    { id: "cat_filters", name: "فلاتر", createdAt: daysAgoIso(120) },
    { id: "cat_brakes", name: "فرامل وتيل", createdAt: daysAgoIso(120) },
    { id: "cat_suspension", name: "عفشة ومساعدين", createdAt: daysAgoIso(120) },
    { id: "cat_engine", name: "موتور وبوجيهات", createdAt: daysAgoIso(120) },
    { id: "cat_cooling", name: "تبريد ورادياتير", createdAt: daysAgoIso(120) },
    { id: "cat_clutch", name: "دبرياج وفتيس", createdAt: daysAgoIso(120) },
  ];

  const rawProducts = [
    ["p_01", "FIL-001", "OEM-15208-65F0A", "فلتر زيت موتور أصلي — نيسان صني N17", "cat_filters", "Nissan", 65, 95, 80, 48, 10, "A-01", "قطعة", 6, "ALT-OIL-N17"],
    ["p_02", "FIL-002", "OEM-26300-35505", "فلتر زيت موتور — هيونداي إلنترا HD / كيا سيراتو", "cat_filters", "Hyundai/Kia", 70, 105, 88, 55, 10, "A-02", "قطعة", 6, "ALT-OIL-HK1"],
    ["p_03", "FIL-003", "OEM-17801-21050", "فلتر هواء — تويوتا كورولا 2014–2023", "cat_filters", "Toyota", 110, 165, 140, 32, 8, "A-03", "قطعة", 6, "ALT-AIR-COR"],
    ["p_04", "FIL-004", "OEM-S11-1012010", "فلتر زيت — شيري تيجو 3 / تيجو 7 / أريزو 5", "cat_filters", "Chery", 55, 85, 70, 42, 10, "A-04", "قطعة", 3, "ALT-OIL-CH1"],
    ["p_05", "FIL-005", "OEM-BYD-473Q", "فلتر هواء — BYD F3 / L3", "cat_filters", "BYD", 50, 80, 65, 36, 10, "A-05", "قطعة", 3, "ALT-AIR-BYD"],
    ["p_06", "BRK-001", "OEM-D1060-1KA1A", "طقم تيل فرامل أمامي — نيسان صني N17 (كوري)", "cat_brakes", "Hi-Q", 340, 490, 420, 22, 6, "B-01", "طقم", 6, "ALT-BRK-N17"],
    ["p_07", "BRK-002", "OEM-D1060-ALT", "طقم تيل فرامل أمامي بديل — نيسان صني N17 (اقتصادي)", "cat_brakes", "Aftermarket", 220, 330, 280, 18, 6, "B-01", "طقم", 3, "ALT-BRK-N17"],
    ["p_08", "BRK-003", "OEM-58101-3XA00", "طقم تيل فرامل أمامي — هيونداي إلنترا MD / AD", "cat_brakes", "Mando", 410, 590, 510, 4, 8, "B-02", "طقم", 6, "ALT-BRK-MD"],
    ["p_09", "BRK-004", "OEM-04465-02390", "طقم تيل فرامل أمامي — تويوتا كورولا", "cat_brakes", "Advics", 520, 740, 650, 15, 5, "B-03", "طقم", 6, "ALT-BRK-COR"],
    ["p_10", "BRK-005", "OEM-T11-3501080", "طقم تيل فرامل أمامي — شيري تيجو 3 / 5", "cat_brakes", "Chery", 240, 360, 310, 25, 6, "B-04", "طقم", 3, "ALT-BRK-TIG"],
    ["p_11", "SUS-001", "OEM-54651-3X250", "مساعد أمامي يمين — هيونداي إلنترا MD / كيا سيراتو", "cat_suspension", "KYB", 890, 1250, 1080, 9, 4, "C-01", "قطعة", 12, "ALT-SUS-MD"],
    ["p_12", "SUS-002", "OEM-E4302-3HN0A", "مساعد أمامي — نيسان صني N17 (ياباني)", "cat_suspension", "KYB", 840, 1180, 1020, 3, 5, "C-02", "قطعة", 12, "ALT-SUS-N17"],
    ["p_13", "ENG-001", "OEM-NGK-BKR6E", "طقم بوجيهات NGK (4 قطع) — صني / لانسر / BYD", "cat_engine", "NGK", 260, 380, 330, 30, 8, "D-01", "طقم", 6, "ALT-SPK-4"],
    ["p_14", "ENG-002", "OEM-DENSO-K20TT", "طقم بوجيهات Denso TT (بديل NGK)", "cat_engine", "Denso", 245, 360, 315, 24, 8, "D-01", "طقم", 6, "ALT-SPK-4"],
    ["p_15", "CLT-001", "OEM-VALEO-826364", "طقم دبرياج كامل (أسطوانة + ديسك + بلية) — BYD F3 / كورولا", "cat_clutch", "Valeo", 1850, 2450, 2180, 6, 3, "E-01", "طقم", 6, "ALT-CLT-F3"],
    ["p_16", "COL-001", "OEM-RAD-TIG3", "رادياتير مياه ألومنيوم — شيري تيجو 3 (صنف راكد للتجربة)", "cat_cooling", "Chery", 1650, 2250, 1980, 7, 2, "F-02", "قطعة", 6, "ALT-RAD-T3"],
  ];

  const products = rawProducts.map(
    ([id, code, oem, name, categoryId, brand, purchasePrice, salePrice, wholesalePrice, quantity, minQuantity, shelf, unit, warrantyMonths, altGroup]) => ({
      id,
      code,
      barcode: `622000${code.replace(/\D/g, "").padStart(6, "0")}`,
      oemNumber: oem,
      partNumber: oem,
      name,
      categoryId,
      brand,
      purchasePrice,
      salePrice,
      wholesalePrice,
      quantity,
      minQuantity,
      shelfLocation: shelf,
      unit,
      warrantyMonths,
      alternativeGroup: altGroup,
      branchId,
      branchStock: { [branchId]: quantity },
      lastSoldAt: id === "p_16" ? daysAgoIso(115) : daysAgoIso(2),
      createdAt: daysAgoIso(120),
      updatedAt: now,
    }),
  );

  const customers = [
    {
      id: "cust_1",
      name: "ورشة الأمل لصيانة السيارات (أ. محمود)",
      phone: "01012345678",
      address: "مدينة نصر — الحي العاشر",
      balance: 4850,
      creditLimit: 25000,
      priceTier: "wholesale",
      branchId,
      createdAt: daysAgoIso(90),
    },
    {
      id: "cust_2",
      name: "مركز الفتح لخدمة هيونداي وكيا",
      phone: "01223456789",
      address: "الحرفيين — السلام",
      balance: 12400,
      creditLimit: 50000,
      priceTier: "wholesale",
      branchId,
      createdAt: daysAgoIso(85),
    },
    {
      id: "cust_3",
      name: "م. طارق السيد (عميل نقدي VIP)",
      phone: "01145678901",
      address: "المعادي",
      balance: 0,
      creditLimit: 5000,
      priceTier: "retail",
      branchId,
      createdAt: daysAgoIso(45),
    },
  ];

  const suppliers = [
    {
      id: "sup_1",
      name: "شركة المصرية لاستيراد قطع الغيار الكوري والياباني",
      phone: "01099887766",
      address: "وسط البلد — القاهرة",
      balance: 18500,
      branchId,
      createdAt: daysAgoIso(120),
    },
    {
      id: "sup_2",
      name: "توكيل التوفيقية للزيوت والفلاتر",
      phone: "01155443322",
      address: "التوفيقية — القاهرة",
      balance: 6200,
      branchId,
      createdAt: daysAgoIso(110),
    },
  ];

  const salesInvoices = [
    {
      id: "sinv_demo_1",
      invoiceNumber: "INV-2026-0001",
      date: daysAgoIso(1),
      customerId: "cust_1",
      customerName: "ورشة الأمل لصيانة السيارات (أ. محمود)",
      branchId,
      paymentMethod: "credit",
      status: "partial",
      items: [
        { productId: "p_06", productName: "طقم تيل فرامل أمامي — نيسان صني N17 (كوري)", quantity: 4, unitPrice: 420, costPrice: 340, total: 1680 },
        { productId: "p_01", productName: "فلتر زيت موتور أصلي — نيسان صني N17", quantity: 10, unitPrice: 80, costPrice: 65, total: 800 },
      ],
      subtotal: 2480,
      discount: 0,
      tax: 0,
      total: 2480,
      paid: 1000,
      remaining: 1480,
      dueDate: daysAgoIso(5), // intentionally overdue so Dues alerts light up!
      createdBy: "demo_owner_1",
      createdAt: daysAgoIso(1),
    },
    {
      id: "sinv_demo_2",
      invoiceNumber: "INV-2026-0002",
      date: now,
      customerId: "cust_3",
      customerName: "م. طارق السيد (عميل نقدي VIP)",
      branchId,
      paymentMethod: "cash",
      status: "paid",
      items: [
        { productId: "p_08", productName: "طقم تيل فرامل أمامي — هيونداي إلنترا MD / AD", quantity: 1, unitPrice: 590, costPrice: 410, total: 590 },
        { productId: "p_02", productName: "فلتر زيت موتور — هيونداي إلنترا HD / كيا سيراتو", quantity: 2, unitPrice: 105, costPrice: 70, total: 210 },
        { productId: "p_13", productName: "طقم بوجيهات NGK (4 قطع) — صني / لانسر / BYD", quantity: 1, unitPrice: 380, costPrice: 260, total: 380 },
      ],
      subtotal: 1180,
      discount: 30,
      tax: 0,
      total: 1150,
      paid: 1150,
      remaining: 0,
      createdBy: "demo_owner_1",
      createdAt: now,
    },
  ];

  const cashEntries = [
    {
      id: "cash_demo_1",
      date: daysAgoIso(7),
      type: "opening",
      amount: 15000,
      description: "رصيد افتتاحي للخزينة — بيانات تجريبية",
      branchId,
      createdByUserId: "demo_owner_1",
      createdAt: daysAgoIso(7),
    },
    {
      id: "cash_demo_2",
      date: now,
      type: "sale",
      amount: 1150,
      referenceId: "sinv_demo_2",
      description: "تحصيل فاتورة مبيعات INV-2026-0002",
      branchId,
      createdByUserId: "demo_owner_1",
      createdAt: now,
    },
  ];

  return {
    [`${storePrefix}branches`]: JSON.stringify(branches),
    [`${storePrefix}users`]: JSON.stringify(users),
    [`${storePrefix}settings`]: JSON.stringify(settings),
    [`${storePrefix}categories`]: JSON.stringify(categories),
    [`${storePrefix}products`]: JSON.stringify(products),
    [`${storePrefix}customers`]: JSON.stringify(customers),
    [`${storePrefix}suppliers`]: JSON.stringify(suppliers),
    [`${storePrefix}salesInvoices`]: JSON.stringify(salesInvoices),
    [`${storePrefix}purchaseInvoices`]: JSON.stringify([]),
    [`${storePrefix}salesReturns`]: JSON.stringify([]),
    [`${storePrefix}purchaseReturns`]: JSON.stringify([]),
    [`${storePrefix}quotations`]: JSON.stringify([]),
    [`${storePrefix}cashEntries`]: JSON.stringify(cashEntries),
  };
}

module.exports = {
  DEMO_SEED_VERSION,
  buildDemoSandboxEntries,
};
