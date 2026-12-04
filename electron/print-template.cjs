"use strict";

const printFields = Object.freeze(["logo", "partNumber", "notes", "footer"]);
const printColumns = Object.freeze(["product", "quantity", "price", "total"]);
const paperSizes = Object.freeze({
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
  dotMatrix: { widthMm: 210, heightMm: 279.4 },
  "80mm": { widthMm: 80 },
  "57mm": { widthMm: 57 },
});

function resolveInvoicePrintTemplate(settings, kind, snapshot) {
  const requested = snapshot?.[kind] ?? settings?.printTemplates?.[kind];
  const allowed = kind === "receipt" ? ["80mm", "57mm"] : ["A4", "A5", "dotMatrix"];
  const fallback = kind === "receipt" ? "80mm" : settings?.printPaperSize === "A5" ? "A5" : "A4";
  if (requested?.version !== 1 || !allowed.includes(requested.paper)) {
    return { version: 1, paper: fallback, ...paperSizes[fallback], fields: [...printFields], columns: [...printColumns] };
  }
  const paper = requested.paper;
  const fields = Array.isArray(requested.fields)
    ? [...new Set(requested.fields.filter(field => printFields.includes(field)))]
    : [...printFields];
  const input = requested.columns;
  const columns = Array.isArray(input) && input.length === printColumns.length && printColumns.every(column => input.includes(column))
    ? [...input] : [...printColumns];
  return { version: 1, paper, ...paperSizes[paper], fields, columns };
}

function snapshotPrintTemplates(settings) {
  const toSnapshot = ({ version, paper, fields, columns }) => ({ version, paper, fields, columns });
  return {
    invoice: toSnapshot(resolveInvoicePrintTemplate(settings, "invoice")),
    receipt: toSnapshot(resolveInvoicePrintTemplate(settings, "receipt")),
  };
}

module.exports = { printFields, printColumns, resolveInvoicePrintTemplate, snapshotPrintTemplates };
