"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { createRequire } = require("node:module");

const manifest = process.env.PARTFLOW_AUDIT_ASAR
  ? path.join(process.env.PARTFLOW_AUDIT_ASAR, "package.json")
  : path.join(process.env.PARTFLOW_AUDIT_SOURCE_ROOT || path.resolve(__dirname, "../../.."), "package.json");
const appRequire = createRequire(manifest);
const Database = appRequire("better-sqlite3-multiple-ciphers");
const { machineIdSync } = appRequire("node-machine-id");
const { hash } = appRequire("argon2");

const [mode, scratch, scenario] = process.argv.slice(2);
const root = fs.realpathSync(scratch);
if (!path.basename(root).startsWith("partflow-financial-e2e-")) throw new Error("Expected a synthetic audit directory");
const file = path.join(root, "audit.sqlite");
if (mode === "seed" && fs.existsSync(file)) throw new Error("Synthetic database already exists");
const prefix = "autoparts_inventory_v1::";
const key = crypto.createHash("sha256").update(`autoparts-inventory-system-v1-local-license:db:${machineIdSync(true)}`).digest("hex");
const names = [
  "products", "customers", "suppliers", "salesInvoices", "purchaseInvoices", "salesReturns", "purchaseReturns",
  "cashEntries", "stockMovements", "branchStocks", "branches", "stockTransfers", "stocktakes", "shifts", "auditLogs", "deliveryOrders",
  "openingBalances", "openingSettlements", "importReceipts",
];
const chunked = new Set(["products", "customers", "salesInvoices", "purchaseInvoices", "salesReturns",
  "purchaseReturns", "cashEntries", "stockMovements", "branchStocks", "auditLogs", "shifts", "quotations"]);

async function seed(db) {
  db.exec("CREATE TABLE kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)");
  if (scenario === "migration-first-run") return;
  const createdAt = new Date().toISOString();
  const products = [
    { id: "A100", code: "A100", name: "AUD A100", category: "AUD", unit: "unit", purchasePrice: 50, avgCost: 50,
      wholesalePrice: 99.99, retailPrice: 99.99, quantity: 10, minStock: 0, createdAt },
    { id: "B200", code: "B200", name: "AUD B200", category: "AUD", unit: "unit", purchasePrice: 10, avgCost: 10,
      wholesalePrice: 25, retailPrice: 25, quantity: 5, minStock: 0, createdAt },
  ];
  if (scenario === "multi-unit") {
    Object.assign(products[0], { unit: "كرتونة", retailUnit: "قطعة", piecesPerUnit: 12,
      additionalUnits: [{ id: "pack", name: "عبوة", baseQuantity: 4 }] });
  }
  if (scenario === "pos-checkout-credit") {
    for (let index = 1; index <= 14; index++) {
      const code = `CREDIT-${String(index).padStart(2, "0")}`;
      products.push({ ...products[0], id: code, code, name: `AUD ${code}`, wholesalePrice: 10000, retailPrice: 10000 });
    }
  }
  const restrictedInventory = ["restricted-inventory", "restricted-catalogue"].includes(scenario);
  const restricted = restrictedInventory || ["restricted", "restricted-cash"].includes(scenario);
  const branchStocks = openingBranchStocks(products, scenario === "stock" || restricted);
  const owner = { id: "audit-owner", name: "Audit owner", username: "auditowner", role: "owner", permissions: {},
    createdAt, passwordHash: await hash("Audit2026-only!") };
  const stocktakes = scenario === "stock" ? [{
    id: "audit-stocktake", branchId: "main", date: createdAt.slice(0, 10), status: "draft", createdAt,
    items: products.map((product, index) => ({
      productId: product.id, productName: product.name, systemQty: [8, 5][index], countedQty: [10, 4][index],
    })),
  }] : [];
  const rows = {
    settings: { companyName: "AUD Synthetic", currency: "EGP", openingBalance: 1000, autoBackupEnabled: false,
      backupOnClose: false, backupPath: path.join(root, "backups"), invoicesSavePath: path.join(root, "profile"),
      maxReturnDays: 999, features: { branches: true, stocktakes: true, creditSales: true } },
    users: [owner], products, branchStocks, stocktakes, autoPartsStarterCatalogVersion: 3, whatsNew_lastSeenVersion: appRequire(manifest).version,
    customers: [{ id: "walkin", code: "WALKIN", name: "AUD Walkin", createdAt }, { id: "customer", code: "C1", name: "AUD Customer", createdAt }],
    suppliers: [{ id: "supplier", code: "S1", name: "AUD Supplier", createdAt }],
    branches: [{ id: "main", name: "AUD Main", code: "MAIN", isMain: true, active: true, createdAt },
      { id: "other", name: "AUD Other", code: "OTHER", active: true, createdAt }],
  };
  if (scenario === "print-templates") {
    products[0].name = "صمام عربي للاختبار مع اسم صنف طويل للتحقق من عرض الإيصال على الورق الضيق";
    rows.settings.printTemplates = {
      invoice: { version: 1, paper: "dotMatrix", fields: ["partNumber", "notes"], columns: ["product", "quantity", "total", "price"] },
      receipt: { version: 1, paper: "57mm", fields: ["notes"], columns: ["quantity", "product", "price", "total"] },
    };
  }
  if (scenario === "sahl-pos-walk-in") rows.customers = [];
  if (scenario === "sahl-optional-invoice-vat") rows.settings.features.reports = true;
  if (scenario === "sahl-manual-cash-audit") rows.settings.features.activityLog = true;
  if (scenario === "sahl-shipping-reports") {
    rows.settings.features.reports = true;
    for (const product of products) {
      Object.assign(product, { partNumber: product.code, condition: "new", oemNumbers: [] });
    }
    const date = createdAt.slice(0, 10);
    const line = { id: "shipping-item", productId: "A100", productName: "AUD A100", unit: "unit",
      quantity: 2, price: 100, subtotal: 200, costPrice: 50, priceType: "retail" };
    rows.salesInvoices = [{ id: "shipping-sale", invoiceNumber: "AUD-DELIVERY", date, createdAt,
      branchId: "main", branchName: "AUD Main", customerId: "customer", customerName: "AUD Customer",
      lines: [line], total: 225, amountReceived: 125, remaining: 0, status: "paid",
      paymentType: "cash", paymentMethod: "cash", priceType: "retail", deliveryMethod: "shipping_company", shippingFee: 25 }];
    rows.salesReturns = [{ id: "shipping-return", returnNumber: "AUD-RETURN", date, createdAt,
      originalInvoiceId: "shipping-sale", originalInvoiceNumber: "AUD-DELIVERY", customerId: "customer", customerName: "AUD Customer",
      branchId: "main", total: 100, refundCash: true, refundAmount: 100, refundPayments: [{ paymentMethod: "cash", amount: 100 }],
      lines: [{ ...line, id: "shipping-return-item", sourceLineId: line.id, quantity: 1, subtotal: 100 }] }];
    rows.cashEntries = [
      { id: "shipping-receipt", type: "sales-receipt", amount: 225, description: "AUD sale", branchId: "main",
        referenceId: "shipping-sale", paymentMethod: "cash", date, createdAt },
      { id: "shipping-refund", type: "adjustment", amount: -100, description: "AUD return", branchId: "main",
        referenceId: "shipping-return", paymentMethod: "cash", date, createdAt },
    ];
    products[0].quantity = branchStocks[0].quantity = 9;
  }
  if (["sahl-purchase-return-cost", "sahl-linked-invoice-edit"].includes(scenario)) {
    Object.assign(products[0], { quantity: 6, purchasePrice: 80, avgCost: 60, retailPrice: 100, wholesalePrice: 100 });
    branchStocks[0].quantity = 6;
    const date = createdAt.slice(0, 10);
    rows.purchaseInvoices = [80, 40].map(price => ({
      id: `cost-order-${price}`, invoiceNumber: `AUD-PO-${price}`, date, createdAt, branchId: "main",
      supplierId: "supplier", supplierName: "AUD Supplier", total: 10 * price,
      amountPaid: 0, remaining: 10 * price, status: "unpaid",
      lines: [{ id: `cost-purchase-${price}`, productId: "A100", productName: "AUD A100", unit: "unit",
        quantity: 10, price, subtotal: 10 * price }],
    }));
  }
  if (scenario === "sahl-linked-invoice-edit") {
    for (const product of products) {
      Object.assign(product, { partNumber: product.code, condition: "new", oemNumbers: [] });
    }
    const date = createdAt.slice(0, 10);
    const line = { id: "linked-sale-line", productId: "A100", productName: "AUD A100", unit: "unit",
      quantity: 3, price: 100, subtotal: 300, costPrice: 60, priceType: "retail" };
    rows.salesInvoices = [{ id: "linked-sale", invoiceNumber: "AUD-LINKED", date, createdAt, branchId: "main",
      customerId: "customer", customerName: "AUD Customer", total: 300, amountReceived: 0, remaining: 200,
      status: "unpaid", paymentType: "account", paymentMethod: "cash", priceType: "retail", lines: [line] }];
    rows.salesReturns = [{ id: "linked-return", returnNumber: "AUD-SR", date, createdAt,
      originalInvoiceId: "linked-sale", originalInvoiceNumber: "AUD-LINKED", customerId: "customer", customerName: "AUD Customer",
      total: 100, refundCash: false, refundAmount: 0,
      lines: [{ ...line, id: "linked-return-line", sourceLineId: line.id, quantity: 1, subtotal: 100 }] }];
    rows.stockMovements = [
      { id: "receiving", productId: "A100", productName: "AUD A100", branchId: "main", date,
        type: "purchase", quantity: 10, referenceType: "purchase", referenceId: "cost-order-80" },
      { id: "consuming", productId: "A100", productName: "AUD A100", branchId: "main", date,
        type: "sale", quantity: -3, referenceType: "sale", referenceId: "linked-sale" },
    ];
  }
  if (scenario === "sahl-return-debt-first") {
    rows.settings.openingBalance = 0;
    products[0].wholesalePrice = 100;
    products[0].retailPrice = 100;
  }
  if (scenario === "pos-line-prices") {
    rows.settings.features.multiSalePrices = true;
    products[0].retailPrice = 110;
    products[1].retailPrice = 35;
  }
  if (scenario === "pos-checkout-credit") rows.settings.paymentTermDays = 7;
  if (scenario === "pos-delivery-customer") {
    rows.settings.features.shippingManagement = true;
    rows.customers[1].addresses = [{ id: "audit-shipping-address", label: "عنوان المخزن", governorate: "القاهرة",
      city: "مدينة نصر", addressLine: "شارع الاختبار 101", isDefault: true, createdAt, updatedAt: createdAt }];
    rows.customers.push({ id: "no-address", code: "C2", name: "AUD No Address", phone: "01000000002", createdAt });
    rows.customers.push({ id: "other-address", code: "C3", name: "AUD Other Address", createdAt,
      addresses: [{ id: "audit-other-address", label: "عنوان الفرع الثاني", governorate: "القاهرة",
        city: "المعادي", addressLine: "شارع الاختبار 202", isDefault: true, createdAt, updatedAt: createdAt }] });
    rows.drivers = [{ id: "audit-driver", name: "AUD Delivery Driver", createdAt }];
    rows.shippingProviders = [{ id: "audit-manual", name: "AUD Local Carrier", kind: "manual", active: true,
      supportsCashOnDelivery: true, createdAt, updatedAt: createdAt }];
    rows.shippingRates = [{ id: "audit-manual-rate", providerId: "audit-manual", governorate: "القاهرة",
      fee: 45, active: true, createdAt, updatedAt: createdAt }];
  }
  if (["daily-import", "external-migration"].includes(scenario)) rows.settings.features.dataImport = true;
  if (scenario === "daily-import") rows.settings.features.excelExport = true;
  if (scenario === "external-migration") {
    rows.settings.openingBalance = 0;
    rows.settings.features.dataImport = rows.settings.features.dues = true;
    rows.products = [];
    rows.branchStocks = [];
    rows.suppliers = [];
    rows.users.push({ ...owner, id: "migration-staff", name: "Migration staff", username: "auditstaff",
      role: "employee", branchId: "other", permissions: { customers: { view: true }, suppliers: { view: true },
        salesInvoices: { view: true, receive: true }, purchaseInvoices: { view: true, pay: true } } });
  }
  if (restricted) {
    rows.settings.features.reports = true;
    rows.users.push({ ...owner, id: "assigned-employee", name: "Assigned employee", username: "auditstaff",
      role: "employee", branchId: "other",
      permissions: { salesInvoices: { view: true, add: true, receive: true }, purchaseInvoices: { view: true, add: true, pay: true },
        products: { view: true, edit: scenario === "restricted-catalogue", add: scenario === "restricted-catalogue" },
        inventory: { view: restrictedInventory, adjust: restrictedInventory },
        customers: { view: true }, reports: { view: true },
        cashbox: { view: true, add: scenario === "restricted-cash" } } });
    rows.shifts = [
      { id: "audit-main-shift", shiftNumber: 1, cashierId: owner.id, cashierName: owner.name, branchId: "main", openedAt: createdAt, status: "open", openingCash: 100 },
      { id: "audit-other-shift", shiftNumber: 2, cashierId: "assigned-employee", cashierName: "Assigned employee", branchId: "other", openedAt: createdAt, status: "open", openingCash: 25 },
    ];
  }
  if (restrictedInventory) {
    products[0].piecesPerUnit = 4;
    products[0].looseQuantity = 1;
    if (scenario === "restricted-catalogue") {
      products[0].qualityGrade = "genuine";
      products[0].retailUnit = "piece";
    }
    branchStocks.find(row => row.branchId === "other" && row.productId === "A100").looseQuantity = 1;
    rows.stockMovements = [
      { id: "audit-main-movement", branchId: "main", productId: "B200", productName: "AUD B200", type: "adjustment-in", quantity: 5, reason: "Main receiving" },
      { id: "audit-other-movement", branchId: "other", productId: "A100", productName: "AUD A100", type: "adjustment-in", quantity: 2, looseDelta: 1, piecesPerUnit: 4, reason: "Other receiving" },
    ].map(row => ({ ...row, referenceType: "manual", date: createdAt.slice(0, 10) }));
    // An interrupted rc.7 upgrade can leave the old table before its marker.
    db.exec(`CREATE TABLE pf_stock_movements (id TEXT PRIMARY KEY, chunk_index INTEGER,
      ordinal INTEGER, date TEXT, product_id TEXT, movement_type TEXT, quantity REAL,
      reference_id TEXT)`);
  }
  if (scenario === "restricted-cash") {
    const cash = (id, description, amount, paymentMethod, shiftId) => ({
      id, description, amount, paymentMethod, shiftId, type: "manual-add", date: createdAt.slice(0, 10), createdAt,
    });
    rows.cashEntries = [
      cash("audit-main-cash", "AUD Main Till", 50, "cash", "audit-main-shift"),
      cash("audit-other-cash", "AUD Other Till", 25, "cash", "audit-other-shift"),
      cash("audit-other-card", "AUD Other Card", 40, "card", "audit-other-shift"),
      cash("audit-unassigned-cash", "AUD Unassigned Till", 20, "cash"),
    ];
  }
  if (scenario === "locked") {
    rows.settings.features.advancedSecurity = true;
    rows.settings.idleLockMinutes = 0.3;
  }
  if (scenario === "bosta-recovery") {
    Object.assign(rows.settings.features, { shippingManagement: true, bostaIntegration: true });
    const date = createdAt.slice(0, 10);
    rows.salesInvoices = [{ id: "bosta-sale", invoiceNumber: "INV-2026-BOSTA", customerId: "customer", customerName: "AUD Customer",
      date, createdAt, createdByUserId: owner.id, branchId: "main", deliveryMethod: "shipping_company", collectOnDelivery: true,
      lines: [{ id: "bosta-line", productId: "A100", productName: "AUD A100", unit: "unit", quantity: 2, price: 100,
        priceType: "wholesale", subtotal: 200, costPrice: 50 }], total: 200, amountReceived: 0, remaining: 200,
      status: "unpaid", paymentType: "account", paymentMethod: "cash", priceType: "wholesale" }];
    rows.deliveryOrders = [{ id: "bosta-order", orderNumber: "DLV-AUDIT", invoiceId: "bosta-sale", invoiceNumber: "INV-2026-BOSTA",
      customerId: "customer", customerName: "AUD Customer", branchId: "main", method: "shipping_company", providerId: "shipping_bosta",
      providerName: "Bosta", status: "ready", shippingFee: 0, codAmount: 200, events: [], createdAt, updatedAt: createdAt,
      address: { recipientName: "AUD Customer", phone: "01000000000", city: "Cairo", addressLine: "Synthetic Address 101", bosta: { cityId: "audit-city", cityName: "Cairo" } } }];
  }
  if (scenario === "overnight") {
    const shift = { id: "overnight", shiftNumber: 1, branchId: "main", status: "open", openingCash: 1000,
      cashierId: owner.id, cashierName: owner.name, openedAt: "2026-11-28T21:50:00.000Z" };
    const beforeMidnight = "2026-11-28T21:55:00.000Z";
    const afterMidnight = "2026-11-28T22:05:00.000Z";
    rows.shifts = [shift];
    rows.salesInvoices = [{
      id: "overnight-sale", invoiceNumber: "INV-2000", customerId: "customer", customerName: "AUD Customer",
      date: "2026-11-28", createdAt: beforeMidnight, createdByUserId: owner.id, branchId: "main", shiftId: shift.id,
      lines: [{ id: "overnight-line", productId: "A100", productName: "AUD A100", unit: "unit", quantity: 2, price: 100,
        priceType: "wholesale", subtotal: 200, costPrice: 50 }],
      total: 200, amountReceived: 150, remaining: 50, status: "partial", paymentType: "account", paymentMethod: "cash", priceType: "wholesale",
    }];
    const receipt = { referenceId: "overnight-sale", type: "sales-receipt", description: "تحصيل", shiftId: shift.id, createdByUserId: owner.id };
    rows.cashEntries = [
      { ...receipt, id: "before-midnight", amount: 100, paymentMethod: "cash", date: "2026-11-28", createdAt: beforeMidnight },
      { ...receipt, id: "after-midnight", amount: 50, paymentMethod: "card", date: "2026-11-29", createdAt: afterMidnight },
      { id: "overnight-expense", type: "manual-remove", amount: -20, description: "صرف", paymentMethod: "cash",
        date: "2026-11-29", createdAt: afterMidnight, shiftId: shift.id, createdByUserId: owner.id },
    ];
    products[0].quantity = 8;
    branchStocks[0].quantity = 8;
  }
  const insert = db.prepare("INSERT INTO kv_store VALUES (?, ?, ?)");
  const write = (name, value) => insert.run(prefix + name, JSON.stringify(value), createdAt);
  db.transaction(() => {
    if (scenario === "sahl-linked-invoice-edit") write("stockMovements#order", "oldest-first-v2-date-id");
    for (const name of new Set([...names, ...Object.keys(rows)])) {
      const value = rows[name] ?? [];
      if (chunked.has(name)) {
        write(name, "__partflow_chunked__");
        write(name + "#meta", { chunks: 1, size: 500, total: value.length });
        write(name + "#0000", value);
      } else write(name, value);
    }
  })();
}

function openingBranchStocks(products, transferOpening) {
  const current = products.map(product => ({
    branchId: "main", productId: product.id, quantity: product.quantity - (transferOpening && product.id === "A100" ? 2 : 0),
  }));
  if (transferOpening) current.push({ branchId: "other", productId: "A100", quantity: 2 });
  return current;
}

function inspect(db) {
  const read = db.prepare("SELECT value FROM kv_store WHERE key = ?");
  const row = name => JSON.parse(read.get(prefix + name)?.value ?? "null");
  const collections = Object.fromEntries(names.map(name => {
    const value = row(name);
    if (value !== "__partflow_chunked__") return [name, value ?? []];
    const meta = row(name + "#meta");
    const records = Array.from({ length: meta.chunks }, (_, index) => row(name + "#" + String(index).padStart(4, "0"))).flat();
    if (records.length !== meta.total) throw new Error(`Invalid fixture collection ${name}`);
    return [name, records];
  }));
  process.stdout.write(JSON.stringify({ ...collections, catalogVersion: row("autoPartsStarterCatalogVersion"),
    integrity: db.pragma("integrity_check", { simple: true }) }));
}

async function main() {
  if (!["seed", "inspect"].includes(mode)) throw new Error("Expected seed or inspect");
  const db = new Database(file, { fileMustExist: mode === "inspect" });
  try {
    db.pragma(`key="x'${key}'"`);
    if (mode === "seed") await seed(db);
    else {
      // SQLite needs write access to recover the WAL index after a forced stop.
      db.pragma("query_only = ON");
      inspect(db);
    }
  } finally {
    db.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
