"use strict";

const { isRendererStorageKey, CHUNKED_TOMBSTONE } = require("./storage-security.cjs");
const { PREFIX, ARRAYS, CHUNKED, describeKey, validateValue, readCollection, changes } = require("./storage-mutation-policy.cjs");
const { assertBranchStockIntegrity } = require("./branch-stock-integrity.cjs");
const { RECEIPT_PREFIX, receiptKey, validateOperations } = require("./mobile-stock-transaction.cjs");
const { moneySum } = require("./decimal-money.cjs");

function validateOpeningLedger(read) {
  const balances = readCollection("openingBalances", read);
  const settlements = readCollection("openingSettlements", read);
  if (!balances.length && !settlements.length) return;
  const branchIds = new Set(readCollection("branches", read).map(row => row.id));
  const partyIds = Object.fromEntries(["customers", "suppliers"].map(name =>
    [name, new Set(readCollection(name, read).map(row => row.id))]));
  const byId = new Map(balances.map(row => [row.id, row]));
  const amounts = new Map();
  for (const row of settlements) {
    const balance = byId.get(row.balanceId);
    if (!balance || row.branchId !== balance.branchId || row.date < balance.date ||
        Math.sign(row.signedAmount) !== Math.sign(balance.amount) * (balance.partyType === "customers" ? 1 : -1)) {
      throw new Error("invalid_opening_settlement");
    }
    if (!amounts.has(balance.id)) amounts.set(balance.id, []);
    amounts.get(balance.id).push(row.amount);
  }
  for (const row of balances) {
    if (!branchIds.has(row.branchId) || !partyIds[row.partyType]?.has(row.partyId) ||
        moneySum([Math.abs(row.amount), -Math.abs(row.remaining)]) !== moneySum(amounts.get(row.id) ?? [])) {
      throw new Error("invalid_opening_balance");
    }
  }
}

/** Validate an owner-approved snapshot, independently of the current shop.
 * Daily mutation rules (including purchase commands and immutable history)
 * cannot apply to restoring historical records. Key and data validation still do.
 */
function prepareCloudArchiveRestore(state, { user, normalize = (_key, value) => value } = {}) {
  if (user?.role !== "owner") throw new Error("not_authorized");
  if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("invalid_archive");
  const entries = Object.entries(state);
  if (!entries.length || entries.length > 50000) throw new Error("invalid_archive");
  const allowed = {}, names = new Set();
  let bytes = 0;
  for (const [key, raw] of entries) {
    if (!isRendererStorageKey(key) || typeof raw !== "string") throw new Error("invalid_archive_key");
    const value = normalize(key, raw);
    if (typeof value !== "string") throw new Error("invalid_storage_value");
    bytes += Buffer.byteLength(value, "utf8");
    if (bytes > 256 * 1024 * 1024) throw new Error("archive_too_large");
    const info = describeKey(key);
    if (info) {
      validateValue(info, value);
      if (ARRAYS.has(info.name)) names.add(info.name);
    } else if (key.startsWith(RECEIPT_PREFIX) && /^[a-f0-9]{64}$/.test(key.slice(RECEIPT_PREFIX.length))) {
      // Receipts prevent replaying mobile stock operations. They are owned by
      // the main process and are restored only through this owner-only path.
      const receipt = JSON.parse(value);
      validateOperations([receipt]);
      if (receiptKey(receipt.clientOpId) !== key || !receipt.result || typeof receipt.result !== "object" ||
          !Number.isFinite(Date.parse(receipt.processedAt))) throw new Error("invalid_operation_receipt");
    } else {
      throw new Error("unknown_storage_key");
    }
    allowed[key] = value;
  }
  const read = key => Object.hasOwn(allowed, key) ? allowed[key] : null;
  for (const name of ["settings", "users", "products"]) {
    if (!Object.hasOwn(allowed, PREFIX + name)) throw new Error("incomplete_archive_collection");
  }
  if (!readCollection("users", read).some(account => account.role === "owner")) throw new Error("owner_cannot_be_removed");
  for (const name of names) {
    const base = PREFIX + name;
    if (!Object.hasOwn(allowed, base)) throw new Error("incomplete_archive_collection");
    if (CHUNKED.has(name) && allowed[base] === CHUNKED_TOMBSTONE && !Object.hasOwn(allowed, base + "#meta")) {
      throw new Error("incomplete_archive_collection");
    }
    const rows = readCollection(name, read);
    // The normal validator already checked each physical row; reject duplicate
    // identities across chunks as well, without consulting live records.
    if (name !== "branchStocks") changes([], rows);
  }
  assertBranchStockIntegrity(readCollection("branchStocks", read), readCollection("products", read), readCollection("branches", read));
  validateOpeningLedger(read);
  return allowed;
}

/** Replace the archived shop atomically, preserving internal licence/auth keys. */
function commitCloudArchiveRestore(db, allowed, invalidate) {
  const insert = db.prepare("INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at");
  const remove = db.prepare("DELETE FROM kv_store WHERE key = ?");
  const now = new Date().toISOString();
  db.transaction(() => {
    const changed = { ...allowed };
    for (const { key } of db.prepare("SELECT key FROM kv_store").all()) {
      if (isRendererStorageKey(key) && !Object.hasOwn(allowed, key)) {
        remove.run(key);
        changed[key] = null;
      }
    }
    for (const [key, value] of Object.entries(allowed)) insert.run(key, value, now);
    invalidate(db, changed);
  })();
}

function archiveRestoreErrorCode(error) {
  const code = String(error?.message || "");
  if (["not_authorized", "branch_activation_required", "archive_too_large", "owner_cannot_be_removed", "invalid_password_hash"].includes(code)) return code;
  if (["unknown_storage_key", "invalid_archive_key"].includes(code)) return "archive_incompatible";
  if (/^(incomplete_|invalid_existing_(manifest|chunk|collection))/.test(code)) return "incomplete_archive";
  return "invalid_archive";
}

module.exports = { prepareCloudArchiveRestore, commitCloudArchiveRestore, archiveRestoreErrorCode };
