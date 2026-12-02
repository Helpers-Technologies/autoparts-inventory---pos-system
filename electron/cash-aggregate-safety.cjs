"use strict";
const { decimalMoneySum, decimalMoneyNumber } = require("./decimal-money.cjs");
const projection = require("./query-projection.cjs");

/** Reject aggregate overflow before canonical writes. Current chunked stores
 * inspect only the changed cash chunks; legacy stores use their whole array. */
function assertCashAggregate(db, rows, readEffectiveCollection, readPendingRow) {
  const prefix = "autoparts_inventory_v1::";
  const base = `${prefix}cashEntries`;
  const related = Object.keys(rows).filter((key) => key === base || key.startsWith(`${base}#`));
  if (!related.length && !Object.hasOwn(rows, `${prefix}settings`)) return;
  const hasMeta = db.prepare("SELECT 1 present FROM sqlite_master WHERE type='table' AND name='pf_query_projection_meta'").get();
  const marker = hasMeta ? db.prepare("SELECT * FROM pf_query_projection_meta WHERE entity='cashEntries'").get() : null;
  const source = marker ? projection.canonicalState(db, "cashEntries") : null;
  const current = marker && marker.version === projection.VERSION && marker.canonical_updated_at === source.updatedAt && Number(marker.canonical_count) === source.count && typeof marker.sum_paid_exact === "string";
  const plainWrite = Object.hasOwn(rows, base) && rows[base] !== '"__partflow_chunked__"';
  const parts = [];
  if (current && !plainWrite && !source.plain) {
    parts.push(marker.sum_paid_exact);
    for (const key of related.filter((key) => /#\d+$/.test(key))) {
      const previous = JSON.parse(readPendingRow({}, key) || "[]");
      const next = JSON.parse(rows[key]);
      parts.push(...previous.map((entry) => -entry.amount), ...next.map((entry) => entry.amount));
    }
  } else {
    for (const entry of readEffectiveCollection("cashEntries", rows)) parts.push(entry.amount);
  }
  const settings = JSON.parse(readPendingRow(rows, `${prefix}settings`) || "{}");
  decimalMoneyNumber(decimalMoneySum([settings.openingBalance ?? 0, ...parts]));
}
module.exports = { assertCashAggregate };
