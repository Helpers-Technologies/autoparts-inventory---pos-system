"use strict";

/**
 * Pure staging sheet inspection, inline editing, row deletion, and bulk quick-fix helpers
 * for the interactive PartFlow migration review table.
 */

const key = value => String(value ?? "").trim().normalize("NFKC").toLowerCase();

function getSheetRowsPage(sheets, { sheetId, offset = 0, limit = 100, onlyErrorRows = false, errorRowNumbers = [] }) {
  const sheet = sheets.find(s => s.id === sheetId);
  if (!sheet) throw new Error("import_invalid_plan");

  const headers = sheet.rows[0]?.cells ?? [];
  const dataRows = sheet.rows.slice(1);
  const errorSet = new Set(errorRowNumbers);
  const filtered = onlyErrorRows ? dataRows.filter(row => errorSet.has(row.number)) : dataRows;

  const safeOffset = Math.max(0, Number.isSafeInteger(offset) ? offset : 0);
  const safeLimit = Math.min(250, Math.max(1, Number.isSafeInteger(limit) ? limit : 100));
  const slice = filtered.slice(safeOffset, safeOffset + safeLimit);

  return {
    sheetId: sheet.id,
    name: sheet.name,
    headers,
    totalRows: dataRows.length,
    filteredTotal: filtered.length,
    offset: safeOffset,
    limit: safeLimit,
    rows: slice.map(row => ({
      number: row.number,
      cells: [...row.cells],
      numericColumns: [...(row.numericColumns ?? [])],
    })),
  };
}

function applyStagingEdits(sheets, operations, previewErrors = [], mappings = []) {
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > 500) {
    throw new Error("import_invalid_plan");
  }

  let modifiedCount = 0;
  let deletedCount = 0;
  const stockSheets = new Set(sheets.filter(sheet =>
    sheet.suggestedKind === "stock" || mappings.some(mapping => mapping.sheetId === sheet.id && mapping.kind === "stock"),
  ).map(sheet => sheet.name));
  const stockCollision = error => stockSheets.has(error.sheet) &&
    ["duplicate_opening_balance", "stock_merge_confirmation_required"].includes(error.code);

  for (const op of operations) {
    if (!op || typeof op.type !== "string") throw new Error("import_invalid_plan");

    if (op.type === "updateCell") {
      const sheet = sheets.find(s => s.id === op.sheetId);
      if (!sheet) throw new Error("import_invalid_plan");
      const headerLen = sheet.rows[0]?.cells?.length ?? 0;
      if (!Number.isSafeInteger(op.colIndex) || op.colIndex < 0 || op.colIndex >= headerLen) {
        throw new Error("import_invalid_plan");
      }
      const row = sheet.rows.slice(1).find(r => r.number === op.rowNumber);
      if (!row) continue;
      const nextVal = String(op.value ?? "").trim();
      // Guard against formula injection via manual edit
      if (/^\s*[=@]/.test(nextVal)) throw new Error("import_formula_cell");
      while (row.cells.length < headerLen) row.cells.push("");
      row.cells[op.colIndex] = nextVal;
      if (Array.isArray(row.numericColumns)) {
        row.numericColumns = row.numericColumns.filter(c => c !== op.colIndex);
      }
      modifiedCount++;
    } else if (op.type === "deleteRow") {
      const sheet = sheets.find(s => s.id === op.sheetId);
      if (!sheet) throw new Error("import_invalid_plan");
      const idx = sheet.rows.findIndex((r, i) => i > 0 && r.number === op.rowNumber);
      if (idx > 0) {
        sheet.rows.splice(idx, 1);
        deletedCount++;
      }
    } else if (op.type === "quickFix") {
      const targetSheets = op.sheetId ? sheets.filter(s => s.id === op.sheetId) : sheets;

      if (op.action === "convert_numeric_ids_to_text") {
        for (const sheet of targetSheets) {
          const mapping = mappings.find(m => m.sheetId === sheet.id);
          const idCols = new Set();
          if (mapping) {
            for (const f of ["code", "externalId", "partNumber", "barcode", "phone", "oemNumbers"]) {
              if (Number.isInteger(mapping.columns?.[f])) idCols.add(mapping.columns[f]);
            }
          }
          for (const row of sheet.rows.slice(1)) {
            if (!Array.isArray(row.numericColumns) || !row.numericColumns.length) continue;
            const before = row.numericColumns.length;
            row.numericColumns = idCols.size
              ? row.numericColumns.filter(c => !idCols.has(c))
              : [];
            if (row.numericColumns.length !== before) {
              // Fix 10-digit Egyptian mobile missing leading zero on phone column
              if (mapping && Number.isInteger(mapping.columns?.phone)) {
                const pi = mapping.columns.phone;
                const pv = String(row.cells[pi] ?? "").trim();
                if (/^1[0125]\d{8}$/.test(pv)) row.cells[pi] = "0" + pv;
              }
              modifiedCount++;
            }
          }
        }
      } else if (op.action === "generate_missing_codes") {
        let seq = 1;
        for (const sheet of targetSheets) {
          const mapping = mappings.find(m => m.sheetId === sheet.id);
          if (!mapping || !Number.isInteger(mapping.columns?.code)) continue;
          const codeCol = mapping.columns.code;
          const prefix =
            mapping.kind === "products" ? "SAHL-P" : mapping.kind === "customers" ? "SAHL-C" : "SAHL-S";
          const used = new Set(sheet.rows.slice(1).map(r => key(r.cells[codeCol])).filter(Boolean));
          for (const row of sheet.rows.slice(1)) {
            if (!String(row.cells[codeCol] ?? "").trim()) {
              let nextCode;
              do {
                nextCode = `${prefix}-${String(seq++).padStart(4, "0")}`;
              } while (used.has(key(nextCode)));
              used.add(key(nextCode));
              row.cells[codeCol] = nextCode;
              if (Array.isArray(row.numericColumns)) {
                row.numericColumns = row.numericColumns.filter(c => c !== codeCol);
              }
              modifiedCount++;
            }
          }
        }
      } else if (op.action === "zero_negative_stock") {
        for (const sheet of targetSheets) {
          const mapping = mappings.find(m => m.sheetId === sheet.id);
          if (!mapping || mapping.kind !== "stock" || !Number.isInteger(mapping.columns?.quantity)) continue;
          const qCol = mapping.columns.quantity;
          for (const row of sheet.rows.slice(1)) {
            const val = Number(String(row.cells[qCol] ?? "").trim());
            if (Number.isFinite(val) && val < 0) {
              row.cells[qCol] = "0";
              modifiedCount++;
            }
          }
        }
      } else if (op.action === "remove_duplicate_rows") {
        const dupeBySheet = new Map();
        for (const err of previewErrors) {
          if (stockCollision(err)) continue;
          if (err.code === "duplicate_identity" || err.code === "duplicate_opening_balance") {
            let set = dupeBySheet.get(err.sheet);
            if (!set) {
              set = new Set();
              dupeBySheet.set(err.sheet, set);
            }
            set.add(err.row);
          }
        }
        for (const sheet of targetSheets) {
          const toDelete = dupeBySheet.get(sheet.name);
          if (!toDelete || !toDelete.size) continue;
          const header = sheet.rows[0];
          const kept = [header];
          for (const row of sheet.rows.slice(1)) {
            if (toDelete.has(row.number)) deletedCount++;
            else kept.push(row);
          }
          sheet.rows = kept;
        }
      } else if (op.action === "remove_error_rows") {
        const errBySheet = new Map();
        for (const err of previewErrors) {
          if (stockCollision(err)) continue;
          let set = errBySheet.get(err.sheet);
          if (!set) {
            set = new Set();
            errBySheet.set(err.sheet, set);
          }
          set.add(err.row);
        }
        for (const sheet of targetSheets) {
          const toDelete = errBySheet.get(sheet.name);
          if (!toDelete || !toDelete.size) continue;
          const header = sheet.rows[0];
          const kept = [header];
          for (const row of sheet.rows.slice(1)) {
            if (toDelete.has(row.number)) deletedCount++;
            else kept.push(row);
          }
          sheet.rows = kept;
        }
      } else {
        throw new Error("import_invalid_plan");
      }
    } else {
      throw new Error("import_invalid_plan");
    }
  }

  return { modifiedCount, deletedCount };
}

module.exports = {
  getSheetRowsPage,
  applyStagingEdits,
};
