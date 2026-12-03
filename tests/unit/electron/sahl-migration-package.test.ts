import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { buildXlsx } from "../../../src/lib/xlsx";

const require = createRequire(import.meta.url);
const { readFiles } = require("../../../electron/import-file-worker.cjs");
const { buildImportPlan } = require("../../../electron/import-plan.cjs");
const { prepareSahlReports, findSahlExportFiles } = require("../../../electron/sahl-import.cjs");
const {
  readOptionsIniHints,
  loadSahlReadProfile,
  normalizeSahlReadProfile,
  saveSahlReadProfile,
  buildSafeSelectQuery,
  transformSahlMysqlRowsToSheets,
} = require("../../../electron/sahl-mysql.cjs");
const { getSheetRowsPage, applyStagingEdits } = require("../../../electron/sahl-staging.cjs");

const timestamp = "2026-12-02T01:00:00Z";
const existing = {
  products: [],
  customers: [],
  suppliers: [],
  branches: [{ id: "main", name: "المخزن الرئيسي", isMain: true }],
};

describe("SAHL full migration package (MySQL + Smart Excel + Interactive Staging)", () => {
  it("reads only non-sensitive hints from Options.ini and blocks disallowed tables in SQL builder", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-sahl-ini-"));
    try {
      const ini = path.join(tmpDir, "Options.ini");
      fs.writeFileSync(
        ini,
        "[DB]\nHost=127.0.0.1\nPort=3307\nUser=sahl_ro\nPass=NeverReadMe\nName=sahl1\n",
        "utf8",
      );
      const hints = readOptionsIniHints(ini);
      expect(hints).toMatchObject({ found: true, host: "127.0.0.1", port: 3307, user: "sahl_ro", database: "sahl1" });
      expect("pass" in hints).toBe(false);
      expect("password" in hints).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    expect(() => buildSafeSelectQuery("users")).toThrow(/sahl_disallowed_table/);
    expect(() => buildSafeSelectQuery("options")).toThrow(/sahl_disallowed_table/);
    const sql = buildSafeSelectQuery("accounts");
    expect(sql).toMatch(/^SELECT /);
    expect(sql).not.toMatch(/pass|secret|key/i);
  });

  it("reuses a prepared local MySQL account only for the detected SAHL instance", () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pf-sahl-profile-"));
    try {
      const managed = path.join(folder, "SahlMySqlAccess-1234abcd");
      fs.mkdirSync(managed);
      fs.writeFileSync(path.join(managed, "client.ini"), [
        "[client]", "host=127.0.0.1", "port=3306", "protocol=TCP",
        "user=sahl_review_1234abcd", "password=test-credential", "database=sahl1",
      ].join("\r\n"));
      const profile = loadSahlReadProfile({ localAppData: folder, target: { host: "localhost" } });
      expect(profile).toEqual({
        host: "127.0.0.1", port: 3306, user: "sahl_review_1234abcd", password: "test-credential", database: "sahl1",
      });
      expect(loadSahlReadProfile({ localAppData: folder, target: { host: "localhost", port: 3307 } })).toBeNull();
      expect(loadSahlReadProfile({ localAppData: folder, target: { database: "sahl2" } })).toBeNull();
      expect(normalizeSahlReadProfile({ ...profile, user: "root" }, {})).toBeNull();
      expect(normalizeSahlReadProfile({ ...profile, host: "example.com" }, { host: "example.com" })).toBeNull();

      const file = path.join(folder, "sahl-read-profile");
      const newer = { ...profile, user: "support_reader", password: "saved-credential" };
      const ciphertext = Buffer.from("encrypted");
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (plaintext: string) => {
          expect(JSON.parse(plaintext)).toEqual(newer);
          return ciphertext;
        },
        decryptString: (encrypted: Buffer) => {
          expect(encrypted).toEqual(ciphertext);
          return JSON.stringify(newer);
        },
      };
      saveSahlReadProfile(file, safeStorage, newer);
      expect(fs.readFileSync(file)).toEqual(ciphertext);
      expect(loadSahlReadProfile({ file, safeStorage, localAppData: folder, target: {} })).toEqual(newer);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  it("transforms SAHL MySQL rows into all 6 migration sheets and plans cleanly after fixing negative stock", () => {
    const transformed = transformSahlMysqlRowsToSheets({
      stores: [{ id: 1, sn: 1, title: "المخزن الرئيسي", active: 1 }],
      units: [{ id: 1, sn: 1, unit: "قطعة" }],
      banks: [{ id: 1, sn: 1, cashbox_title: "الخزينة", active: 1 }],
      items: [
        {
          id: 10, title: "فلتر زيت أصلي", code1: "FLT-10", code2: "OEM-10", barcode: "62200010",
          price1: 250, price2: 200, category1: "فلاتر", category2: "محرك", unit: "قطعة",
          avg_cost: 150, last_cost: 155, reorder_qty: 5, dead: 0,
        },
        {
          id: 11, title: "تيل فرامل", code1: "", code2: "", barcode: "",
          price1: 500, price2: 420, category1: "فرامل", unit: "طقم",
          avg_cost: 300, last_cost: 300, reorder_qty: 2, dead: 0,
        },
        { id: 12, title: "صنف محذوف", code1: "DEAD-1", price1: 10, dead: 1 },
      ],
      items_units: [{ id: 1, item_id: 10, unit: "كرتونة", uqty1: 10, uqty2: 1 }],
      accounts: [
        { id: 100, title: "أحمد علي", code: "C-100", kind: "customer", balance_out: 1200, balance_in: 200, phone: "1012345678", address: "القاهرة", dead: 0 },
        { id: 200, title: "شركة النيل", code: "S-200", kind: "supplier", balance_out: 100, balance_in: 600, phone: "01199887766", address: "الجيزة", dead: 0 },
        { id: 300, title: "مصروفات عامة", code: "O-300", kind: "other", balance_out: 50, balance_in: 0, dead: 0 },
        { id: 400, title: "عميل محذوف", code: "C-400", kind: "customer", dead: 1 },
      ],
      stores_items: [
        { id: 1, store_id: 1, item_id: 10, qty: 12.5 },
        { id: 2, store_id: 1, item_id: 11, qty: -3 },
      ],
      money: [
        { pk: 1, cashbox_id: 1, cashbox_in: 5000, cashbox_out: 1250, is_liquid: 1 },
      ],
    });

    expect(transformed.diagnostics).toMatchObject({
      skippedDeadItems: 1,
      skippedDeadAccounts: 1,
      unclassifiedAccounts: 1,
      negativeStockRows: 1,
      counts: { products: 2, customers: 1, suppliers: 1, stock: 2, dues: 2, cash: 1 },
    });

    const branchMapping = { "المخزن الرئيسي": "main" };
    // First preview catches negative stock on item 11
    const firstPlan = buildImportPlan(
      {
        sheets: transformed.sheets,
        mode: "migration",
        date: "2026-12-02",
        currency: "EGP",
        batchId: "sahl-mysql-1",
        mappings: transformed.suggestedMappings,
        branchMapping,
      },
      existing,
      timestamp,
    );
    expect(firstPlan.errors).toEqual([{ sheet: "مخزون فروع سهل", row: 3, code: "invalid_number" }]);

    // Apply Quick Fix: zero_negative_stock
    const fix = applyStagingEdits(
      transformed.sheets,
      [{ type: "quickFix", action: "zero_negative_stock" }],
      firstPlan.errors,
      transformed.suggestedMappings,
    );
    expect(fix.modifiedCount).toBe(1);

    // Re-plan: zero errors, full accounting & inventory parity!
    const cleanPlan = buildImportPlan(
      {
        sheets: transformed.sheets,
        mode: "migration",
        date: "2026-12-02",
        currency: "EGP",
        batchId: "sahl-mysql-1",
        mappings: transformed.suggestedMappings,
        branchMapping,
      },
      existing,
      timestamp,
    );
    expect(cleanPlan.errors).toEqual([]);
    expect(cleanPlan.changes.products).toHaveLength(2);
    expect(cleanPlan.changes.customers[0]).toMatchObject({ code: "C-100", phone: "01012345678" });
    expect(cleanPlan.changes.suppliers[0]).toMatchObject({ code: "S-200" });
    expect(cleanPlan.changes.openingBalances).toHaveLength(2);
    expect(cleanPlan.changes.cashEntries[0]).toMatchObject({ amount: 3750 });
    expect(cleanPlan.summary.stock[0]).toMatchObject({ code: "FLT-10", quantity: 12, looseQuantity: 5, baseUnits: 125 });
  });

  it("excludes the copied accounts header from the direct import and opening dues", () => {
    const result = transformSahlMysqlRowsToSheets({
      accounts: [
        { id: 1, code: " كود الحساب ", title: "اسم الحساب", kind: "customer", balance_out: 999 },
        { id: 2, code: "C2", title: "عميل", kind: "customer", balance_out: 35 },
      ],
    });
    expect(result.diagnostics).toMatchObject({ skippedHeaderAccounts: 1, counts: { customers: 1, dues: 1 } });
    expect(result.sheets.find((sheet: { suggestedKind: string }) => sheet.suggestedKind === "customers").rows[1].cells[0]).toBe("C2");
    expect(result.sheets.find((sheet: { suggestedKind: string }) => sheet.suggestedKind === "dues").rows[1].cells[4]).toBe("35");
  });

  it("preserves all four direct SAHL price levels and distinguishes a zero tier from a missing one", () => {
    const source = transformSahlMysqlRowsToSheets({
      items: [
        { id: 1, title: "فلتر", code1: "T1", price1: "108.25", price2: "85.50", price3: "77.35", price4: "0" },
        { id: 2, title: "سير", code1: "T2", price1: "115", price2: "90", price4: "73.75" },
      ],
    });
    const plan = buildImportPlan({
      sheets: source.sheets, mappings: source.suggestedMappings, mode: "migration", date: "2026-12-02",
      currency: "EGP", batchId: "sahl-price-tiers",
    }, existing, timestamp);
    expect(plan.errors).toEqual([]);
    expect(plan.changes.products).toMatchObject([
      { code: "T1", retailPrice: 108.25, wholesalePrice: 85.5, sahlPrice3: 77.35, sahlPrice4: 0 },
      { code: "T2", retailPrice: 115, wholesalePrice: 90, sahlPrice4: 73.75 },
    ]);
    expect(plan.changes.products[1]).not.toHaveProperty("sahlPrice3");
  });

  it("merges opening quantities and loose units only for explicitly combined SAHL warehouses", () => {
    const source = transformSahlMysqlRowsToSheets({
      stores: [{ id: 1, title: "Main source" }, { id: 2, title: "Overflow" }],
      items: [{ id: 21, code1: "ITEM-21", title: "Missing cost" }],
      items_units: [{ item_id: 21, uqty1: 10, uqty2: 1 }],
      stores_items: [{ store_id: 1, item_id: 21, qty: 7.8 }, { store_id: 2, item_id: 21, qty: 5.7 }],
    });
    const options = {
      sheets: source.sheets, mappings: source.suggestedMappings, mode: "migration", date: "2026-12-02",
      currency: "EGP", batchId: "merged-sahl-stock", branchMapping: { "Main source": "main", Overflow: "main" },
    };
    const unconfirmed = buildImportPlan(options, existing, timestamp);
    expect(unconfirmed.errors).toEqual([{ sheet: "مخزون فروع سهل", row: 3, code: "stock_merge_confirmation_required" }]);

    const plan = buildImportPlan({ ...options, mergeSahlOpeningStock: true }, existing, timestamp);
    expect(plan.errors).toEqual([]);
    expect(plan.changes.branchStocks).toHaveLength(1);
    expect(plan.changes.stockMovements).toHaveLength(1);
    expect(plan.summary.stock).toEqual([{ code: "ITEM-21", quantity: 13, looseQuantity: 5, baseUnits: 135 }]);
    expect(plan.summary.branchStock).toEqual([{
      branchId: "main", code: "ITEM-21", quantity: 13, looseQuantity: 5, baseUnits: 135, openingUnitCost: 0,
      sources: [{ label: "Main source", baseUnits: 78 }, { label: "Overflow", baseUnits: 57 }],
    }]);
    expect(plan.summary.zeroCostStock).toEqual([{ branchId: "main", code: "ITEM-21", baseUnits: 135 }]);
  });

  it("keeps the unresolved opening stock rows when applying either automatic deletion fix", () => {
    const source = transformSahlMysqlRowsToSheets({
      stores: [{ id: 1, title: "Main source" }, { id: 2, title: "Overflow" }],
      items: [{ id: 21, code1: "ITEM-21", title: "Stock" }],
      stores_items: [{ store_id: 1, item_id: 21, qty: 7 }, { store_id: 2, item_id: 21, qty: 5 }],
    });
    const plan = buildImportPlan({
      sheets: source.sheets, mappings: source.suggestedMappings, mode: "migration", date: "2026-12-02",
      currency: "EGP", batchId: "unresolved-sahl-stock", branchMapping: { "Main source": "main", Overflow: "main" },
    }, existing, timestamp);
    for (const action of ["remove_duplicate_rows", "remove_error_rows"]) {
      const result = applyStagingEdits(source.sheets, [{ type: "quickFix", action }], plan.errors, source.suggestedMappings);
      expect(result.deletedCount).toBe(0);
    }
    const stock = source.sheets.find((sheet: { suggestedKind: string }) => sheet.suggestedKind === "stock");
    expect(stock.rows.slice(1).map((row: { cells: string[] }) => row.cells[3])).toEqual(["7", "5"]);
  });

  it("retains decimal quantities exactly and blocks a repeated row from the same source warehouse", () => {
    const plan = (rows: { store_id: number; item_id: number; qty: number }[]) => {
      const source = transformSahlMysqlRowsToSheets({
        stores: [{ id: 1, title: "Main source" }, { id: 2, title: "Main source" }],
        items: [{ id: 21, code1: "ITEM-21", title: "Bulk stock", avg_cost: 40 }],
        stores_items: rows,
      });
      return buildImportPlan({
        sheets: source.sheets, mappings: source.suggestedMappings, mode: "migration", date: "2026-12-02",
        currency: "EGP", batchId: "test-sahl-stock", mergeSahlOpeningStock: true,
        branchMapping: { "Main source": "main", "Main source (2)": "main" },
      }, existing, timestamp);
    };
    const main = { store_id: 1, item_id: 21, qty: 0.1 };
    const merged = plan([main, { ...main, store_id: 2, qty: 0.2 }]);
    expect(merged.errors).toEqual([]);
    expect(merged.summary.branches[0].stockValue).toBe("12");
    expect(merged.summary.branchStock[0]).toMatchObject({ quantity: 0.3, baseUnits: 0.3 });
    const duplicate = plan([main, main]);
    expect(duplicate.errors).toEqual([{ sheet: "مخزون فروع سهل", row: 3, code: "duplicate_opening_balance" }]);
  });

  it("auto-recognizes SAHL Items, Coded Stock, Cash, and optional Dues from Excel exports while skipping total rows", async () => {
    const source = await readFiles(
      {
        files: [
          {
            name: "sahl-reports.xlsx",
            bytes: buildXlsx([
              {
                name: "الاصناف",
                headers: ["الأصناف"],
                rows: [
                  ["كود الصنف", "اسم الصنف", "الباركود", "الوحدة", "متوسط التكلفة", "سعر البيع", "سعر الجملة"],
                  ["P-01", "فلتر هواء", "622111", "قطعة", "80", "120", "105"],
                  ["الإجمالي", "", "", "", "80", "120", "105"],
                ],
              },
              {
                name: "مخزون",
                headers: ["كود الصنف", "المخزن", "الكمية"],
                rows: [
                  ["P-01", "المخزن الرئيسي", "15"],
                  ["المجموع", "", "15"],
                ],
              },
              {
                name: "الحسابات",
                headers: ["الحسابات"],
                rows: [
                  ["", "رقم الحساب", "اسم الحساب", "الرصيد الحالى", "الرصيد الحالى", "شيكات وأقساط", "شيكات وأقساط"],
                  ["", "رقم الحساب", "اسم الحساب", "عليه - مدين", "له - دائن", "عليه - مدين", "له - دائن", "طبيعة الحساب", "", "", "كود الحساب", "موبايل", "عنوان"],
                  [1, 501, "عميل ورشة", 450, 50, 0, 0, "عميل", "", "", "", "1099887766", "المعادي"],
                  ["الإجمالي", "", "", 450, 50],
                ],
              },
              {
                name: "الخزائن",
                headers: ["الخزينة", "الرصيد الحالي"],
                rows: [["المخزن الرئيسي", "2500"]],
              },
            ]),
          },
        ],
        options: { allowCachedFormulaValues: true },
      },
    );

    const prepared = prepareSahlReports(source, { extractDues: true, defaultBranch: "المخزن الرئيسي" });
    expect(prepared.sheets.map((s: { suggestedKind: string }) => s.suggestedKind)).toEqual([
      "products",
      "stock",
      "customers",
      "dues",
      "cash",
    ]);
    // Footer total rows were stripped cleanly
    expect(prepared.sheets[0].rows).toHaveLength(2);
    expect(prepared.sheets[1].rows).toHaveLength(2);
    expect(prepared.sheets[2].rows).toHaveLength(2);
    expect(prepared.sheets[2].rows[1].cells[2]).toBe("01099887766");
    expect(prepared.sheets[3].rows[1].cells).toEqual(["customer", "501", "المخزن الرئيسي", "400"]);
  });

  it("matches exact Sahl 17.03 exported 'البضاعة' and 'تقرير بضاعة مخزن' workbooks with zero errors", async () => {
    const source = await readFiles({
      files: [
        {
          name: "بضاعة - سهل.xlsx",
          bytes: buildXlsx([
            {
              name: "Sheet1",
              headers: ["البضاعة"],
              rows: [
                ["", "رقم الصنف", "اسم الصنف", "إجمالى الكمية", "الوحدة", "سعر البيع", "متوسط سعر الشراء", "آخر سعر شراء", "باركود", "كود الصنف 1", "التصنيف"],
                [1, 1, "فلتر زيت محرك", 35, "قطعة", 220, 145, 145, "6221000010011", "AP-1001", "فلاتر"],
                ["", "", "", 35, "", "", "", "", "", "", ""],
              ],
            },
          ]),
        },
        {
          name: "تقرير بضاعة المخزن - سهل.xlsx",
          bytes: buildXlsx([
            {
              name: "Sheet1",
              headers: ["تقرير بضاعة مخزن"],
              rows: [
                ["", "رقم الصنف", "اسم الصنف", "الكمية", "الوحدة", "سعر الشراء", "إجمالى سعر الشراء", "سعر البيع", "إجمالى سعر البيع", "أرباح سعر البيع"],
                [1, 1, "فلتر زيت محرك", 35, "قطعة", 145, 5075, 220, 7700, 2625],
                ["", "", "", 35, "", "", 5075, "", 7700, 2625],
              ],
            },
          ]),
        },
      ],
      options: { allowCachedFormulaValues: true },
    });

    const prepared = prepareSahlReports(source, { defaultBranch: "المخزن الرئيسي" });
    expect(prepared.sheets.map((s: { suggestedKind: string }) => s.suggestedKind)).toEqual(["products", "stock"]);
    const plan = buildImportPlan(
      {
        sheets: prepared.sheets,
        mode: "migration",
        date: "2026-12-02",
        currency: "EGP",
        batchId: "sahl-1703-live",
        branchMapping: { "المخزن الرئيسي": "main" },
        mappings: prepared.sheets.map((s: { id: string; suggestedKind: string; rows: { cells: string[] }[] }) => ({
          sheetId: s.id,
          kind: s.suggestedKind,
          columns: Object.fromEntries(s.rows[0].cells.map((c: string, i: number) => [c, i])),
        })),
      },
      existing,
      timestamp,
    );
    expect(plan.errors).toEqual([]);
    expect(plan.changes.products[0]).toMatchObject({ code: "AP-1001", externalId: "1", avgCost: 145, retailPrice: 220 });
    expect(plan.summary.branches[0]).toMatchObject({ stockLines: 1, stockValue: "5075" });
  });

  it("parses Sahl 17.03 'الحسابات' shifted columns (9/10/11), skips accidental header & blank-label totals, and extracts dues", async () => {
    const source = await readFiles({
      files: [
        {
          name: "الحسابات - سهل .xlsx",
          bytes: buildXlsx([
            {
              name: "Sheet1",
              headers: ["الحسابات"],
              rows: [
                ["", "رقم الحساب", "اسم الحساب", "الرصيد الحالى", "", "شيكات وأقساط", "", "", "", "", "", ""],
                ["", "", "", "عليه - مدين", "له - دائن", "عليه - مدين", "له - دائن", "طبيعة الحساب", "التصنيف", "كود الحساب", "موبايل", "عنوان"],
                [1, 200, "اسم الحساب", 0, 0, 0, 0, "عميل", "", "كود الحساب", "موبايل", "العنوان"],
                [2, 201, "ورشة الأمل", 4250, 0, 0, 0, "عميل", "", "C-101", "1012345671", "الحرفيين - القاهرة"],
                [3, 202, "الشركة المصرية", 0, 18500, 0, 0, "مورد", "", "S-201", "01099887701", "التوفيقية"],
                ["", "", "", 4250, 18500, 0, 0, "", "", "", "", ""],
              ],
            },
          ]),
        },
      ],
      options: { allowCachedFormulaValues: true },
    });

    const prepared = prepareSahlReports(source, { extractDues: true, defaultBranch: "المخزن الرئيسي" });
    expect(prepared.sheets.map((s: { suggestedKind: string }) => s.suggestedKind)).toEqual([
      "customers",
      "suppliers",
      "dues",
    ]);
    // Accidental "اسم الحساب" row and blank-label totals row are both skipped
    expect(prepared.sheets[0].rows).toHaveLength(2);
    expect(prepared.sheets[0].rows[1].cells).toEqual(["201", "ورشة الأمل", "01012345671", "الحرفيين - القاهرة"]);
    expect(prepared.sheets[1].rows).toHaveLength(2);
    expect(prepared.sheets[1].rows[1].cells).toEqual(["202", "الشركة المصرية", "01099887701", "التوفيقية"]);
    expect(prepared.sheets[2].rows.slice(1).map((r: { cells: string[] }) => r.cells)).toEqual([
      ["customer", "201", "المخزن الرئيسي", "4250"],
      ["supplier", "202", "المخزن الرئيسي", "18500"],
    ]);
  });

  it("discovers recent SAHL Excel exports while ignoring temp lock files, templates, and demo folders", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-sahl-discover-"));
    try {
      const subDir = path.join(tmpDir, "sahl");
      const demoDir = path.join(tmpDir, "demo_import_for_sahl");
      fs.mkdirSync(subDir, { recursive: true });
      fs.mkdirSync(demoDir, { recursive: true });

      fs.writeFileSync(path.join(subDir, "بضاعة - سهل.xlsx"), "real-1");
      fs.writeFileSync(path.join(subDir, "الحسابات - سهل .xlsx"), "real-2");
      fs.writeFileSync(path.join(subDir, "~$بضاعة - سهل.xlsx"), "lock");
      fs.writeFileSync(path.join(subDir, "sahl_dummy_items.xlsx"), "dummy");
      fs.writeFileSync(path.join(subDir, "قالب-سهل.xlsx"), "template");
      fs.writeFileSync(path.join(subDir, "unrelated.xlsx"), "other");
      fs.writeFileSync(path.join(demoDir, "بضاعة - سهل.xlsx"), "in-demo");

      const found = findSahlExportFiles([tmpDir]);
      expect(found.map((f: { name: string }) => f.name).sort()).toEqual([
        "الحسابات - سهل .xlsx",
        "بضاعة - سهل.xlsx",
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("supports inline cell edit, formula guard, row delete, pagination, and missing-code quick fix", () => {
    const sheets = [
      {
        id: "s1",
        name: "أصناف سهل",
        suggestedKind: "products",
        rows: [
          { number: 1, numericColumns: [], cells: ["code", "name", "retailPrice"] },
          { number: 2, numericColumns: [0], cells: ["", "صنف بدون كود", "100"] },
          { number: 3, numericColumns: [], cells: ["P-2", "صنف مكرر", "200"] },
          { number: 4, numericColumns: [], cells: ["P-2", "صنف مكرر 2", "250"] },
        ],
      },
    ];
    const mappings = [{ sheetId: "s1", kind: "products", columns: { code: 0, name: 1, retailPrice: 2 } }];

    // Formula injection via inline edit is blocked
    expect(() =>
      applyStagingEdits(sheets, [{ type: "updateCell", sheetId: "s1", rowNumber: 2, colIndex: 1, value: "=CMD|x" }], [], mappings),
    ).toThrow("import_formula_cell");

    // Generate missing codes
    const gen = applyStagingEdits(sheets, [{ type: "quickFix", action: "generate_missing_codes" }], [], mappings);
    expect(gen.modifiedCount).toBe(1);
    expect(sheets[0].rows[1].cells[0]).toBe("SAHL-P-0001");

    // Inline cell edit
    applyStagingEdits(sheets, [{ type: "updateCell", sheetId: "s1", rowNumber: 2, colIndex: 1, value: "صنف معدّل" }], [], mappings);
    expect(sheets[0].rows[1].cells[1]).toBe("صنف معدّل");

    // Remove duplicate row via quick fix
    const dup = applyStagingEdits(
      sheets,
      [{ type: "quickFix", action: "remove_duplicate_rows" }],
      [{ sheet: "أصناف سهل", row: 4, code: "duplicate_identity" }],
      mappings,
    );
    expect(dup.deletedCount).toBe(1);

    // Paged inspection
    const page = getSheetRowsPage(sheets, { sheetId: "s1", offset: 0, limit: 10 });
    expect(page.totalRows).toBe(2);
    expect(page.rows.map((r: { number: number }) => r.number)).toEqual([2, 3]);
  });
});
