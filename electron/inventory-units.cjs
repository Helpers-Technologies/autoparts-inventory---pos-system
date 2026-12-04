"use strict";

const { createDecimalMoneyAccumulator, decimalMoneyNumber, decimalMoneyProduct, moneyProportion, moneySubtract, moneySum } = require("./decimal-money.cjs");
function pieceCount(product, required = false) {
  const value = product.piecesPerUnit;
  if (value === undefined || value === null || value === 0) {
    if (required) throw new Error("invalid_piece_unit_metadata");
    return 1;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error("invalid_piece_unit_metadata");
  return value;
}
function assertAdditionalInventoryUnits(product, previous) {
  const units = product.additionalUnits;
  if (previous?.additionalUnits?.length && pieceCount(product) !== pieceCount(previous)) {
    throw new Error("inventory_base_unit_locked");
  }
  if (units === undefined) return;
  if (!Array.isArray(units) || units.length > 20) throw new Error("invalid_inventory_unit");
  if (!units.length) return;
  const pieces = pieceCount(product, true);
  const labelKey = name => String(name ?? "").trim().normalize("NFKC").toLowerCase();
  const ids = new Set();
  const names = new Set([labelKey(product.unit), labelKey(product.retailUnit ?? "قطعة")]);
  const quantities = new Set([1, pieces]);
  for (const unit of units) {
    if (!unit || typeof unit.id !== "string" || !unit.id || unit.id.length > 80 ||
        typeof unit.name !== "string" || !unit.name.trim() || unit.name.length > 80 ||
        !Number.isSafeInteger(unit.baseQuantity) || unit.baseQuantity <= 0 ||
        ids.has(unit.id) || names.has(labelKey(unit.name)) || quantities.has(unit.baseQuantity)) {
      throw new Error("invalid_inventory_unit");
    }
    ids.add(unit.id);
    names.add(labelKey(unit.name));
    quantities.add(unit.baseQuantity);
  }
}

function lineUnitBaseQuantity(product, line) {
  const snapshot = line.unitConversion;
  if (snapshot !== undefined) {
    pieceCount(product, true);
    if (!snapshot || !Number.isSafeInteger(snapshot.baseQuantity) || snapshot.baseQuantity <= 0 || line.isRetailUnit) {
      throw new Error("invalid_inventory_unit");
    }
    return snapshot.baseQuantity;
  }
  return line.isRetailUnit ? 1 : pieceCount(product);
}

/** Resolve a selected unit against the live catalog before persisting the invoice. */
function captureLineUnit(product, line) {
  if (line.unitConversion === undefined) return {};
  assertAdditionalInventoryUnits(product);
  const { unitId, baseQuantity } = line.unitConversion ?? {};
  const chosen = product.additionalUnits?.find(unit => unit.id === unitId);
  if (!chosen || chosen.baseQuantity !== baseQuantity) throw new Error("inventory_unit_changed");
  lineBaseUnits(product, line);
  return { unit: chosen.name, unitConversion: { unitId, baseQuantity } };
}

/** Explicit costPrice is already a snapshot in the sold unit. Only derive absent snapshots. */
function saleLineCost(product, line) {
  const pieces = pieceCount(product, Boolean(line.isRetailUnit || line.unitConversion !== undefined));
  const unitPieces = lineUnitBaseQuantity(product, line);
  if ((line.isRetailUnit || line.unitConversion !== undefined) && (!Number.isSafeInteger(line.quantity) || line.quantity <= 0)) throw new Error("invalid_piece_quantity");
  const average = product.avgCost ?? product.purchasePrice;
  const cost = line.costPrice === undefined ? (unitPieces === pieces ? average : average / pieces * unitPieces) : line.costPrice;
  return validateSaleCost(cost);
}
function validateSaleCost(cost) { if (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) throw new Error('invalid_sale_cost');return cost; }
/** An omitted edited cost retains the transaction snapshot, including zero. */
function editedSaleLineCost(product, line, previous) {
  if (line.costPrice !== undefined || !previous || previous.costPrice === undefined) return saleLineCost(product,line);
  const old = saleLineCost(product,previous);
  const oldUnit = lineUnitBaseQuantity(product, previous);
  const newUnit = lineUnitBaseQuantity(product, line);
  const costPrice = oldUnit === newUnit ? old : old / oldUnit * newUnit;
  return saleLineCost(product,{...line,costPrice});
}
/** Branch and product quantities remain whole units plus integer loose pieces. */
function stockBaseUnits(product, stock = product) {
  const pieces = pieceCount(product);
  const quantity = stock.quantity ?? 0, loose = stock.looseQuantity ?? 0;
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 0 || typeof loose !== 'number' || !Number.isFinite(loose) || loose < 0) throw new Error('invalid_branch_stock_quantity');
  const result = quantity * pieces + loose;
  if (product.piecesPerUnit && (!Number.isSafeInteger(result) || !Number.isSafeInteger(loose) || loose >= pieces)) throw new Error('invalid_piece_quantity');
  if (!product.piecesPerUnit && loose) throw new Error('invalid_piece_unit_metadata');
  return result;
}
function lineBaseUnits(product, line) {
  if (line.unitConversion !== undefined && !Number.isSafeInteger(line.quantity)) throw new Error("invalid_piece_quantity");
  const value = line.quantity * lineUnitBaseQuantity(product, line);
  if (!Number.isFinite(value) || (product.piecesPerUnit && !Number.isSafeInteger(value))) throw new Error('invalid_piece_quantity');
  return value;
}
function changeStockBaseUnits(product, stock, delta) {
  const next = require('./decimal-money.cjs').moneyAdd(stockBaseUnits(product,stock),delta);
  if (next < 0) throw new Error('insufficient_branch_stock');
  if (product.piecesPerUnit) {
    if (!Number.isSafeInteger(next)) throw new Error('invalid_piece_quantity');
    const pieces=pieceCount(product);
    return {...stock,quantity:Math.floor(next/pieces),looseQuantity:next%pieces};
  }
  return {...stock,quantity:next};
}
function changeBranchLines(rows, branchId, lines, products, direction = -1) {
  const next=rows.map(row=>({...row})), deltas=new Map();
  for(const line of lines){const product=products.find(p=>p.id===line.productId);if(!product)throw new Error('product_not_found');deltas.set(line.productId,require('./decimal-money.cjs').moneyAdd(deltas.get(line.productId)||0,lineBaseUnits(product,line)*direction));}
  for(const [id,delta] of deltas){const product=products.find(p=>p.id===id),index=next.findIndex(r=>r.branchId===branchId&&r.productId===id);if(index<0&&delta<0)throw new Error('branch_stock_missing');const row=index<0?{branchId,productId:id,quantity:0}:next[index];const updated=changeStockBaseUnits(product,row,delta);if(index<0)next.push(updated);else next[index]=updated;}
  return next;
}
function remainingCostPool(quantity, avgCost, removedValue) {
  const pool = createDecimalMoneyAccumulator(decimalMoneyProduct(quantity, avgCost));
  pool.add(removedValue, -1);
  return decimalMoneyNumber(pool.value());
}

/** Purchase quantity and prices may use different units while the catalog cost stays per standard unit. */
function receivePurchaseLines(product, lines) {
  const pieces = pieceCount(product);
  const receiptUnits = moneySum(lines.map(line => lineBaseUnits(product, line)));
  const stock = changeStockBaseUnits(product, product, receiptUnits);
  const oldUnits = stockBaseUnits(product);
  const value = moneySum(lines.map(line => line.subtotal));
  const previousAverage = product.avgCost ?? product.purchasePrice;
  const totalUnits = moneySum([oldUnits, receiptUnits]);
  const pool = createDecimalMoneyAccumulator(decimalMoneyProduct(oldUnits, previousAverage));
  pool.add(decimalMoneyProduct(value, pieces));
  const avgCost = totalUnits ? decimalMoneyNumber(pool.value()) / totalUnits : previousAverage;
  const latest = lines.findLast(line => line.price > 0);
  const purchasePrice = latest ? latest.price * (pieces / lineUnitBaseQuantity(product, latest)) : product.purchasePrice;
  return { product: { ...stock, avgCost, purchasePrice }, receiptUnits };
}

function weightedAverageCostDelta({
  currentQty, currentAvgCost, removeQty = 0, removeValue = 0, addQty = 0, addValue = 0,
}) {
  const remainingQty = Math.max(0, currentQty - removeQty);
  const remainingValue = Math.max(0, remainingCostPool(currentQty, currentAvgCost, removeValue));
  const finalQty = remainingQty + addQty;
  const finalValue = remainingValue + addValue;
  if (!Number.isFinite(finalValue)) throw new Error("invalid_money:derived_overflow");
  return finalQty > 0 ? finalValue / finalQty : currentAvgCost;
}

function purchaseReturnValuation(product, removedBaseUnits, supplierCredit) {
  const pieces = pieceCount(product);
  const previousUnits = stockBaseUnits(product);
  const remainingUnits = moneySubtract(previousUnits, removedBaseUnits);
  const avgCost = product.avgCost ?? product.purchasePrice;
  if (remainingUnits <= 0) return { avgCost };

  // Work in base units so fractional boxes cannot change the threshold through
  // JS division. The resulting average is still a price per purchased unit.
  const residual = remainingCostPool(previousUnits, avgCost, decimalMoneyProduct(supplierCredit, pieces));
  if (removedBaseUnits > 0 && avgCost > 0 && residual <= 0) {
    const inventoryCost = moneyProportion(avgCost, removedBaseUnits, pieces, "return-allocation");
    return { avgCost, adjustment: {
      inventoryCost, supplierCredit, difference: moneySubtract(supplierCredit, inventoryCost),
    } };
  }
  return { avgCost: Math.max(0, residual) / remainingUnits };
}

function inventoryValue(product) {
  const pieces = pieceCount(product);
  const loose = product.looseQuantity ?? 0;
  if (typeof loose !== "number" || !Number.isFinite(loose) || loose < 0 || (loose && !product.piecesPerUnit)) throw new Error("invalid_loose_quantity");
  const units = product.quantity + loose / pieces;
  return {purchase: units * (product.avgCost ?? product.purchasePrice), wholesale: units * product.wholesalePrice,
    retail: (product.piecesPerUnit ? product.quantity * pieces + loose : product.quantity) * product.retailPrice};
}
/** Compute and reject before mutating anything. Movement quantities retain the base-unit convention. */
function stockAdjustment(product, delta, looseDelta = 0) {
  if (typeof delta !== "number" || !Number.isFinite(delta) || typeof looseDelta !== "number" || !Number.isFinite(looseDelta)) throw new Error("invalid_stock_adjustment");
  const pieces = pieceCount(product);
  if (!Number.isFinite(product.quantity) || product.quantity < 0) throw new Error("invalid_stock_quantity");
  if (product.piecesPerUnit) {
    if (![delta,looseDelta,product.quantity,product.looseQuantity ?? 0].every(Number.isSafeInteger)) throw new Error("invalid_piece_quantity");
    const before = product.quantity * pieces + (product.looseQuantity ?? 0);
    const after = before + delta * pieces + looseDelta;
    if (!Number.isSafeInteger(before) || !Number.isSafeInteger(after)) throw new Error("invalid_stock_quantity");
    if (after < 0) throw new Error("insufficient_stock: الكمية المطلوبة أكبر من المخزون المتاح");
    const quantity = Math.floor(after / pieces), looseQuantity = after % pieces;
    return {product:{...product,quantity,looseQuantity}, quantity:quantity-product.quantity,
      looseDelta:looseQuantity-(product.looseQuantity ?? 0), piecesPerUnit:pieces};
  }
  if (looseDelta) throw new Error("invalid_piece_unit_metadata");
  const quantity = product.quantity + delta;
  if (!Number.isFinite(quantity)) throw new Error("invalid_stock_quantity");
  if (quantity < 0) throw new Error("insufficient_stock: الكمية المطلوبة أكبر من المخزون المتاح");
  return {product:{...product,quantity},quantity:delta,looseDelta:0};
}
/** Existing global-adjustment policy allocates additions to main and consumes main first. */
function adjustmentBranches(rows, branches, product, previousProduct) {
  const ids = new Set(branches.map(b=>b.id));
  const main = branches.find(b=>b.isMain)?.id ?? branches[0]?.id;
  if (!main) throw new Error("adjustment_branch_unresolved");
  const next = rows.map(r=>({...r}));
  const selected = next.filter(r=>r.productId===product.id);
  if (selected.some(r=>!ids.has(r.branchId)||!Number.isFinite(r.quantity)||r.quantity<0)) throw new Error("invalid_branch_stock");
  const allocated=selected.reduce((n,r)=>n+stockBaseUnits(product,r),0);
  if(product.piecesPerUnit&&previousProduct&&allocated!==stockBaseUnits(previousProduct))throw new Error('branch_stock_reconciliation_required');
  let difference = stockBaseUnits(product)-allocated;
  if (difference > 0) {
    const row = selected.find(r=>r.branchId===main);
    if (row) Object.assign(row,changeStockBaseUnits(product,row,difference)); else next.push(changeStockBaseUnits(product,{productId:product.id,branchId:main,quantity:0},difference));
  } else {
    let remove = -difference;
    for (const row of selected.sort((a,b)=>Number(b.branchId===main)-Number(a.branchId===main))) {
      const amount = Math.min(remove,stockBaseUnits(product,row));Object.assign(row,changeStockBaseUnits(product,row,-amount));remove-=amount;
    }
    if (remove > 1e-9) throw new Error("insufficient_branch_stock");
  }
  return next;
}
module.exports={pieceCount,assertAdditionalInventoryUnits,captureLineUnit,lineUnitBaseQuantity,saleLineCost,validateSaleCost,editedSaleLineCost,receivePurchaseLines,stockBaseUnits,lineBaseUnits,changeStockBaseUnits,changeBranchLines,inventoryValue,stockAdjustment,adjustmentBranches,weightedAverageCostDelta,purchaseReturnValuation};
