"use strict";

const label = value =>
  String(value ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");

const matches = (row, expected) =>
  !!row && expected.every(([column, text]) => label(row.cells[column]) === label(text));

const TOTAL_ROW_MARKERS = new Set([
  "الاجمالي", "المجموع", "الاجماليات", "جمله", "total", "grand total", "subtotal", "sum",
]);

function isFooterTotalRow(cells) {
  const firstNonEmpty = cells.find(c => String(c ?? "").trim() !== "");
  if (!firstNonEmpty) return true;
  const norm = label(firstNonEmpty);
  return TOTAL_ROW_MARKERS.has(norm) || norm.startsWith("الاجمالي ") || norm.startsWith("المجموع ");
}

function findHeaderColumn(headers, aliases) {
  const normalizedAliases = aliases.map(label);
  for (let i = 0; i < headers.length; i++) {
    const h = label(headers[i]);
    if (normalizedAliases.includes(h)) return i;
  }
  return -1;
}

function normalizePhoneCell(raw) {
  const s = String(raw ?? "").trim();
  if (/^1[0125]\d{8}$/.test(s)) return "0" + s;
  return s;
}

function parseNumeric(raw) {
  const s = String(raw ?? "").trim().replace(/,/g, "");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function isSafePositiveInt(text) {
  return /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text));
}

function deriveBranchFromFileName(sheetName, fallbackBranch) {
  const clean = String(sheetName ?? "").replace(/\.xlsx$/i, "").replace(/\.csv$/i, "").trim();
  if (!clean || /^sheet\d*$/i.test(clean)) return fallbackBranch;
  return fallbackBranch;
}

/**
 * Prepares Excel/CSV sheets exported from SAHL (including real Sahl 17.03 FlexCel exports)
 * into normalized PartFlow migration sheets.
 *
 * Supported SAHL Excel reports:
 * 1. "الحسابات" -> customers + suppliers (+ optional dues when { extractDues: true })
 * 2. "البضاعة" / "الأصناف" -> products (+ automatic stock from "إجمالى الكمية" when no separate stock sheet is uploaded)
 * 3. "تقرير بضاعة مخزن" WITH "رقم الصنف" -> stock matched by externalId
 * 4. "تقرير بضاعة مخزن" WITHOUT "رقم الصنف" -> withheld & reported via reports.stockWithoutCodes
 * 5. Coded stock sheet (code + branch + qty) -> stock
 * 6. Cashbox sheet ("الخزائن" / "أرصدة الخزائن") -> cash
 */
function prepareSahlReports(sheets, options = {}) {
  const extractDues = options?.extractDues === true;
  const defaultBranch = String(options?.defaultBranch ?? "المخزن الرئيسي").trim() || "المخزن الرئيسي";

  const prepared = [];
  const deferredStockFromCatalog = [];
  let hasExplicitStockSheet = false;

  const reports = {
    accounts: 0,
    stockWithoutCodes: 0,
    unclassifiedAccounts: 0,
  };
  const extraRecognized = { products: 0, stock: 0, cash: 0, dues: 0 };

  for (const sheet of sheets) {
    const titleCell = label(sheet.rows[0]?.cells[0]);

    // 1. SAHL Accounts Report ("الحسابات") — dynamic header lookup supporting both legacy & Sahl 17.03 column orders
    if (
      titleCell === label("الحسابات") &&
      sheet.rows[1] &&
      sheet.rows[2] &&
      findHeaderColumn(sheet.rows[1].cells, ["رقم الحساب"]) >= 0 &&
      findHeaderColumn(sheet.rows[1].cells, ["اسم الحساب"]) >= 0 &&
      findHeaderColumn(sheet.rows[2].cells, ["طبيعة الحساب"]) >= 0
    ) {
      const subHeaders = sheet.rows[2].cells;
      const colAccNum = findHeaderColumn(sheet.rows[1].cells, ["رقم الحساب"]);
      const colAccName = findHeaderColumn(sheet.rows[1].cells, ["اسم الحساب"]);
      const colDebit = findHeaderColumn(subHeaders, ["عليه - مدين"]);
      const colCredit = findHeaderColumn(subHeaders, ["له - دائن"]);
      const colKind = findHeaderColumn(subHeaders, ["طبيعة الحساب"]);
      const colPhone = findHeaderColumn(subHeaders, ["موبايل", "تليفون", "هاتف"]);
      const colAddress = findHeaderColumn(subHeaders, ["عنوان", "العنوان"]);

      reports.accounts++;
      const customers = [];
      const suppliers = [];
      const dues = [];
      for (const row of sheet.rows.slice(3)) {
        if (isFooterTotalRow(row.cells)) continue;
        const kind = label(row.cells[colKind]);
        const accountNumber = String(row.cells[colAccNum] ?? "").trim();
        const accountName = String(row.cells[colAccName] ?? "").trim();
        if (!accountNumber && !accountName) continue;
        // Skip accidentally imported header-as-data row inside Sahl (e.g. name === "اسم الحساب")
        if (label(accountName) === label("اسم الحساب")) continue;
        const isCustomer = kind === label("عميل");
        const isSupplier = kind === label("مورد");
        if (!isCustomer && !isSupplier) {
          if (accountNumber) reports.unclassifiedAccounts++;
          continue;
        }
        const numericAccount = row.numericColumns?.includes(colAccNum);
        const safeAccount = !numericAccount || isSafePositiveInt(accountNumber);
        const rawPhone = colPhone >= 0 ? row.cells[colPhone] ?? "" : "";
        const normPhone = normalizePhoneCell(rawPhone);
        const numericPhone = colPhone >= 0 && row.numericColumns?.includes(colPhone) && normPhone === String(rawPhone).trim();
        const numericColumns = [
          ...(!safeAccount ? [0] : []),
          ...(numericPhone ? [2] : []),
        ];
        (isCustomer ? customers : suppliers).push({
          number: row.number,
          numericColumns,
          cells: [
            accountNumber,
            accountName,
            normPhone,
            colAddress >= 0 ? row.cells[colAddress] ?? "" : "",
          ],
        });

        if (extractDues && colDebit >= 0 && colCredit >= 0) {
          const debit = parseNumeric(row.cells[colDebit]);
          const credit = parseNumeric(row.cells[colCredit]);
          const net = isCustomer ? debit - credit : credit - debit;
          if (Math.abs(net) >= 0.005) {
            dues.push({
              number: row.number,
              numericColumns: [],
              cells: [isCustomer ? "customer" : "supplier", accountNumber, defaultBranch, String(Math.round(net * 10000) / 10000)],
            });
          }
        }
      }
      for (const [kind, name, rows] of [
        ["customers", "عملاء سهل", customers],
        ["suppliers", "موردو سهل", suppliers],
      ]) {
        if (rows.length) {
          prepared.push({
            id: sheet.id + ":" + kind,
            name,
            suggestedKind: kind,
            rows: [{ number: sheet.rows[2].number, numericColumns: [], cells: ["code", "name", "phone", "address"] }, ...rows],
          });
        }
      }
      if (extractDues && dues.length) {
        extraRecognized.dues++;
        prepared.push({
          id: sheet.id + ":dues",
          name: "ذمم سهل الافتتاحية",
          suggestedKind: "dues",
          rows: [{ number: sheet.rows[2].number, numericColumns: [], cells: ["partyType", "code", "branch", "amount"] }, ...dues],
        });
      }
      continue;
    }

    // 2a. SAHL Stock Report WITHOUT codes/IDs ("تقرير بضاعة مخزن" with col 1 = "اسم الصنف") -> withhold & warn
    if (
      titleCell === label("تقرير بضاعة مخزن") &&
      !label(sheet.rows[1]?.cells[0]) &&
      matches(sheet.rows[1], [
        [1, "اسم الصنف"], [2, "الكمية"], [3, "سعر الشراء"], [4, "إجمالي سعر الشراء"], [5, "سعر البيع"],
      ])
    ) {
      reports.stockWithoutCodes++;
      continue;
    }

    // 2b. Real Sahl 17.03 Stock Report WITH "رقم الصنف" ("تقرير بضاعة مخزن": col 1 = رقم الصنف, col 2 = اسم الصنف, col 3 = الكمية)
    if (
      titleCell === label("تقرير بضاعة مخزن") &&
      sheet.rows[1] &&
      findHeaderColumn(sheet.rows[1].cells, ["رقم الصنف"]) >= 0 &&
      findHeaderColumn(sheet.rows[1].cells, ["الكمية", "اجمالي الكمية"]) >= 0
    ) {
      const hdr = sheet.rows[1].cells;
      const colItemId = findHeaderColumn(hdr, ["رقم الصنف"]);
      const colItemName = findHeaderColumn(hdr, ["اسم الصنف"]);
      const colQty = findHeaderColumn(hdr, ["الكمية", "اجمالي الكمية"]);
      const colBranch = findHeaderColumn(hdr, ["المخزن", "اسم المخزن", "الفرع"]);
      const branchFallback = deriveBranchFromFileName(sheet.name, defaultBranch);

      const stockRows = [];
      for (const row of sheet.rows.slice(2)) {
        if (isFooterTotalRow(row.cells)) continue;
        const itemId = String(row.cells[colItemId] ?? "").trim();
        const itemName = colItemName >= 0 ? String(row.cells[colItemName] ?? "").trim() : "";
        // Sahl footer totals have empty itemId and empty itemName (only totals in qty/value columns)
        if (!itemId && !itemName) continue;
        if (!itemId) continue;
        const qtyRaw = String(row.cells[colQty] ?? "").trim() || "0";
        const br = colBranch >= 0 ? String(row.cells[colBranch] ?? "").trim() || branchFallback : branchFallback;
        stockRows.push({
          number: row.number,
          numericColumns: [],
          cells: [itemId, br, qtyRaw, "0"],
        });
      }
      if (stockRows.length) {
        hasExplicitStockSheet = true;
        extraRecognized.stock++;
        prepared.push({
          id: sheet.id + ":stock",
          name: "مخزون فروع سهل",
          suggestedKind: "stock",
          rows: [{ number: sheet.rows[1].number, numericColumns: [], cells: ["externalId", "branch", "quantity", "looseQuantity"] }, ...stockRows],
        });
        continue;
      }
    }

    // 3. SAHL Items / Goods Export ("البضاعة" / "الأصناف" / "قائمة الأصناف" / "تقرير الأصناف") or direct tabular headers
    const knownTitleHeaders = [
      label("البضاعة"),
      label("الاصناف"),
      label("قائمه الاصناف"),
      label("تقرير الاصناف"),
      label("بيانات الاصناف"),
      label("الخزائن"),
      label("ارصده الخزائن"),
    ];
    const headerRowIndex = knownTitleHeaders.includes(titleCell) && sheet.rows[1] ? 1 : 0;
    const headerRow = sheet.rows[headerRowIndex];

    if (headerRow) {
      const headers = headerRow.cells;
      const colItemId = findHeaderColumn(headers, ["رقم الصنف"]);
      const colCode = findHeaderColumn(headers, ["كود الصنف 1", "كود الصنف", "الكود", "كود 1", "code1"]);
      const colCode2 = findHeaderColumn(headers, ["كود الصنف 2", "كود اخر للصنف", "كود 2", "code2"]);
      const colName = findHeaderColumn(headers, ["اسم الصنف", "الصنف", "البيان"]);
      const colBranch = findHeaderColumn(headers, ["المخزن", "اسم المخزن", "الفرع", "store"]);
      const colQty = findHeaderColumn(headers, ["اجمالي الكمية", "الكمية", "الرصيد", "الكمية الحالية", "qty"]);
      const colPrice1 = findHeaderColumn(headers, ["سعر البيع", "سعر البيع 1", "سعر 1", "سعر التجزئة", "سعر قطاعي"]);

      // 3a. Coded Stock Report (code + branch + quantity, without price columns)
      if ((colCode >= 0 || colItemId >= 0) && colBranch >= 0 && colQty >= 0 && colPrice1 < 0) {
        const stockRows = [];
        for (const row of sheet.rows.slice(headerRowIndex + 1)) {
          if (isFooterTotalRow(row.cells)) continue;
          const code = colCode >= 0 ? String(row.cells[colCode] ?? "").trim() : "";
          const extId = colItemId >= 0 ? String(row.cells[colItemId] ?? "").trim() : "";
          const br = String(row.cells[colBranch] ?? "").trim();
          const qty = String(row.cells[colQty] ?? "").trim();
          if (!code && !extId) continue;
          stockRows.push({
            number: row.number,
            numericColumns: [],
            cells: [code, extId, br || defaultBranch, qty || "0", "0"],
          });
        }
        if (stockRows.length) {
          hasExplicitStockSheet = true;
          extraRecognized.stock++;
          prepared.push({
            id: sheet.id + ":stock",
            name: "مخزون فروع سهل",
            suggestedKind: "stock",
            rows: [{ number: headerRow.number, numericColumns: [], cells: ["code", "externalId", "branch", "quantity", "looseQuantity"] }, ...stockRows],
          });
          continue;
        }
      }

      // 3b. Real Sahl "البضاعة" / Items Catalog Report
      const colBarcode = findHeaderColumn(headers, ["الباركود", "باركود", "barcode"]);
      const colUnit = findHeaderColumn(headers, ["الوحدة", "وحدة", "وحدة الصنف"]);
      const colAvgCost = findHeaderColumn(headers, ["متوسط سعر الشراء", "متوسط التكلفة", "التكلفة", "التكلفه"]);
      const colLastCost = findHeaderColumn(headers, ["اخر سعر شراء", "سعر الشراء"]);
      const colWholesale = findHeaderColumn(headers, ["سعر الجملة", "سعر البيع 2", "سعر 2", "سعر جملة", "اقل سعر"]);
      const colPrice3 = findHeaderColumn(headers, ["سعر البيع 3", "سعر 3", "price3"]);
      const colPrice4 = findHeaderColumn(headers, ["سعر البيع 4", "سعر 4", "price4"]);
      const colCategory = findHeaderColumn(headers, ["التصنيف", "المجموعة", "الفئة", "تصنيف 1"]);
      const colMin = findHeaderColumn(headers, ["حد الطلب", "أدنى رصيد", "الحد الأدنى", "اقل كمية للصنف"]);

      if ((colCode >= 0 || colItemId >= 0) && colName >= 0 && (colPrice1 >= 0 || colAvgCost >= 0 || colLastCost >= 0 || colBarcode >= 0 || colUnit >= 0)) {
        const prodRows = [];
        const catalogStockRows = [];
        for (const row of sheet.rows.slice(headerRowIndex + 1)) {
          if (isFooterTotalRow(row.cells)) continue;
          const rawCode = colCode >= 0 ? String(row.cells[colCode] ?? "").trim() : "";
          const rawItemId = colItemId >= 0 ? String(row.cells[colItemId] ?? "").trim() : "";
          const name = String(row.cells[colName] ?? "").trim();
          // Skip Sahl's blank-label total footer row (e.g. ["","","","364",...])
          if (!name && !rawCode && !rawItemId) continue;

          const code = rawCode || (rawItemId ? `SAHL-${rawItemId}` : "");
          const partNumber = colCode2 >= 0 ? String(row.cells[colCode2] ?? "").trim() || code : code;
          const avgCost = colAvgCost >= 0 ? String(row.cells[colAvgCost] ?? "").trim() : "";
          const lastCost = colLastCost >= 0 ? String(row.cells[colLastCost] ?? "").trim() : "";
          const purchasePrice = lastCost || avgCost || "0";
          const openingUnitCost = avgCost || lastCost || "0";
          const retail = colPrice1 >= 0 ? String(row.cells[colPrice1] ?? "").trim() || "0" : "0";
          const wholesale = colWholesale >= 0 ? String(row.cells[colWholesale] ?? "").trim() || retail : retail;

          prodRows.push({
            number: row.number,
            numericColumns: [],
            cells: [
              code,
              rawItemId,
              partNumber,
              colBarcode >= 0 ? String(row.cells[colBarcode] ?? "").trim() : "",
              name,
              colCategory >= 0 ? String(row.cells[colCategory] ?? "").trim() || "عام" : "عام",
              colUnit >= 0 ? String(row.cells[colUnit] ?? "").trim() || "قطعة" : "قطعة",
              purchasePrice,
              openingUnitCost,
              wholesale,
              retail,
              colMin >= 0 ? String(row.cells[colMin] ?? "").trim() || "0" : "0",
              String(row.cells[colPrice3] ?? "").trim(),
              String(row.cells[colPrice4] ?? "").trim(),
            ],
          });

          if (colQty >= 0) {
            const qtyVal = parseNumeric(row.cells[colQty]);
            if (qtyVal !== 0) {
              catalogStockRows.push({
                number: row.number,
                numericColumns: [],
                cells: [code, rawItemId, defaultBranch, String(qtyVal), "0"],
              });
            }
          }
        }

        if (prodRows.length) {
          extraRecognized.products++;
          prepared.push({
            id: sheet.id + ":products",
            name: "أصناف سهل",
            suggestedKind: "products",
            rows: [
              {
                number: headerRow.number,
                numericColumns: [],
                cells: [
                  "code", "externalId", "partNumber", "barcode", "name", "category", "unit",
                  "purchasePrice", "openingUnitCost", "wholesalePrice", "retailPrice", "minStock", "sahlPrice3", "sahlPrice4",
                ],
              },
              ...prodRows,
            ],
          });
          if (catalogStockRows.length) {
            deferredStockFromCatalog.push({
              id: sheet.id + ":stock",
              name: "مخزون سهل (من قائمة البضاعة)",
              suggestedKind: "stock",
              rows: [
                { number: headerRow.number, numericColumns: [], cells: ["code", "externalId", "branch", "quantity", "looseQuantity"] },
                ...catalogStockRows,
              ],
            });
          }
          continue;
        }
      }

      // 3c. Cashbox balance sheet ("الخزائن" / "أرصدة الخزائن")
      const colCashName = findHeaderColumn(headers, ["الخزينة", "اسم الخزينة", "الصندوق", "الفرع"]);
      const colCashBal = findHeaderColumn(headers, ["الرصيد", "الرصيد الحالي", "المبلغ"]);
      if (
        (titleCell === label("الخزائن") || titleCell === label("ارصده الخزائن") || colCashName >= 0) &&
        colCashName >= 0 &&
        colCashBal >= 0 &&
        colCode < 0 &&
        colName < 0
      ) {
        const cashRows = [];
        for (const row of sheet.rows.slice(headerRowIndex + 1)) {
          if (isFooterTotalRow(row.cells)) continue;
          const br = String(row.cells[colCashName] ?? "").trim();
          const amt = String(row.cells[colCashBal] ?? "").trim();
          if (!br) continue;
          cashRows.push({ number: row.number, numericColumns: [], cells: [br, amt || "0"] });
        }
        if (cashRows.length) {
          extraRecognized.cash++;
          prepared.push({
            id: sheet.id + ":cash",
            name: "خزينة سهل الافتتاحية",
            suggestedKind: "cash",
            rows: [{ number: headerRow.number, numericColumns: [], cells: ["branch", "amount"] }, ...cashRows],
          });
          continue;
        }
      }
    }

    // Fallback: pass unrecognized sheet through for manual mapping
    prepared.push(sheet);
  }

  // Only emit stock derived from "البضاعة" if no dedicated warehouse stock report was uploaded in the same batch
  if (!hasExplicitStockSheet && deferredStockFromCatalog.length) {
    for (const s of deferredStockFromCatalog) {
      extraRecognized.stock++;
      prepared.push(s);
    }
  }

  return {
    sheets: prepared,
    reports:
      extraRecognized.products || extraRecognized.stock || extraRecognized.cash || extraRecognized.dues
        ? { ...reports, ...extraRecognized }
        : reports,
  };
}

const fs = require("node:fs");
const path = require("node:path");

/**
 * Safely discovers recent Excel files exported by SAHL (e.g. "*سهل*.xlsx", "*sahl*.xlsx")
 * in standard user folders (Downloads, Desktop, Documents) up to depth 2.
 * Skips Office temp lock files (~$*) and dummy demo folders.
 */
function findSahlExportFiles(searchRoots, { maxDepth = 2, maxFiles = 10 } = {}) {
  const found = [];
  const seenPaths = new Set();

  function scan(dir, depth) {
    if (!dir || depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < maxDepth && !/^(\.|node_modules|demo_import_for_sahl|output|tools|ghidra)/i.test(entry.name)) {
          scan(fullPath, depth + 1);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      if (entry.name.startsWith("~$") || !/\.xlsx$/i.test(entry.name)) continue;
      if (!/(سهل|sahl)/i.test(entry.name)) continue;
      if (/dummy|template|قالب/i.test(entry.name)) continue;
      const normKey = fullPath.toLowerCase();
      if (seenPaths.has(normKey)) continue;
      seenPaths.add(normKey);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > 0 && stat.size <= 25 * 1024 * 1024) {
          found.push({
            name: entry.name,
            path: fullPath,
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
            mtimeMs: stat.mtimeMs,
          });
        }
      } catch {
        // ignore unreadable files
      }
    }
  }

  for (const root of searchRoots) {
    scan(root, 0);
  }

  // Sort newest first and cap to maxFiles
  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return found.slice(0, maxFiles).map(({ name, path: filePath, size, modifiedAt }) => ({
    name,
    path: filePath,
    size,
    modifiedAt,
  }));
}

module.exports = { prepareSahlReports, findSahlExportFiles };
