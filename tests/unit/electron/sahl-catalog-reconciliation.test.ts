import { createRequire } from "node:module";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);

it("separates safe additions from changes and conflicts without mutating either catalog", () => {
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
      { id: 8, code1: "", title: "Missing code" },
    ],
    accounts: [
      { id: 10, code: "010", kind: "customer", title: "Same", phone: "+20 100 123 4567" },
      { id: 11, code: "011", kind: "supplier", title: "Supplier" },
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
  };
  const original = structuredClone({ pulled, state });
  const { review, sheets, mappings } = reconcileSahlCatalog(pulled, state);
  expect(review.counts).toEqual({ new: 1, unchanged: 1, changed: 1, conflict: 6 });
  expect(review.rows.find((row: { code: string }) => row.code === "001")?.changes).toEqual([
    { field: "name", before: "Old", after: "Updated" },
  ]);
  expect(review.rows.filter((row: { reason: string }) => row.reason === "duplicate_identity")).toHaveLength(2);
  expect(sheets).toHaveLength(1);
  expect(sheets[0].rows[1].cells[0]).toBe("002");
  expect(mappings[0].columns).not.toHaveProperty("openingUnitCost");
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
