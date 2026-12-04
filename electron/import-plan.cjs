"use strict";

const { randomUUID } = require("node:crypto");
const { changeStockBaseUnits, inventoryValue, stockAdjustment, stockBaseUnits } = require("./inventory-units.cjs");
const { createDecimalMoneyAccumulator, moneySum, moneyAdd } = require("./decimal-money.cjs");
const { normalizeCustomerPhone } = require("./customer-phone.cjs");

const FIELDS = Object.freeze({
  products: ["code", "externalId", "partNumber", "barcode", "name", "oemNumbers", "partBrand", "category", "unit", "piecesPerUnit",
    "purchasePrice", "openingUnitCost", "wholesalePrice", "retailPrice", "minStock", "initialQuantity", "rackLocation", "warrantyMonths", "qualityGrade", "condition",
    "sahlPrice3", "sahlPrice4"],
  customers: ["code", "externalId", "name", "phone", "address", "notes"],
  suppliers: ["code", "externalId", "name", "phone", "address", "notes"],
  stock: ["code", "externalId", "branch", "quantity", "looseQuantity"],
  dues: ["partyType", "code", "externalId", "branch", "amount"],
  cash: ["branch", "amount"],
});
const CATALOG = ["products", "customers", "suppliers"];
const key = value => String(value ?? "").trim().normalize("NFKC").toLowerCase();
const digits = value => String(value ?? "").replace(/[٠-٩۰-۹]/g, digit =>
  String(digit.charCodeAt(0) - (digit >= "۰" ? 1776 : 1632)));

function number(value, { required = false, signed = false, integer = false } = {}) {
  const raw = digits(value).trim().replace(/٫/g, ".");
  if (!raw && !required) return 0;
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) throw new Error("invalid_number");
  const result = Number(raw);
  if (!Number.isFinite(result) || Math.abs(result) > Number.MAX_SAFE_INTEGER ||
      (!signed && result < 0) || (integer && !Number.isSafeInteger(result))) throw new Error("invalid_number");
  return result;
}

function requireValue(value, name) {
  if (!value) throw new Error(`missing_${name}`);
  return value;
}

function catalogIdentityTokens(kind, record) {
  return [
    ["code", key(record.code)],
    ["externalId", key(record.externalId)],
    ...(kind === "products" ? [["partNumber", key(record.partNumber)], ["barcode", key(record.barcode)]]
      : kind === "customers" ? [["phone", normalizeCustomerPhone(record.phone)]] : []),
  ].filter(([, value]) => value).map(([field, value]) => `${field}:${value}`);
}

function buildCatalogRecord(kind, item, code) {
  const name = requireValue(item.name, "name");
  const base = { code, externalId: item.externalId || undefined, name, archived: false };
  let record;
  if (kind === "products") {
    record = { ...base, partNumber: item.partNumber || code, barcode: item.barcode || undefined,
      oemNumbers: item.oemNumbers?.split(/[,،;|]/).map(value => value.trim()).filter(Boolean) ?? [],
      partBrand: item.partBrand || undefined, rackLocation: item.rackLocation || undefined,
      warrantyMonths: number(item.warrantyMonths, { integer: true }) || undefined, qualityGrade: item.qualityGrade || undefined,
      condition: item.condition === "used" || item.condition === "مستعمل" ? "used" : "new",
      category: item.category || "عام", unit: item.unit || "قطعة", piecesPerUnit: number(item.piecesPerUnit, { integer: true }) || undefined,
      purchasePrice: number(item.purchasePrice), wholesalePrice: number(item.wholesalePrice), retailPrice: number(item.retailPrice),
      quantity: 0, looseQuantity: 0, minStock: number(item.minStock), hasExpiry: false };
    record.avgCost = item.openingUnitCost ? number(item.openingUnitCost, { required: true }) : record.purchasePrice;
    if (item.sahlPrice3) record.sahlPrice3 = number(item.sahlPrice3);
    if (item.sahlPrice4) record.sahlPrice4 = number(item.sahlPrice4);
  } else {
    record = { ...base, phone: item.phone || undefined, address: item.address || undefined, notes: item.notes || undefined };
  }
  return record;
}

function buildImportPlan({ sheets, mappings, mode, date, currency, branchMapping, batchId, mergeSahlOpeningStock }, existing, timestamp) {
  if (!["daily", "migration"].includes(mode) || !Array.isArray(mappings) || !mappings.length || mappings.length > sheets.length ||
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new Error("import_invalid_plan");
  }
  const changes = { products: [], customers: [], suppliers: [], branchStocks: [], stockMovements: [], openingBalances: [], cashEntries: [] };
  const errors = [];
  const work = new Map(Object.keys(FIELDS).map(kind => [kind, []]));
  const usedSheets = new Set();
  for (const binding of mappings) {
    const sheet = sheets.find(item => item.id === binding?.sheetId);
    const fields = FIELDS[binding?.kind];
    const selected = Object.entries(binding?.columns ?? {});
    if (!sheet || usedSheets.has(sheet.id) || !Object.hasOwn(FIELDS, binding.kind) || !selected.length ||
        (mode === "daily" && !CATALOG.includes(binding.kind)) ||
        selected.some(([field, index]) => !fields.includes(field) || (field === "openingUnitCost" && mode !== "migration") || !Number.isSafeInteger(index) ||
          index < 0 || index >= (sheet.rows[0]?.cells.length ?? 0)) ||
        new Set(selected.map(([, index]) => index)).size !== selected.length) throw new Error("import_invalid_mapping");
    usedSheets.add(sheet.id);
    for (const row of sheet.rows.slice(1)) work.get(binding.kind).push({
      sheet: sheet.name, sheetId: sheet.id, number: row.number,
      fields: Object.fromEntries(selected.map(([field, index]) => [field, String(row.cells[index] ?? "").trim()])),
      invalidIdentifier: selected.some(([field, index]) => ["code", "externalId", "partNumber", "barcode", "phone", "oemNumbers"].includes(field) &&
        row.numericColumns?.includes(index)),
    });
  }
  const issue = (row, code) => errors.push({ sheet: row.sheet, row: row.number, code });
  const processRows = (kind, callback) => {
    for (const row of work.get(kind)) {
      try {
        if (row.invalidIdentifier) throw new Error("identifier_requires_text");
        callback(row.fields, row);
      } catch (error) { issue(row, error.message); }
    }
  };
  const records = Object.fromEntries(CATALOG.map(name => [name, new Map()]));
  const external = Object.fromEntries(CATALOG.map(name => [name, new Map()]));
  const dailyStock = new Map();
  const mainBranch = existing.branches.find(branch => branch.active !== false && branch.isMain);
  function matchRecord(kind, item) {
    const byCode = records[kind].get(key(item.code));
    const byExternal = external[kind].get(key(item.externalId));
    if (item.code && item.externalId && (!byCode || byCode !== byExternal)) throw new Error("conflicting_identifiers");
    return byCode || byExternal;
  }
  for (const kind of CATALOG) {
    const keys = new Map();
    let sequence = 1;
    const tokens = record => catalogIdentityTokens(kind, record);
    for (const record of existing[kind]) {
      if (key(record.code)) records[kind].set(key(record.code), record);
      if (key(record.externalId)) external[kind].set(key(record.externalId), record);
      for (const token of tokens(record)) keys.set(token, record.id);
    }
    processRows(kind, item => {
      let code = item.code || (kind === "products" ? item.partNumber : "") || item.externalId;
      if (!code && mode === "daily" && kind !== "products") {
        const prefix = kind === "customers" ? "C" : "S";
        do { code = `${prefix}-${String(sequence++).padStart(4, "0")}`; } while (keys.has(`code:${key(code)}`));
      }
      requireValue(code, "code");
      const record = { id: randomUUID(), ...buildCatalogRecord(kind, item, code), createdAt: timestamp };
      const identities = tokens(record);
      if (identities.some(token => keys.has(token))) throw new Error("duplicate_identity");
      if (kind === "products" && mode === "daily") {
        const quantity = number(item.initialQuantity, { integer: true });
        if (quantity && !mainBranch) throw new Error("daily_stock_requires_main_branch");
        if (quantity) dailyStock.set(record.id, quantity);
      }
      if (kind === "products" && mode === "migration" && number(item.initialQuantity)) {
        throw new Error("migration_stock_requires_stock_sheet");
      }
      for (const token of identities) keys.set(token, record.id);
      records[kind].set(key(code), record);
      if (item.externalId) external[kind].set(key(item.externalId), record);
      changes[kind].push(record);
    });
  }
  const branches = new Map(existing.branches.filter(branch => branch.active !== false).map(branch => [branch.id, branch]));
  function branch(value) {
    const id = Object.hasOwn(branchMapping ?? {}, value) ? branchMapping[value] : undefined;
    const result = branches.get(id);
    if (!result) throw new Error("unmapped_branch");
    return result.id;
  }
  function reserve(seen, id) {
    if (seen.has(id)) throw new Error("duplicate_opening_balance");
    seen.add(id);
  }
  const stockAllocations = new Map(), dueKeys = new Set(), cashKeys = new Set();
  const additions = new Set(changes.products.map(product => product.id));
  for (const product of changes.products) {
    const quantity = dailyStock.get(product.id);
    if (!quantity) continue;
    Object.assign(product, stockAdjustment(product, quantity, 0).product);
    changes.branchStocks.push({ branchId: mainBranch.id, productId: product.id, quantity, looseQuantity: 0, updatedAt: timestamp });
    changes.stockMovements.push({
      id: randomUUID(), productId: product.id, productName: product.name, branchId: mainBranch.id,
      type: "adjustment-in", reason: "كمية أولية لصنف مستورد", referenceType: "manual", referenceId: batchId,
      quantity, looseDelta: 0, piecesPerUnit: product.piecesPerUnit, openingUnitCost: product.avgCost, date,
    });
  }
  processRows("stock", (item, row) => {
    const product = matchRecord("products", item);
    if (!product || !additions.has(product.id)) throw new Error("unknown_opening_product");
    const branchId = branch(item.branch);
    const stockKey = JSON.stringify([branchId, product.id]);
    const previous = stockAllocations.get(stockKey);
    const fromSahlMysql = row.sheetId === "sahl-mysql:stock";
    if (previous) {
      if (!fromSahlMysql || !previous.fromSahlMysql || previous.sources.has(item.branch)) {
        throw new Error("duplicate_opening_balance");
      }
      if (mergeSahlOpeningStock !== true) throw new Error("stock_merge_confirmation_required");
    }
    const allocation = stockAdjustment({ ...product, quantity: 0, looseQuantity: 0 }, number(item.quantity, { required: true }), number(item.looseQuantity, { integer: true })).product;
    const units = stockBaseUnits(product, allocation);
    const next = changeStockBaseUnits(product, product, units);
    const combined = previous ? changeStockBaseUnits(product, previous.allocation, units) : allocation;
    const sources = previous?.sources ?? new Map();
    sources.set(item.branch, units);
    stockAllocations.set(stockKey, { branchId, product, allocation: combined, sources, fromSahlMysql });
    Object.assign(product, next);
  });
  for (const { branchId, product, allocation } of stockAllocations.values()) {
    changes.branchStocks.push({ branchId, productId: product.id, quantity: allocation.quantity, looseQuantity: allocation.looseQuantity, updatedAt: timestamp });
    if (allocation.quantity || allocation.looseQuantity) changes.stockMovements.push({
      id: randomUUID(), productId: product.id, productName: product.name, branchId,
      type: "adjustment-in", reason: "رصيد افتتاحي من نظام آخر", referenceType: "manual", referenceId: batchId, date,
      quantity: allocation.quantity, looseDelta: allocation.looseQuantity, piecesPerUnit: allocation.piecesPerUnit,
      openingUnitCost: product.avgCost,
    });
  }
  processRows("dues", item => {
    const kind = ["customer", "عميل"].includes(key(item.partyType)) ? "customers" :
      ["supplier", "مورد"].includes(key(item.partyType)) ? "suppliers" : null;
    const party = kind && matchRecord(kind, item);
    if (!party || party.archived) throw new Error("unknown_opening_party");
    const branchId = branch(item.branch);
    const amount = number(item.amount, { required: true, signed: true });
    reserve(dueKeys, JSON.stringify([kind, party.id, branchId]));
    if (amount) changes.openingBalances.push({
      id: randomUUID(), partyType: kind, partyId: party.id, branchId, amount, remaining: amount,
      referenceId: batchId, date, createdAt: timestamp,
    });
  });
  processRows("cash", item => {
    const branchId = branch(item.branch);
    const amount = number(item.amount, { required: true });
    reserve(cashKeys, branchId);
    if (amount) changes.cashEntries.push({
      id: randomUUID(), type: "adjustment", amount, branchId, paymentMethod: "cash",
      description: "رصيد افتتاحي للخزينة", referenceId: batchId, date, createdAt: timestamp,
    });
  });
  const totals = new Map();
  const branchTotal = id => {
    if (!totals.has(id)) totals.set(id, { branchId: id, name: branches.get(id).name, stockLines: 0, cash: 0, customers: 0, suppliers: 0 });
    return totals.get(id);
  };
  const branchInventory = new Map();
  const productsById = new Map(changes.products.map(product => [product.id, product]));
  const branchStock = [];
  const zeroCostStock = [];
  for (const row of changes.branchStocks) {
    branchTotal(row.branchId).stockLines++;
    if (mode !== "migration") continue;
    const product = productsById.get(row.productId);
    const stock = { quantity: row.quantity, looseQuantity: row.looseQuantity ?? 0 };
    const baseUnits = stockBaseUnits(product, stock);
    const sources = stockAllocations.get(JSON.stringify([row.branchId, row.productId])).sources;
    branchStock.push({ branchId: row.branchId, code: product.code, ...stock, baseUnits, openingUnitCost: product.avgCost,
      ...(sources.size > 1 ? { sources: Array.from(sources, ([label, units]) => ({ label, baseUnits: units })) } : {}) });
    if (baseUnits > 0 && product.avgCost === 0) zeroCostStock.push({ branchId: row.branchId, code: product.code, baseUnits });
    if (!branchInventory.has(row.branchId)) branchInventory.set(row.branchId, createDecimalMoneyAccumulator());
    branchInventory.get(row.branchId).add(inventoryValue({ ...product, ...stock }).purchase);
  }
  for (const row of changes.cashEntries) branchTotal(row.branchId).cash = row.amount;
  for (const row of changes.openingBalances) {
    const total = branchTotal(row.branchId);
    total[row.partyType] = moneyAdd(total[row.partyType], row.amount);
  }
  return { changes, errors, summary: {
    currency, date,
    counts: Object.fromEntries(Object.entries(changes).map(([name, rows]) => [name, rows.length])),
    cash: moneySum(changes.cashEntries.map(row => row.amount)),
    branches: [...totals.values()].map(total => mode === "migration"
      ? { ...total, stockValue: branchInventory.get(total.branchId)?.value() ?? "0" }
      : total),
    ...(mode === "migration" ? { branchStock, zeroCostStock } : {}),
    stock: changes.products.map(product => ({ code: product.code, quantity: product.quantity,
      looseQuantity: product.looseQuantity, baseUnits: stockBaseUnits(product) })),
  } };
}

module.exports = { buildImportPlan, buildCatalogRecord, catalogIdentityKey: key, catalogIdentityTokens, FIELDS };
