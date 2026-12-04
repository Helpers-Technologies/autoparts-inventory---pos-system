"use strict";

const { buildCatalogRecord, catalogIdentityKey, catalogIdentityTokens } = require("./import-plan.cjs");
const { normalizeCustomerPhone } = require("./customer-phone.cjs");

const comparedFields = {
  products: ["name", "partNumber", "barcode", "category", "unit", "piecesPerUnit", "wholesalePrice", "retailPrice", "minStock", "sahlPrice3", "sahlPrice4"],
  customers: ["name", "phone", "address", "notes"],
  suppliers: ["name", "phone", "address", "notes"],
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

function normalizeFieldValue(field, value) {
  if (field === "phone") return normalizeCustomerPhone(value);
  return String(value ?? "").trim().normalize("NFKC");
}

function differences(kind, fields, source, destination) {
  return comparedFields[kind].flatMap(field => {
    if (!fields[field]) return [];
    const before = destination[field] ?? numericDefaults[field] ?? "";
    const after = source[field] ?? numericDefaults[field] ?? "";
    return normalizeFieldValue(field, before) === normalizeFieldValue(field, after) ? [] : [{ field, before, after }];
  });
}

function reconcileSahlCatalog(pulled, state) {
  const review = { counts: { new: 0, unchanged: 0, changed: 0, conflict: 0 }, rows: [] };
  const sheets = [];
  const mappings = [];
  const updates = [];
  for (const binding of pulled.suggestedMappings) {
    const { kind } = binding;
    if (!Object.hasOwn(comparedFields, kind)) continue;
    const sheet = pulled.sheets.find(entry => entry.id === binding.sheetId);
    if (!sheet) continue;
    const rows = sheet.rows.slice(1).map(row => {
      const fields = Object.fromEntries(Object.entries(binding.columns).map(([field, index]) => [field, String(row.cells[index] ?? "").trim()]));
      let effectiveRow = row;
      if (kind === "products" && !fields.code && fields.externalId) {
        fields.code = `SAHL-${fields.externalId}`;
        const codeIndex = binding.columns.code;
        if (Number.isInteger(codeIndex) && codeIndex >= 0) {
          const nextCells = [...row.cells];
          nextCells[codeIndex] = fields.code;
          effectiveRow = { ...row, cells: nextCells };
        }
      }
      const tokens = catalogIdentityTokens(kind, { ...fields, partNumber: fields.partNumber || fields.code });
      return { row: effectiveRow, fields, tokens };
    });
    const incoming = indexTokens(rows, entry => entry.tokens);
    const local = indexTokens(state[kind] ?? [], record => catalogIdentityTokens(kind, record));
    const additions = [];
    for (const { row, fields, tokens } of rows) {
      const localPrimary = new Set(tokens.filter(primary).flatMap(token => local.get(token) ?? []));
      const [destination] = localPrimary;
      const collision = tokens.some(token => (local.get(token) ?? []).some(record => record !== destination));
      const mismatchedId = destination && ["code", "externalId"].some(field =>
        fields[field] && destination[field] && catalogIdentityKey(fields[field]) !== catalogIdentityKey(destination[field]));
      const rowKey = `${kind}:${row.number}`;
      const entry = {
        key: rowKey,
        kind,
        sheet: sheet.name,
        row: row.number,
        code: fields.code,
        externalId: fields.externalId,
        name: fields.name,
        changes: [],
      };
      let status = "conflict";
      try {
        if (!fields.code) throw new Error("missing_code");
        const source = buildCatalogRecord(kind, fields, fields.code);
        if (tokens.some(token => primary(token) && incoming.get(token).length > 1)) throw new Error("duplicate_identity");
        if (localPrimary.size > 1 || mismatchedId || collision) throw new Error("conflicting_identifiers");
        if (destination?.archived) throw new Error("archived_destination");
        if (destination) {
          entry.destinationId = destination.id;
          entry.changes = differences(kind, fields, source, destination);
          if (entry.changes.length) {
            status = "changed";
            const patch = Object.fromEntries(entry.changes.map(c => [c.field, c.after]));
            const expectedBefore = Object.fromEntries(entry.changes.map(c => [c.field, c.before]));
            updates.push({
              key: rowKey,
              kind,
              destinationId: destination.id,
              code: fields.code,
              name: fields.name,
              patch,
              expectedBefore,
            });
          } else {
            status = "unchanged";
          }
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
      const { openingUnitCost: _ignoredCost, ...columns } = binding.columns;
      void _ignoredCost;
      sheets.push({ ...sheet, rows: [sheet.rows[0], ...additions] });
      mappings.push({ ...binding, columns });
    }
  }
  return { review, sheets, mappings, updates };
}

/**
 * Validates and builds a deterministic patch set for explicitly approved `changed` rows.
 * Never alters stock quantities, average cost, purchasePrice, archived flag, or record identity.
 */
function buildCatalogUpdatePlan(availableUpdates, selectedKeys, state, timestamp = new Date().toISOString(), additionsByKind = {}) {
  const uniqueKeys = [...new Set((selectedKeys ?? []).map(k => String(k ?? "").trim()).filter(Boolean))];
  const updatesByKind = { products: [], customers: [], suppliers: [] };
  const updatedCounts = { products: 0, customers: 0, suppliers: 0 };
  if (!uniqueKeys.length) {
    return { updatesByKind, updatedCounts, totalUpdated: 0 };
  }

  const byKey = new Map((availableUpdates ?? []).map(u => [u.key, u]));
  const selectedByKind = { products: new Map(), customers: new Map(), suppliers: new Map() };

  for (const rowKey of uniqueKeys) {
    const spec = byKey.get(rowKey);
    if (!spec || !Object.hasOwn(comparedFields, spec.kind)) {
      throw new Error("import_invalid_plan");
    }
    if (selectedByKind[spec.kind].has(spec.destinationId)) {
      throw new Error("duplicate_identity");
    }
    const existing = (state[spec.kind] ?? []).find(r => r.id === spec.destinationId);
    if (!existing) throw new Error("import_preview_stale");
    if (existing.archived) throw new Error("archived_destination");

    // Verify none of the compared fields drifted in PartFlow since reconciliation preview
    for (const [field, expected] of Object.entries(spec.expectedBefore)) {
      const current = existing[field] ?? numericDefaults[field] ?? "";
      if (normalizeFieldValue(field, current) !== normalizeFieldValue(field, expected)) {
        throw new Error("import_preview_stale");
      }
    }

    // Apply ONLY allowed compared fields — never touch stock, avgCost, purchasePrice, id, or archived
    const safePatch = {};
    for (const field of comparedFields[spec.kind]) {
      if (Object.hasOwn(spec.patch, field)) safePatch[field] = spec.patch[field];
    }
    const nextRecord = { ...existing, ...safePatch, updatedAt: timestamp };
    selectedByKind[spec.kind].set(existing.id, nextRecord);
  }

  // Verify zero identity token collisions across existing + updated + newly added records
  for (const kind of Object.keys(comparedFields)) {
    const updatedMap = selectedByKind[kind];
    if (!updatedMap.size) continue;
    const projected = [
      ...(state[kind] ?? []).map(record => updatedMap.get(record.id) ?? record),
      ...(additionsByKind[kind] ?? []),
    ];
    const tokenOwners = new Map();
    for (const record of projected) {
      for (const token of catalogIdentityTokens(kind, record)) {
        const owner = tokenOwners.get(token);
        if (owner && owner !== record.id) {
          throw new Error("conflicting_identifiers");
        }
        tokenOwners.set(token, record.id);
      }
    }
    updatesByKind[kind] = [...updatedMap.values()];
    updatedCounts[kind] = updatesByKind[kind].length;
  }

  const totalUpdated = updatedCounts.products + updatedCounts.customers + updatedCounts.suppliers;
  return { updatesByKind, updatedCounts, totalUpdated };
}

module.exports = { reconcileSahlCatalog, buildCatalogUpdatePlan };
