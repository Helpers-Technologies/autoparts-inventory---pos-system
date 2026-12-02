"use strict";

const { assignedBranchId } = require("./branch-scope.cjs");
const { PREFIX, CHUNKED, describeKey, readCollection, equal, mayWriteKey, validateValue } = require("./storage-mutation-policy.cjs");
const { changeStockBaseUnits, stockBaseUnits } = require("./inventory-units.cjs");
const { moneySubtract } = require("./decimal-money.cjs");

// Dependencies come before their consumers so a batch can attach a cash entry
// to a return created in the same transaction.
const BRANCH_COLLECTIONS = [
  "salesInvoices", "purchaseInvoices", "quotations", "shifts",
  "salesReturns", "purchaseReturns", "deliveryOrders", "cashEntries",
  "branchStocks", "stocktakes", "stockTransfers", "stockMovements",
];
const scopedNames = new Set([...BRANCH_COLLECTIONS, "products"]);
const chunkSize = 500;
const oldestFirst = '"oldest-first-v2-date-id"';

function recordIdentity(name, row) {
  return name === "branchStocks" ? JSON.stringify([row.branchId, row.productId]) : row.id;
}

function addReference(references, id, branchId) {
  if (!id) return;
  const branch = branchId || "";
  references.set(id, references.has(id) && references.get(id) !== branch ? "" : branch);
}

function cashEntryBranch(entry, shifts, references) {
  return shifts.get(entry.shiftId)?.branchId ||
    (references.has(entry.referenceId) ? references.get(entry.referenceId) : entry.branchId);
}

function projectProductStock(product, allocation) {
  return { ...product, quantity: allocation?.quantity ?? 0, looseQuantity: allocation?.looseQuantity ?? 0 };
}

function branchStorageView(user, read) {
  const branchId = assignedBranchId(user);
  if (!branchId) return null;
  const collections = new Map();
  const projected = new Map();
  function collection(name) {
    if (!collections.has(name)) collections.set(name, readCollection(name, read));
    return collections.get(name);
  }
  const byId = new Map();
  function findRecord(name, id) {
    if (!byId.has(name)) byId.set(name, new Map(collection(name).map(row => [row.id, row])));
    return byId.get(name).get(id);
  }
  function linkedBranch(name, row) {
    const invoiceName = name === "purchaseReturns" ? "purchaseInvoices" : "salesInvoices";
    const branch = findRecord(invoiceName, row.originalInvoiceId || row.invoiceId)?.branchId;
    return row.branchId && row.branchId !== branch ? undefined : branch;
  }
  function movementBranch(row) {
    if (row.branchId) return row.branchId;
    if (!row.referenceId) return undefined;
    const referenceType = row.referenceType || row.type;
    if (referenceType === "stocktake") return findRecord("stocktakes", row.referenceId)?.branchId;
    if (referenceType !== "sale" && referenceType !== "purchase") return undefined;
    const sales = referenceType === "sale";
    const name = sales ? "salesReturns" : "purchaseReturns";
    const returned = row.type === "return" && findRecord(name, row.referenceId);
    return returned ? linkedBranch(name, returned) : findRecord(sales ? "salesInvoices" : "purchaseInvoices", row.referenceId)?.branchId;
  }
  let shifts, references;
  function cashScope() {
    if (references) return { shifts, references };
    shifts = new Map(collection("shifts").map(row => [row.id, row]));
    references = new Map();
    for (const name of ["salesInvoices", "purchaseInvoices"]) {
      for (const row of collection(name)) addReference(references, row.id, row.branchId);
    }
    for (const name of ["salesReturns", "purchaseReturns", "deliveryOrders"]) {
      for (const row of collection(name)) {
        const reference = name === "deliveryOrders" ? "driver-delivery:" + row.id : row.id;
        addReference(references, reference, linkedBranch(name, row));
      }
    }
    return { shifts, references };
  }
  function visible(name, row) {
    switch (name) {
      case "cashEntries": {
        const lookup = cashScope();
        return cashEntryBranch(row, lookup.shifts, lookup.references) === branchId;
      }
      case "shifts": return row.branchId === branchId || (!row.branchId && row.cashierId === user.id);
      case "stockTransfers": return row.fromBranchId === branchId || row.toBranchId === branchId;
      case "stockMovements": return movementBranch(row) === branchId;
      case "salesReturns":
      case "purchaseReturns":
      case "deliveryOrders": return linkedBranch(name, row) === branchId;
      default: return row.branchId === branchId;
    }
  }
  function validateMovementAddition(row) {
    const referencedBranch = movementBranch({ ...row, branchId: undefined });
    if (referencedBranch && referencedBranch !== branchId) throw new Error("branch_access_denied");
    if (row.referenceType === "transfer" && row.referenceId) {
      const transfer = findRecord("stockTransfers", row.referenceId);
      if (!transfer || !visible("stockTransfers", transfer)) throw new Error("branch_access_denied");
    }
  }
  function validateCashAddition(entry) {
    const { shifts, references } = cashScope();
    if (typeof entry.referenceId === "string" && entry.referenceId.startsWith("payroll:")) {
      throw new Error("branch_payroll_not_authorized");
    }
    if (entry.branchId && entry.branchId !== branchId) throw new Error("branch_access_denied");
    if (entry.shiftId) {
      const shift = shifts.get(entry.shiftId);
      if (!shift || shift.cashierId !== user.id || (shift.branchId && shift.branchId !== branchId)) {
        throw new Error("shift_access_denied");
      }
    }
    if (references.has(entry.referenceId) && references.get(entry.referenceId) !== branchId) {
      throw new Error("branch_access_denied");
    }
  }
  let branchProductStocks;
  function productStock(id) {
    branchProductStocks ??= new Map(collection("branchStocks").filter(row => row.branchId === branchId).map(row => [row.productId, row]));
    return branchProductStocks.get(id);
  }
  function product(row) {
    return projectProductStock(row, productStock(row.id));
  }
  function rows(name) {
    if (projected.has(name)) return projected.get(name);
    const base = PREFIX + name;
    const values = name === "products" ? collection(name).map(product) : collection(name).filter(row => visible(name, row));
    const result = {};
    if (CHUNKED.has(name)) {
      const chunks = Math.ceil(values.length / chunkSize);
      result[base] = '"__partflow_chunked__"';
      result[base + "#meta"] = JSON.stringify({ chunks, size: chunkSize, total: values.length });
      const order = read(base + "#order");
      if (order != null) result[base + "#order"] = order;
      for (let index = 0; index < chunks; index++) {
        result[base + "#" + String(index).padStart(4, "0")] = JSON.stringify(values.slice(index * chunkSize, (index + 1) * chunkSize));
      }
    } else {
      result[base] = JSON.stringify(values);
    }
    projected.set(name, result);
    return result;
  }
  return { collection, visible, rows, product, productStock, validateCashAddition, validateMovementAddition };
}

function rebaseProductRows(original, updated, requested, user, writeCollection) {
  const fromView = original.rows("products");
  const products = readCollection("products", key => Object.hasOwn(requested, key) ? requested[key] : fromView[key]);
  const before = new Map(original.collection("products").map(row => [row.id, row]));
  const pendingStocks = updated.collection("branchStocks").slice();
  const branchId = assignedBranchId(user);
  const positions = new Map(pendingStocks.flatMap((row, index) => row.branchId === branchId ? [[row.productId, index]] : []));
  let stockChanged = false;
  const canonical = products.map(row => {
    const prior = before.get(row.id);
    const oldStock = original.productStock(row.id);
    const position = positions.get(row.id);
    const planned = pendingStocks[position];
    if (prior && (row.piecesPerUnit || 1) !== (prior.piecesPerUnit || 1)) throw new Error("branch_stock_unit_changed");
    if (!prior || row.quantity !== (oldStock?.quantity ?? 0) || (row.looseQuantity ?? 0) !== (oldStock?.looseQuantity ?? 0)) {
      const wanted = stockBaseUnits(row);
      if (stockBaseUnits(row, planned ?? { quantity: 0 }) !== wanted) {
        // Opening quantities belong to the creator's branch. An edit of an
        // existing balance needs the matching allocation in the same batch.
        if (prior || planned) throw new Error("branch_stock_allocation_required");
        pendingStocks.push({ branchId, productId: row.id, quantity: row.quantity, ...(row.looseQuantity ? { looseQuantity: row.looseQuantity } : {}) });
        stockChanged = true;
      }
      if (prior) return changeStockBaseUnits(row, { ...row, quantity: prior.quantity, looseQuantity: prior.looseQuantity },
        moneySubtract(wanted, stockBaseUnits(prior, oldStock ?? { quantity: 0 })));
    }
    if (!prior) return row;
    // Preserve the canonical quantity and the original optional loose field
    // when a branch edits only product metadata.
    const { looseQuantity: _scopedLoose, ...metadata } = row;
    return { ...metadata, quantity: prior.quantity, ...(prior.looseQuantity === undefined ? {} : { looseQuantity: prior.looseQuantity }) };
  });
  if (stockChanged) writeCollection("branchStocks", pendingStocks);
  writeCollection("products", canonical);
}

// A renderer writes against its branch snapshot. Reconstruct the canonical
// collection before applying the normal collection and accounting policies.
// Keep every hidden row and its position relative to the other hidden rows.
function rebaseBranchStorage(entries, user, read, writeChunked) {
  const original = branchStorageView(user, read);
  if (!original) return entries;
  const requestedByName = new Map();
  const rebased = {};
  for (const [key, raw] of Object.entries(entries)) {
    const info = describeKey(key);
    if (!scopedNames.has(info?.name)) {
      rebased[key] = raw;
      continue;
    }
    if (!mayWriteKey(user, key)) continue;
    validateValue(info, raw);
    if (!requestedByName.has(info.name)) requestedByName.set(info.name, {});
    requestedByName.get(info.name)[key] = raw;
  }
  const readPending = key => Object.hasOwn(rebased, key) ? rebased[key] : read(key);
  function writeCollection(name, values) {
    const base = PREFIX + name;
    if (equal(values, original.collection(name)) && read(base) != null) {
      rebased[base] = read(base);
    } else if (CHUNKED.has(name)) {
      const next = {};
      writeChunked(name, values, next);
      for (const [key, value] of Object.entries(next)) {
        if (read(key) !== value) rebased[key] = value;
        else delete rebased[key];
      }
    } else rebased[base] = JSON.stringify(values);
  }
  for (const name of BRANCH_COLLECTIONS) {
    const requested = requestedByName.get(name);
    if (!requested) continue;
    const prior = original.rows(name);
    const proposed = readCollection(name, key => Object.hasOwn(requested, key) ? requested[key] : prior[key]);
    const updated = branchStorageView(user, readPending);
    const stored = original.collection(name);
    const originalById = new Map(stored.map(row => [recordIdentity(name, row), row]));
    const ids = new Set();
    for (const row of proposed) {
      const id = recordIdentity(name, row);
      if (ids.has(id)) throw new Error("duplicate_record_identity");
      ids.add(id);
      const before = originalById.get(id);
      if (before && !original.visible(name, before)) throw new Error("branch_access_denied");
      if (before && equal(before, row)) continue;
      if (!updated.visible(name, row)) throw new Error("branch_access_denied");
      if (name === "cashEntries") updated.validateCashAddition(row);
      if (name === "stockMovements") updated.validateMovementAddition(row);
    }
    let position = 0;
    const merged = [];
    for (const row of stored) {
      if (!original.visible(name, row)) merged.push(row);
      else if (position < proposed.length) merged.push(proposed[position++]);
    }
    for (; position < proposed.length; position++) merged.push(proposed[position]);
    const base = PREFIX + name;
    const orderKey = base + "#order";
    if (name === "stockMovements" && (requested[orderKey] === oldestFirst || read(orderKey) === oldestFirst)) {
      if (merged.some(row => !Number.isFinite(Date.parse(row.date)))) throw new Error("invalid_movement");
      merged.sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.id.localeCompare(b.id, "en"));
      if (requested[orderKey] === oldestFirst) rebased[orderKey] = oldestFirst;
    }
    writeCollection(name, merged);
  }
  if (requestedByName.has("products")) rebaseProductRows(original, branchStorageView(user, readPending), requestedByName.get("products"), user, writeCollection);
  return rebased;
}

function projectCommittedRows(user, rows, read) {
  const view = branchStorageView(user, read);
  if (!view) return rows;
  const result = {}, collections = new Set();
  for (const [key, value] of Object.entries(rows)) {
    const info = describeKey(key);
    if (info?.name === "products") {
      const raw = info.suffix === "meta" || info.suffix === "order" ? null : JSON.parse(value);
      result[key] = Array.isArray(raw) ? JSON.stringify(raw.map(view.product)) : value;
    } else if (scopedNames.has(info?.name)) collections.add(info.name);
    else result[key] = value;
  }
  for (const name of collections) Object.assign(result, view.rows(name));
  return result;
}

module.exports = { scopedNames, branchStorageView, rebaseBranchStorage, projectCommittedRows, projectProductStock };
