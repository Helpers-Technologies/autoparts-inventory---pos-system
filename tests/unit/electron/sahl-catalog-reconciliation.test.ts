import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

describe("SAHL incremental catalog reconciliation (PR-12 + PR-14)", () => {
  it("separates safe additions (including suppliers) from changes and conflicts without mutating either catalog", () => {
    const { transformSahlMysqlRowsToSheets } = require("../../../electron/sahl-mysql.cjs");
    const { reconcileSahlCatalog } = require("../../../electron/sahl-catalog-reconciliation.cjs");
    const pulled = transformSahlMysqlRowsToSheets({
      items: [
        { id: 1, code1: "001", title: "Updated", price1: 10 },
        { id: 2, code1: "002", title: "New" },
        { id: 3, code1: "DUP", title: "Duplicate A" },
        { id: 4, code1: "dup", title: "Duplicate B" },
        { id: 5, code1: "005", code2: "001", title: "Collision" },
        { id: 6, code1: "006", title: "Archived" },
        { id: 7, code1: "007", title: "Split" },
        { id: "", code1: "", title: "Missing code" },
      ],
      accounts: [
        { id: 10, code: "010", kind: "customer", title: "Same", phone: "+20 100 123 4567" },
        { id: 11, code: "011", kind: "supplier", title: "New Supplier", phone: "01223344556" },
        { id: 12, code: "012", kind: "supplier", title: "Updated Supplier", address: "مدينة نصر" },
      ],
    }, { catalogReconciliation: true });
    const state = {
      products: [
        { id: "p1", code: "001", externalId: "1", partNumber: "001", name: "Old", quantity: 80, retailPrice: 10, wholesalePrice: 10 },
        { id: "p6", code: "006", externalId: "6", archived: true },
        { id: "p7", code: "007", externalId: "70" },
        { id: "p70", code: "070", externalId: "7" },
      ],
      customers: [{ id: "c10", code: "010", name: "Same", phone: "01001234567", address: "Keep" }],
      suppliers: [{ id: "s12", code: "012", externalId: "12", name: "Old Supplier", address: "العباسية" }],
    };
    const original = structuredClone({ pulled, state });
    const { review, sheets, mappings, updates } = reconcileSahlCatalog(pulled, state);

    expect(review.counts).toEqual({ new: 2, unchanged: 1, changed: 2, conflict: 6 });
    expect(review.rows.find((row: { code: string }) => row.code === "001")?.changes).toEqual([
      { field: "name", before: "Old", after: "Updated" },
    ]);
    expect(review.rows.find((row: { code: string }) => row.code === "012")?.changes).toEqual([
      { field: "name", before: "Old Supplier", after: "Updated Supplier" },
      { field: "address", before: "العباسية", after: "مدينة نصر" },
    ]);
    expect(review.rows.filter((row: { reason?: string }) => row.reason === "duplicate_identity")).toHaveLength(2);
    expect(sheets).toHaveLength(2); // 1 new product + 1 new supplier
    expect(sheets.find((s: { suggestedKind: string }) => s.suggestedKind === "products").rows[1].cells[0]).toBe("002");
    expect(sheets.find((s: { suggestedKind: string }) => s.suggestedKind === "suppliers").rows[1].cells[0]).toBe("011");
    expect(mappings[0].columns).not.toHaveProperty("openingUnitCost");
    expect(updates).toHaveLength(2);
    expect({ pulled, state }).toEqual(original);
  });

  it("detects price tier diffs, phone collisions, and missing names while ignoring blank SAHL values", () => {
    const { transformSahlMysqlRowsToSheets } = require("../../../electron/sahl-mysql.cjs");
    const { reconcileSahlCatalog } = require("../../../electron/sahl-catalog-reconciliation.cjs");
    const pulled = transformSahlMysqlRowsToSheets({
      items: [
        { id: 101, code1: "P-101", title: "فلتر زيت", price1: 150, price2: 120, price3: 110, price4: 100 },
        { id: 102, code1: "P-102", title: "" },
      ],
      accounts: [
        { id: 201, code: "C-201", kind: "customer", title: "عميل جديد بهاتف مكرر", phone: "+20 109 876 5432" },
        { id: 202, code: "C-202", kind: "customer", title: "عميل سليم", phone: "01112223334" },
      ],
    }, { catalogReconciliation: true });
    const state = {
      products: [
        {
          id: "local-101",
          code: "P-101",
          externalId: "101",
          partNumber: "P-101",
          name: "فلتر زيت",
          category: "فلاتر ياباني",
          unit: "قطعة",
          retailPrice: 140,
          wholesalePrice: 120,
          sahlPrice3: 110,
          sahlPrice4: 95,
        },
      ],
      customers: [
        { id: "local-c1", code: "C-001", name: "عميل سابق", phone: "01098765432", address: "مدينة نصر" },
      ],
      suppliers: [],
    };

    const { review, sheets } = reconcileSahlCatalog(pulled, state);
    expect(review.counts).toEqual({ new: 1, unchanged: 0, changed: 1, conflict: 2 });
    const changedProd = review.rows.find((row: { code: string }) => row.code === "P-101");
    expect(changedProd.status).toBe("changed");
    expect(changedProd.changes).toEqual([
      { field: "retailPrice", before: 140, after: 150 },
      { field: "sahlPrice4", before: 95, after: 100 },
    ]);
    expect(review.rows.find((row: { code: string }) => row.code === "P-102")).toMatchObject({
      status: "conflict",
      reason: "missing_name",
    });
    expect(review.rows.find((row: { code: string }) => row.code === "C-201")).toMatchObject({
      status: "conflict",
      reason: "conflicting_identifiers",
    });
    expect(sheets).toHaveLength(1);
    expect(sheets[0].rows[1].cells[0]).toBe("C-202");
  });

  it("buildCatalogUpdatePlan patches only approved changed fields, preserves stock/avgCost, and rejects stale or colliding updates", () => {
    const { transformSahlMysqlRowsToSheets } = require("../../../electron/sahl-mysql.cjs");
    const { reconcileSahlCatalog, buildCatalogUpdatePlan } = require("../../../electron/sahl-catalog-reconciliation.cjs");

    const pulled = transformSahlMysqlRowsToSheets({
      items: [
        { id: 1, code1: "P-1", title: "تيل فرامل محدّث", price1: 520, price4: 440, avg_cost: 999 },
      ],
      accounts: [
        { id: 20, code: "S-20", kind: "supplier", title: "شركة النور المحدّثة", phone: "01005556667", address: "التوفيقية" },
      ],
    }, { catalogReconciliation: true });

    const state = {
      products: [
        {
          id: "prod-1",
          code: "P-1",
          externalId: "1",
          partNumber: "P-1",
          name: "تيل فرامل قديم",
          quantity: 42,
          looseQuantity: 3,
          avgCost: 310,
          purchasePrice: 300,
          retailPrice: 480,
          wholesalePrice: 450,
          sahlPrice4: 410,
          archived: false,
        },
      ],
      customers: [],
      suppliers: [
        { id: "sup-20", code: "S-20", externalId: "20", name: "شركة النور", phone: "01001112223", address: "رمسيس" },
      ],
    };

    const { updates } = reconcileSahlCatalog(pulled, state);
    expect(updates).toHaveLength(2);

    const plan = buildCatalogUpdatePlan(updates, updates.map((u: { key: string }) => u.key), state, "2026-12-04T15:00:00.000Z");
    expect(plan.updatedCounts).toEqual({ products: 1, customers: 0, suppliers: 1 });
    expect(plan.totalUpdated).toBe(2);

    const updatedProd = plan.updatesByKind.products[0];
    expect(updatedProd.name).toBe("تيل فرامل محدّث");
    expect(updatedProd.retailPrice).toBe(520);
    expect(updatedProd.sahlPrice4).toBe(440);
    // Stock, avgCost, purchasePrice MUST remain untouched
    expect(updatedProd.quantity).toBe(42);
    expect(updatedProd.looseQuantity).toBe(3);
    expect(updatedProd.avgCost).toBe(310);
    expect(updatedProd.purchasePrice).toBe(300);

    const updatedSup = plan.updatesByKind.suppliers[0];
    expect(updatedSup.name).toBe("شركة النور المحدّثة");
    expect(updatedSup.address).toBe("التوفيقية");

    // Stale check: if PartFlow record changed after preview, reject with import_preview_stale
    const mutatedState = structuredClone(state);
    mutatedState.products[0].name = "تعديل محلي لاحق";
    expect(() => buildCatalogUpdatePlan(updates, [updates[0].key], mutatedState)).toThrow("import_preview_stale");

    // Archived destination check
    const archivedState = structuredClone(state);
    archivedState.products[0].archived = true;
    expect(() => buildCatalogUpdatePlan(updates, [updates[0].key], archivedState)).toThrow("archived_destination");

    // Unknown key check
    expect(() => buildCatalogUpdatePlan(updates, ["products:999"], state)).toThrow("import_invalid_plan");
  });
});
