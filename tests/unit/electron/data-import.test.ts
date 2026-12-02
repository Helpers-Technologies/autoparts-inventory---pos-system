import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { buildXlsx } from "../../../src/lib/xlsx";

const require = createRequire(import.meta.url);
const { readFiles } = require("../../../electron/import-file-worker.cjs");
const { buildImportPlan } = require("../../../electron/import-plan.cjs");
const { prepareSahlReports } = require("../../../electron/sahl-import.cjs");
const timestamp = "2026-12-01T12:00:00Z";
const existing = {
  products: [], customers: [], suppliers: [],
  branches: [{ id: "main", name: "الرئيسي", isMain: true }],
};

describe("local import reader and planner", () => {
  it("recognizes merged-style Sahl accounts headers and withholds stock without identifiers", async () => {
    const source = await readFiles([{ name: "sample.xlsx", bytes: buildXlsx([
      { name: "Sheet1", headers: ["الحسابات"], rows: [
        ["", "رقم الحساب", "اسم الحساب", "الرصيد الحالى", "الرصيد الحالى", "شيكات وأقساط", "شيكات وأقساط"],
        ["", "رقم الحساب", "اسم الحساب", "عليه - مدين", "له - دائن", "عليه - مدين", "له - دائن", "طبيعة الحساب", "", "", "كود الحساب", "موبايل", "عنوان"],
        [1, 102, "طرف اختباري", 125, 0, 0, 0, "عميل", "", "", "0001", "01012345678", "عنوان اختباري"],
        [2, 201, "مورد اختباري", 0, 70, 0, 0, "مورد"],
        [3, 260, "حساب مصروف", 25, 0, 0, 0, "أخرى"],
      ] },
      { name: "Sheet2", headers: ["تقرير بضاعة مخزن"], rows: [
        ["", "اسم الصنف", "الكمية", "سعر الشراء", "إجمالى سعر الشراء", "سعر البيع"],
        [1, "صنف اختباري", 2, 60, 120, 75],
      ] },
    ]) }]);
    const prepared = prepareSahlReports(source);
    expect(prepared.reports).toEqual({ accounts: 1, stockWithoutCodes: 1, unclassifiedAccounts: 1 });
    expect(prepared.sheets.map((sheet: { suggestedKind: string }) => sheet.suggestedKind)).toEqual(["customers", "suppliers"]);
    const result = buildImportPlan({
      sheets: prepared.sheets, mode: "migration", date: "2026-12-01", currency: "EGP", batchId: "test-sahl",
      mappings: prepared.sheets.map((sheet: { id: string; suggestedKind: string }) => ({
        sheetId: sheet.id, kind: sheet.suggestedKind, columns: { code: 0, name: 1, phone: 2, address: 3 },
      })),
    }, existing, timestamp);
    expect(result.errors).toEqual([]);
    expect(result.changes.customers).toMatchObject([{ code: "102", phone: "01012345678" }]);
    expect(result.changes.suppliers).toMatchObject([{ code: "201" }]);
    expect(result.changes.openingBalances).toEqual([]);
  });
  it("keeps Arabic CSV and identifiers intact, and flags numeric XLSX identifiers on their source row", async () => {
    const sheets = await readFiles([
      { name: "عملاء.csv", bytes: Buffer.from('\uFEFFالكود;الاسم;الهاتف\r\n009;منى;01000001234') },
      { name: "products.xlsx", bytes: buildXlsx([{ name: "المنتجات", headers: ["الكود", "الاسم"], rows: [[12, "رقم"], ["00012", "نص"]] }]) },
    ]);
    const result = buildImportPlan({
      sheets, mode: "daily", date: "2026-12-01", currency: "EGP", batchId: "test-batch",
      mappings: [
        { sheetId: sheets[0].id, kind: "customers", columns: { code: 0, name: 1, phone: 2 } },
        { sheetId: sheets[1].id, kind: "products", columns: { code: 0, name: 1 } },
      ],
    }, existing, timestamp);
    expect(result.errors).toEqual([{ sheet: "المنتجات", row: 2, code: "identifier_requires_text" }]);
    expect(result.changes.customers).toMatchObject([{ code: "009", name: "منى", phone: "01000001234" }]);
    expect(result.changes.products).toMatchObject([{ code: "00012", name: "نص" }]);
  });

  it("rejects corrupt workbooks, malformed CSV, formulas and an oversized batch", async () => {
    await expect(readFiles([{ name: "bad.xlsx", bytes: Buffer.from("not a workbook") }])).rejects.toThrow();
    await expect(readFiles([{ name: "bad.csv", bytes: Buffer.from('id,name\n1,"unfinished') }])).rejects.toThrow("import_invalid_csv");
    await expect(readFiles([{ name: "formula.csv", bytes: Buffer.from("id,name\n1,=A1") }])).rejects.toThrow("import_formula_cell");
    await expect(readFiles([{ name: "large.csv", bytes: Buffer.alloc(25 * 1024 * 1024 + 1) }])).rejects.toThrow("import_files_too_large");
  });

  it("matches opening stock by external identifier and rejects a second allocation or conflicting code", async () => {
    const sheets = await readFiles([
      { name: "products.csv", bytes: Buffer.from("code,externalId,name,piecesPerUnit,purchasePrice\nP1,0009,قطعة,10,60") },
      { name: "stock.csv", bytes: Buffer.from("externalId,code,branch,quantity,looseQuantity\n0009,,أ,2,3\n0009,,أ,1,0\n0009,OTHER,أ,1,0") },
    ]);
    const result = buildImportPlan({
      sheets, mode: "migration", date: "2026-12-01", currency: "EGP", batchId: "test-batch", branchMapping: { "أ": "main" },
      mappings: [
        { sheetId: sheets[0].id, kind: "products", columns: { code: 0, externalId: 1, name: 2, piecesPerUnit: 3, purchasePrice: 4 } },
        { sheetId: sheets[1].id, kind: "stock", columns: { externalId: 0, code: 1, branch: 2, quantity: 3, looseQuantity: 4 } },
      ],
    }, existing, timestamp);
    expect(result.errors.map((row: { code: string }) => row.code)).toEqual(["duplicate_opening_balance", "conflicting_identifiers"]);
    expect(result.summary.stock).toEqual([{ code: "P1", quantity: 2, looseQuantity: 3, baseUnits: 23 }]);
    expect(result.summary.branches).toMatchObject([{ branchId: "main", stockValue: "138" }]);
    expect(result.summary.branchStock).toEqual([{ branchId: "main", code: "P1", quantity: 2, looseQuantity: 3, baseUnits: 23, openingUnitCost: 60 }]);
    expect(result.changes.stockMovements).toMatchObject([{ openingUnitCost: 60, referenceId: "test-batch" }]);
  });
});
