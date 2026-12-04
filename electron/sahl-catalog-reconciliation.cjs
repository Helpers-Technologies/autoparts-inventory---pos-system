"use strict";

const { buildCatalogRecord, catalogIdentityKey, catalogIdentityTokens } = require("./import-plan.cjs");
const { normalizeCustomerPhone } = require("./customer-phone.cjs");

const comparedFields = {
  products: ["name", "partNumber", "barcode", "category", "unit", "piecesPerUnit", "wholesalePrice", "retailPrice", "minStock", "sahlPrice3", "sahlPrice4"],
  customers: ["name", "phone", "address", "notes"],
};
const numericDefaults = { piecesPerUnit: 1, wholesalePrice: 0, retailPrice: 0, minStock: 0 };
const primary = token => token.startsWith("code:") || token.startsWith("externalId:");

function indexTokens(entries, getTokens) {
  const index = new Map();
  for (const entry of entries) {
    for (const token of getTokens(entry)) {
      const matches = index.get(token) ?? [];
      matches.push(entry);
      index.set(token, matches);
    }
  }
  return index;
}

function differences(kind, fields, source, destination) {
  return comparedFields[kind].flatMap(field => {
    if (!fields[field]) return [];
    const before = destination[field] ?? numericDefaults[field] ?? "";
    const after = source[field] ?? numericDefaults[field] ?? "";
    const normalize = field === "phone" ? normalizeCustomerPhone : value => String(value).trim().normalize("NFKC");
    return normalize(before) === normalize(after) ? [] : [{ field, before, after }];
  });
}

function reconcileSahlCatalog(pulled, state) {
  const review = { counts: { new: 0, unchanged: 0, changed: 0, conflict: 0 }, rows: [] };
  const sheets = [];
  const mappings = [];
  for (const binding of pulled.suggestedMappings) {
    const { kind } = binding;
    if (!Object.hasOwn(comparedFields, kind)) continue;
    const sheet = pulled.sheets.find(entry => entry.id === binding.sheetId);
    const rows = sheet.rows.slice(1).map(row => {
      const fields = Object.fromEntries(Object.entries(binding.columns).map(([field, index]) => [field, String(row.cells[index] ?? "").trim()]));
      const tokens = catalogIdentityTokens(kind, { ...fields, partNumber: fields.partNumber || fields.code });
      return { row, fields, tokens };
    });
    const incoming = indexTokens(rows, entry => entry.tokens);
    const local = indexTokens(state[kind], record => catalogIdentityTokens(kind, record));
    const additions = [];
    for (const { row, fields, tokens } of rows) {
      const localPrimary = new Set(tokens.filter(primary).flatMap(token => local.get(token) ?? []));
      const [destination] = localPrimary;
      const collision = tokens.some(token => (local.get(token) ?? []).some(record => record !== destination));
      const mismatchedId = destination && ["code", "externalId"].some(field =>
        fields[field] && destination[field] && catalogIdentityKey(fields[field]) !== catalogIdentityKey(destination[field]));
      const entry = { kind, sheet: sheet.name, row: row.number, code: fields.code, externalId: fields.externalId, name: fields.name, changes: [] };
      let status = "conflict";
      try {
        if (!fields.code) throw new Error("missing_code");
        const source = buildCatalogRecord(kind, fields, fields.code);
        if (tokens.some(token => primary(token) && incoming.get(token).length > 1)) throw new Error("duplicate_identity");
        if (localPrimary.size > 1 || mismatchedId || collision) throw new Error("conflicting_identifiers");
        if (destination?.archived) throw new Error("archived_destination");
        if (destination) {
          entry.changes = differences(kind, fields, source, destination);
          status = entry.changes.length ? "changed" : "unchanged";
        } else {
          if (tokens.some(token => incoming.get(token).length > 1)) throw new Error("duplicate_identity");
          status = "new";
          additions.push(row);
        }
      } catch (error) {
        entry.reason = error.message;
      }
      review.counts[status]++;
      review.rows.push({ ...entry, status });
    }
    if (additions.length) {
      const { openingUnitCost, ...columns } = binding.columns;
      sheets.push({ ...sheet, rows: [sheet.rows[0], ...additions] });
      mappings.push({ ...binding, columns });
    }
  }
  return { review, sheets, mappings };
}

module.exports = { reconcileSahlCatalog };
