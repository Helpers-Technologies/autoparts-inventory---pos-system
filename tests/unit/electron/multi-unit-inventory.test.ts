import { expect, it } from "vitest";
import { assertAdditionalInventoryUnits, captureLineUnit, changeBranchLines, editedSaleLineCost, lineBaseUnits, receivePurchaseLines, saleLineCost } from "@partflow/inventory-units";

const product = {
  id: "part", unit: "كرتونة", retailUnit: "قطعة", piecesPerUnit: 12,
  purchasePrice: 120, avgCost: 120, additionalUnits: [{ id: "pack", name: "عبوة", baseQuantity: 4 }],
};

it("uses a stored sale conversion even when the current packaging has changed", () => {
  const snapshot = captureLineUnit(product, { quantity: 2, unitConversion: { unitId: "pack", baseQuantity: 4 } });
  expect(snapshot).toEqual({ unit: "عبوة", unitConversion: { unitId: "pack", baseQuantity: 4 } });
  const original = { ...snapshot, quantity: 2, costPrice: 40 };
  const changed = { ...product, additionalUnits: [{ ...product.additionalUnits[0], baseQuantity: 6 }] };
  expect(lineBaseUnits(changed, original)).toBe(8);
  expect(saleLineCost(product, { ...snapshot, quantity: 2 })).toBe(40);
  expect(editedSaleLineCost(changed, { ...snapshot, quantity: 2, unitConversion: { unitId: "pack", baseQuantity: 6 } }, original)).toBe(60);
});

it("moves piece, pack and carton quantities using one branch stock representation", () => {
  const lines = [
    { quantity: 1, isRetailUnit: true },
    { quantity: 2, unitConversion: { unitId: "pack", baseQuantity: 4 } },
    { quantity: 1 },
  ].map(line => ({ ...line, productId: product.id }));
  expect(changeBranchLines([{ branchId: "main", productId: product.id, quantity: 2, looseQuantity: 0 }], "main", lines, [product]))
    .toMatchObject([{ quantity: 0, looseQuantity: 3 }]);
  expect(() => captureLineUnit(product, { quantity: 1, unitConversion: { unitId: "pack", baseQuantity: 5 } })).toThrow("inventory_unit_changed");
  expect(() => captureLineUnit(product, { quantity: 0.5, unitConversion: { unitId: "pack", baseQuantity: 4 } })).toThrow("invalid_piece_quantity");
  expect(lineBaseUnits({}, { quantity: 0.5 })).toBe(0.5);
});

it("values purchases that mix cartons and packs at the equivalent standard unit cost", () => {
  const catalog = { ...product, quantity: 1, looseQuantity: 6, wholesalePrice: 180, retailPrice: 15 };
  const received = receivePurchaseLines(catalog, [
    { quantity: 1, price: 120, subtotal: 120 },
    { quantity: 3, price: 60, subtotal: 180, unitConversion: { unitId: "pack", baseQuantity: 4 } },
  ]);
  expect(received.receiptUnits).toBe(24);
  expect(received.product).toMatchObject({ quantity: 3, looseQuantity: 6, purchasePrice: 180 });
  expect(received.product.avgCost).toBeCloseTo(480 / 3.5);
});

it("rejects repeated labels and factors and protects the standard unit ratio", () => {
  expect(() => assertAdditionalInventoryUnits({ ...product, additionalUnits: [
    ...product.additionalUnits, { id: "box", name: "كرتونة", baseQuantity: 24 },
  ] })).toThrow("invalid_inventory_unit");
  expect(() => assertAdditionalInventoryUnits({ ...product, additionalUnits: [
    ...product.additionalUnits, { id: "box", name: "صندوق", baseQuantity: 4 },
  ] })).toThrow("invalid_inventory_unit");
  expect(() => assertAdditionalInventoryUnits({ ...product, piecesPerUnit: 24 }, product)).toThrow("inventory_base_unit_locked");
});
