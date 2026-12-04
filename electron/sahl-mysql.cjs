"use strict";

const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { randomBytes, randomUUID } = require("node:crypto");
const { normalizeCustomerPhone } = require("./customer-phone.cjs");

/**
 * Strictly read-only, authorized MySQL connector and transformer for SAHL (sahl1) -> PartFlow migration.
 *
 * Security invariants:
 * - Reads only connection hints from Options.ini.
 * - Uses owner-supplied credentials or an explicitly prepared local read-only account.
 * - Enforces SET SESSION TRANSACTION READ ONLY and START TRANSACTION READ ONLY.
 * - Uses explicit safe-column SELECT statements only; never selects users.pass, options.backup_pass,
 *   options.super_pass, or any e-invoicing private keys/secrets.
 */

const SAFE_SELECT_COLUMNS = Object.freeze({
  stores: ["id", "sn", "title", "active"],
  units: ["id", "sn", "unit"],
  banks: ["id", "sn", "cashbox_title", "payment_method", "active"],
  accounts: [
    "id", "title", "code", "kind", "balance_in", "balance_out",
    "phone", "address", "address2", "more", "dead",
  ],
  items: [
    "id", "title", "code1", "code2", "barcode", "price1", "price2", "price3", "price4",
    "category1", "category2", "unit", "service", "avg_cost", "last_cost",
    "qty", "reorder_qty", "dead",
  ],
  items_units: [
    "id", "item_id", "sn", "unit", "uqty1", "uqty2", "price1", "barcode",
    "unit_default_sale", "unit_default_purchase",
  ],
  stores_items: ["id", "store_id", "item_id", "qty"],
  money: ["pk", "cashbox_id", "cashbox_in", "cashbox_out", "is_liquid"],
});

const SENSITIVE_GUARD = /(^|_)(pass|password|secret|private_key|usb_pin|binarysecuritytoken|client_secret)(_|$)/i;

function quoteIdent(name) {
  return "`" + String(name).replace(/`/g, "``") + "`";
}

function readOptionsIniHints(iniPath = "C:\\SAHL\\Options.ini") {
  try {
    if (!fs.existsSync(iniPath)) return { found: false };
    const content = fs.readFileSync(iniPath, "utf8");
    const hints = { found: true, path: iniPath };
    let inDb = false;
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith(";") || line.startsWith("#")) continue;
      if (line.startsWith("[") && line.endsWith("]")) {
        inDb = line.slice(1, -1).trim().toUpperCase() === "DB";
        continue;
      }
      if (!inDb) continue;
      const eq = line.indexOf("=");
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim().toLowerCase();
      const val = line.slice(eq + 1).trim();
      if (!val) continue;
      if (key === "host") hints.host = val;
      else if (key === "port") {
        const parsed = Number.parseInt(val, 10);
        if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) hints.port = parsed;
      } else if (key === "user") hints.user = val;
      else if (key === "name") hints.database = val;
      // Intentionally never reads "pass"
    }
    return hints;
  } catch {
    return { found: false };
  }
}

function loopbackHost(host) {
  const value = String(host ?? "").trim().toLowerCase();
  if (value === "localhost" || value === "127.0.0.1") return "127.0.0.1";
  return value === "::1" ? value : "";
}

function normalizeSahlReadProfile(config, target) {
  const host = loopbackHost(config?.host);
  const port = Number(config?.port);
  const database = String(config?.database ?? "").trim();
  const user = String(config?.user ?? "").trim();
  const password = config?.password;
  if (!host || host !== loopbackHost(target.host || "localhost") ||
      !Number.isInteger(port) || port < 1 || port > 65535 || port !== (target.port ?? 3306) ||
      !/^[\w-]{1,64}$/.test(database) || database !== (target.database || "sahl1") ||
      !/^[\w.-]{1,32}$/.test(user) || /^root$/i.test(user) ||
      typeof password !== "string" || !password || password.length > 1024) return null;
  return { host, port, user, password, database };
}

function readSmallProfile(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > 8192) return null;
  return fs.readFileSync(file);
}

function readManagedClientProfile(localAppData, target) {
  if (!localAppData) return null;
  const entries = fs.readdirSync(localAppData, { withFileTypes: true });
  const candidates = entries.flatMap(entry => {
    const match = /^SahlMySqlAccess-([a-f0-9]{8})$/i.exec(entry.name);
    if (!entry.isDirectory() || !match) return [];
    const file = path.join(localAppData, entry.name, "client.ini");
    try {
      const stat = fs.lstatSync(file);
      return stat.isFile() ? [{ file, suffix: match[1], modified: stat.mtimeMs }] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => b.modified - a.modified || a.file.localeCompare(b.file));

  for (const { file, suffix } of candidates) {
    try {
      const input = readSmallProfile(file)?.toString("utf8").trim();
      const lines = input?.split(/\r?\n/);
      if (lines?.shift()?.toLowerCase() !== "[client]") continue;
      const config = {};
      for (const line of lines) {
        const pair = /^(host|port|protocol|user|password|database)=(.+)$/.exec(line);
        if (!pair || Object.hasOwn(config, pair[1])) break;
        config[pair[1]] = pair[2];
      }
      if (lines.length !== 6 || Object.keys(config).length !== 6 ||
          config.protocol !== "TCP" || config.user !== `sahl_review_${suffix}`) continue;
      const profile = normalizeSahlReadProfile(config, target);
      if (profile) return profile;
    } catch {
      // A helper may remove or replace a profile while PartFlow is open.
    }
  }
  return null;
}

function loadSahlReadProfile({ file, safeStorage, localAppData, target = readOptionsIniHints() }) {
  try {
    if (safeStorage?.isEncryptionAvailable()) {
      const encrypted = readSmallProfile(file);
      const profile = encrypted && normalizeSahlReadProfile(JSON.parse(safeStorage.decryptString(encrypted)), target);
      if (profile) return profile;
    }
  } catch {
    // A missing or unreadable local profile can be replaced by support.
  }
  try {
    return readManagedClientProfile(localAppData, target);
  } catch {
    return null;
  }
}

function saveSahlReadProfile(file, safeStorage, profile) {
  const tempFile = `${file}.${randomUUID()}.tmp`;
  try {
    const encrypted = safeStorage.encryptString(JSON.stringify(profile));
    fs.writeFileSync(tempFile, encrypted, { flag: "wx", mode: 0o600 });
    fs.renameSync(tempFile, file);
  } finally {
    fs.rmSync(tempFile, { force: true });
  }
}

function probeTcpPort(host, port, timeoutMs = 800) {
  return new Promise(resolve => {
    const socket = new net.Socket();
    let settled = false;
    const done = reachable => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(reachable);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
    try {
      socket.connect(port, host);
    } catch {
      done(false);
    }
  });
}

async function detectSahlInstallation(iniPath = "C:\\SAHL\\Options.ini") {
  const hints = readOptionsIniHints(iniPath);
  const host = hints.host || "localhost";
  const port = hints.port || 3306;
  const user = hints.user || "root";
  const database = hints.database || "sahl1";
  const mysqlReachable = await probeTcpPort(host, port, 800);
  return {
    detected: hints.found || mysqlReachable,
    optionsIniFound: hints.found,
    optionsIniPath: hints.found ? hints.path : null,
    host,
    port,
    user,
    database,
    mysqlReachable,
  };
}

function buildSafeSelectQuery(table, availableColsSet) {
  const allowed = SAFE_SELECT_COLUMNS[table];
  if (!allowed) throw new Error(`sahl_disallowed_table:${table}`);
  const cols = allowed.filter(
    col => !SENSITIVE_GUARD.test(col) && (!availableColsSet || availableColsSet.has(col.toLowerCase())),
  );
  if (!cols.length) return null;
  return `SELECT ${cols.map(quoteIdent).join(", ")} FROM ${quoteIdent(table)}`;
}

function cleanText(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

function num(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : 0;
}

function formatMoney(value) {
  const n = num(value);
  if (!Number.isFinite(n) || Math.abs(n) < 1e-9) return "0";
  return String(Math.round(n * 10000) / 10000);
}

function normalizePhone(raw) {
  let text = cleanText(raw);
  if (!text) return "";
  // Recover missing leading zero on standard 10-digit Egyptian mobile numbers (e.g. 1012345678 -> 01012345678)
  if (/^1[0125]\d{8}$/.test(text)) text = "0" + text;
  const normalized = normalizeCustomerPhone(text);
  return normalized || text;
}

function makeSheet(id, name, suggestedKind, headers, dataRows) {
  return {
    id,
    name,
    suggestedKind,
    rows: [
      { number: 1, numericColumns: [], cells: headers },
      ...dataRows.map((cells, idx) => ({
        number: idx + 2,
        numericColumns: [],
        cells: cells.map(v => String(v ?? "")),
      })),
    ],
  };
}

/**
 * Pure transformer: converts raw read-only SAHL MySQL table rows into PartFlow migration sheets
 * compatible with buildImportPlan({ mode: "migration" }).
 */
function transformSahlMysqlRowsToSheets(raw, options = {}) {
  const includeInactive = options.includeInactive === true;
  const catalogReconciliation = options.catalogReconciliation === true;
  const includeOpeningBalances = !catalogReconciliation && options.includeOpeningBalances !== false;

  const stores = (raw.stores ?? []).filter(s => includeInactive || num(s.active ?? 1) !== 0);
  const storeNameById = new Map();
  const usedStoreNames = new Set();
  for (const s of raw.stores ?? []) {
    const id = num(s.id);
    const title = cleanText(s.title) || `مخزن ${id}`;
    let label = title;
    while (usedStoreNames.has(label)) label += ` (${id})`;
    usedStoreNames.add(label);
    storeNameById.set(id, label);
  }
  const defaultStoreName =
    stores.length > 0
      ? storeNameById.get(num(stores[0].id))
      : storeNameById.values().next().value || "المخزن الرئيسي";

  // Map best integer piecesPerUnit per item from items_units (when uqty1 > 1 and uqty2 == 1)
  const piecesPerUnitByItem = new Map();
  for (const iu of raw.items_units ?? []) {
    const itemId = num(iu.item_id);
    const u1 = num(iu.uqty1);
    const u2 = num(iu.uqty2 || 1);
    const ratio = u2 > 0 ? u1 / u2 : 0;
    if (Number.isInteger(ratio) && ratio > 1) {
      const prev = piecesPerUnitByItem.get(itemId) ?? 0;
      if (ratio > prev) piecesPerUnitByItem.set(itemId, ratio);
    }
  }

  let skippedDeadItems = 0;
  let skippedDeadAccounts = 0;
  let skippedHeaderAccounts = 0;
  let unclassifiedAccounts = 0;
  let negativeStockRows = 0;
  const usedProductCodes = new Set();
  const productCodeByItemId = new Map();

  // 1. Products
  const productHeaders = [
    "code", "externalId", "partNumber", "barcode", "name",
    "category", "unit", "piecesPerUnit", "purchasePrice", "openingUnitCost",
    "wholesalePrice", "retailPrice", "minStock", "sahlPrice3", "sahlPrice4",
  ];
  const productRows = [];
  for (const item of raw.items ?? []) {
    if (!includeInactive && num(item.dead) === 1) {
      skippedDeadItems++;
      continue;
    }
    const idStr = catalogReconciliation ? cleanText(item.id) : String(num(item.id));
    let code = cleanText(item.code1);
    if (!catalogReconciliation) {
      if (!code) code = `SAHL-${idStr}`;
      if (usedProductCodes.has(code.toLowerCase())) code = `${code}-${idStr}`;
      usedProductCodes.add(code.toLowerCase());
      productCodeByItemId.set(num(item.id), code);
    }

    const partNumber = cleanText(item.code2) || (catalogReconciliation ? "" : code);
    const barcode = cleanText(item.barcode);
    const name = cleanText(item.title) || (catalogReconciliation ? "" : `صنف ${code}`);
    const cat1 = cleanText(item.category1);
    const cat2 = cleanText(item.category2);
    const category = [cat1, cat2].filter(Boolean).join(" / ") || (catalogReconciliation ? "" : "عام");
    const unit = cleanText(item.unit) || (catalogReconciliation ? "" : "قطعة");
    const piecesPerUnit = piecesPerUnitByItem.get(num(item.id)) || "";
    const avgCost = Math.max(0, num(item.avg_cost));
    const lastCost = Math.max(0, num(item.last_cost));
    const purchasePrice = lastCost > 0 ? lastCost : avgCost;
    const openingUnitCost = avgCost > 0 ? avgCost : purchasePrice;
    const retailPrice = Math.max(0, num(item.price1));
    const wholesalePrice = cleanText(item.price2) ? Math.max(0, num(item.price2)) : retailPrice;
    const minStock = Math.max(0, Math.trunc(num(item.reorder_qty)));

    productRows.push([
      code,
      idStr,
      partNumber,
      barcode,
      name,
      category,
      unit,
      piecesPerUnit ? String(piecesPerUnit) : "",
      formatMoney(purchasePrice),
      formatMoney(openingUnitCost),
      catalogReconciliation ? cleanText(item.price2) : formatMoney(wholesalePrice),
      catalogReconciliation ? cleanText(item.price1) : formatMoney(retailPrice),
      catalogReconciliation ? cleanText(item.reorder_qty) : String(minStock),
      cleanText(item.price3),
      cleanText(item.price4),
    ]);
  }

  // 2. Customers & 3. Suppliers + 5. Dues
  const partyHeaders = ["code", "externalId", "name", "phone", "address", "notes"];
  const customerRows = [];
  const supplierRows = [];
  const duesHeaders = ["partyType", "code", "externalId", "branch", "amount"];
  const duesRows = [];

  for (const acc of raw.accounts ?? []) {
    const accountCode = cleanText(acc.code);
    const accountTitle = cleanText(acc.title);
    if (accountCode.normalize("NFKC") === "كود الحساب" && accountTitle.normalize("NFKC") === "اسم الحساب") {
      skippedHeaderAccounts++;
      continue;
    }
    if (!includeInactive && num(acc.dead) === 1) {
      skippedDeadAccounts++;
      continue;
    }
    const kindRaw = cleanText(acc.kind).toLowerCase();
    const isCustomer = kindRaw === "customer" || kindRaw === "عميل";
    const isSupplier = kindRaw === "supplier" || kindRaw === "مورد";
    if (!isCustomer && !isSupplier) {
      unclassifiedAccounts++;
      continue;
    }
    if (catalogReconciliation && !isCustomer) continue;
    const idStr = catalogReconciliation ? cleanText(acc.id) : String(num(acc.id));
    const code = accountCode || (catalogReconciliation ? "" : idStr);
    const name = accountTitle || (catalogReconciliation ? "" : isCustomer ? `عميل ${idStr}` : `مورد ${idStr}`);
    const phone = normalizePhone(acc.phone);
    const address = [cleanText(acc.address), cleanText(acc.address2)].filter(Boolean).join(" - ");
    const notes = cleanText(acc.more);

    const row = [code, idStr, name, phone, address, notes];
    if (isCustomer) customerRows.push(row);
    else supplierRows.push(row);

    if (includeOpeningBalances) {
      // In SAHL accounts: balance_out (debit / عليه) and balance_in (credit / له).
      // For customer: positive due = balance_out - balance_in.
      // For supplier: positive due = balance_in - balance_out.
      const bOut = num(acc.balance_out);
      const bIn = num(acc.balance_in);
      const net = isCustomer ? bOut - bIn : bIn - bOut;
      if (Math.abs(net) >= 0.005) {
        duesRows.push([
          isCustomer ? "customer" : "supplier",
          code,
          idStr,
          defaultStoreName,
          formatMoney(net),
        ]);
      }
    }
  }

  // 4. Stock per branch (stores_items)
  const stockHeaders = ["code", "externalId", "branch", "quantity", "looseQuantity"];
  const stockRows = [];
  const storeLabels = new Set();
  if (includeOpeningBalances) {
    for (const si of raw.stores_items ?? []) {
      const itemId = num(si.item_id);
      const code = productCodeByItemId.get(itemId);
      if (!code) continue; // skip dead/filtered item
      const storeId = num(si.store_id);
      const branchLabel = storeNameById.get(storeId) || defaultStoreName;
      const qtyRaw = num(si.qty);
      if (qtyRaw < 0) {
        negativeStockRows++;
        // Include as negative so the interactive review table can flag it for user fix/zeroing
        stockRows.push([code, String(itemId), branchLabel, formatMoney(qtyRaw), "0"]);
        storeLabels.add(branchLabel);
        continue;
      }
      if (qtyRaw === 0) continue;

      const ppu = piecesPerUnitByItem.get(itemId) || 1;
      const wholeQty = ppu > 1 ? Math.floor(qtyRaw) : qtyRaw;
      const frac = qtyRaw - wholeQty;
      const loose = ppu > 1 ? Math.round(frac * ppu) : 0;
      stockRows.push([code, String(itemId), branchLabel, String(wholeQty), String(loose)]);
      storeLabels.add(branchLabel);
    }
  }

  // 6. Cash opening balance (sum of active cashboxes from money table)
  const cashHeaders = ["branch", "amount"];
  const cashRows = [];
  if (includeOpeningBalances && (raw.money?.length || raw.banks?.length)) {
    const activeBankIds = new Set(
      (raw.banks ?? []).filter(b => num(b.active ?? 1) !== 0).map(b => num(b.id)),
    );
    let totalCash = 0;
    for (const m of raw.money ?? []) {
      if (activeBankIds.size > 0 && !activeBankIds.has(num(m.cashbox_id))) continue;
      if (m.is_liquid !== undefined && m.is_liquid !== null && num(m.is_liquid) === 0) continue;
      totalCash += num(m.cashbox_in) - num(m.cashbox_out);
    }
    if (totalCash > 0.005) {
      cashRows.push([defaultStoreName, formatMoney(totalCash)]);
      storeLabels.add(defaultStoreName);
    }
  }

  if (duesRows.length > 0) storeLabels.add(defaultStoreName);

  const sheets = [];
  if (productRows.length) sheets.push(makeSheet("sahl-mysql:products", "أصناف سهل", "products", productHeaders, productRows));
  if (customerRows.length) sheets.push(makeSheet("sahl-mysql:customers", "عملاء سهل", "customers", partyHeaders, customerRows));
  if (supplierRows.length) sheets.push(makeSheet("sahl-mysql:suppliers", "موردو سهل", "suppliers", partyHeaders, supplierRows));
  if (stockRows.length) sheets.push(makeSheet("sahl-mysql:stock", "مخزون فروع سهل", "stock", stockHeaders, stockRows));
  if (duesRows.length) sheets.push(makeSheet("sahl-mysql:dues", "ذمم سهل الافتتاحية", "dues", duesHeaders, duesRows));
  if (cashRows.length) sheets.push(makeSheet("sahl-mysql:cash", "خزينة سهل الافتتاحية", "cash", cashHeaders, cashRows));

  const suggestedMappings = sheets.map(sheet => ({
    sheetId: sheet.id,
    kind: sheet.suggestedKind,
    columns: Object.fromEntries(sheet.rows[0].cells.map((field, index) => [field, index])),
  }));

  return {
    sheets,
    suggestedMappings,
    diagnostics: {
      storeNames: Array.from(storeLabels),
      defaultStoreName,
      counts: {
        products: productRows.length,
        customers: customerRows.length,
        suppliers: supplierRows.length,
        stock: stockRows.length,
        dues: duesRows.length,
        cash: cashRows.length,
      },
      skippedDeadItems,
      skippedDeadAccounts,
      skippedHeaderAccounts,
      unclassifiedAccounts,
      negativeStockRows,
      excludedSensitiveTables: ["users.pass", "options.*_pass/secret/key/token"],
    },
  };
}

function classifyMysqlError(err) {
  const code = err?.code;
  const errno = err?.errno;
  if (code === "ER_ACCESS_DENIED_ERROR" || errno === 1045) return "sahl_mysql_access_denied";
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ENOTFOUND") return "sahl_mysql_unreachable";
  if (code === "ER_BAD_DB_ERROR" || errno === 1049) return "sahl_mysql_bad_database";
  return "sahl_mysql_connection_failed";
}

async function getSahlMysqlColumns(connection) {
  const [rows] = await connection.query(
    "SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()",
  );
  const columns = new Map();
  for (const row of rows) {
    const table = String(row.table_name).toLowerCase();
    const names = columns.get(table) ?? new Set();
    names.add(String(row.column_name).toLowerCase());
    columns.set(table, names);
  }
  return columns;
}

async function assertSahlReadOnlyAccount(connection) {
  const [rows] = await connection.query("SHOW GRANTS");
  const grants = rows.map(row => String(Object.values(row)[0] ?? ""));
  if (!grants.some(grant => /^GRANT SELECT\b/i.test(grant)) ||
      grants.some(grant => !/^GRANT (?:USAGE|SELECT(?:\s*\([^)]*\))?) ON .+ TO .+$/i.test(grant) ||
        /\bWITH GRANT OPTION\b/i.test(grant))) {
    throw new Error("sahl_mysql_read_account_required");
  }
}

async function closeSahlConnection(connection) {
  try { await connection?.end(); }
  catch { connection?.destroy?.(); }
}

async function provisionSahlReadAccount(credentials, { target, existing, saveProfile, connect }) {
  const host = loopbackHost(target?.host || "localhost");
  const port = target?.port ?? 3306;
  const database = target?.database || "sahl1";
  if (!target?.found || !host || !Number.isInteger(port) || port < 1 || port > 65535 || !/^[\w-]{1,64}$/.test(database)) {
    throw new Error("sahl_read_account_local_required");
  }
  const user = String(credentials?.user ?? "").trim();
  const password = credentials?.password;
  if (!user || user.length > 32 || user.includes("\0") || typeof password !== "string" || password.length > 1024) {
    throw new Error("sahl_mysql_invalid_config");
  }
  if (!connect) {
    try { connect = require("mysql2/promise").createConnection; }
    catch { throw new Error("sahl_mysql_driver_missing"); }
  }
  const endpoint = { host, port, database, connectTimeout: 8_000, multipleStatements: false, charset: "utf8mb4" };
  const verify = async (profile) => {
    const reader = await connect({ ...endpoint, user: profile.user, password: profile.password });
    try {
      await reader.query("SET SESSION TRANSACTION READ ONLY");
      await assertSahlReadOnlyAccount(reader);
    } finally {
      await closeSahlConnection(reader);
    }
  };

  const current = normalizeSahlReadProfile(existing, target);
  if (current) {
    try {
      await verify(current);
      return { reused: true };
    } catch {
      // A revoked or expired profile can be replaced by the owner.
    }
  }

  const profile = { host, port, database, user: `sahl_reader_${randomBytes(8).toString("hex")}`, password: randomBytes(24).toString("base64url") };
  const identity = [profile.user, host];
  let administrator;
  let created = false;
  try {
    administrator = await connect({ ...endpoint, user, password });
    const available = await getSahlMysqlColumns(administrator);
    if (!available.get("items")?.has("id") || !available.get("items")?.has("title")) {
      throw new Error("sahl_read_account_schema_required");
    }
    await administrator.query("CREATE USER ?@? IDENTIFIED BY ?", [...identity, profile.password]);
    created = true;
    for (const [table, allowed] of Object.entries(SAFE_SELECT_COLUMNS)) {
      const columns = allowed.filter(name => available.get(table)?.has(name));
      if (columns.length) {
        await administrator.query(
          `GRANT SELECT (${columns.map(quoteIdent).join(", ")}) ON ${quoteIdent(database)}.${quoteIdent(table)} TO ?@?`,
          identity,
        );
      }
    }
    await verify(profile);
    try { await saveProfile(profile); }
    catch { throw new Error("sahl_mysql_profile_save_failed"); }
    return { reused: false };
  } catch (error) {
    if (created) {
      try { await administrator.query("DROP USER ?@?", identity); }
      catch { throw new Error("sahl_read_account_cleanup_failed"); }
    }
    if (/^sahl_(?:mysql|read_account)_/.test(error?.message ?? "")) throw error;
    if (["ER_DBACCESS_DENIED_ERROR", "ER_TABLEACCESS_DENIED_ERROR", "ER_SPECIFIC_ACCESS_DENIED_ERROR"].includes(error?.code)) {
      throw new Error("sahl_mysql_access_denied");
    }
    throw new Error(classifyMysqlError(error));
  } finally {
    await closeSahlConnection(administrator);
  }
}

async function readSahlMysqlDatabase(config, options = {}) {
  const host = cleanText(config?.host) || "localhost";
  const port = Number.parseInt(String(config?.port ?? 3306), 10);
  const user = cleanText(config?.user) || "root";
  const password = typeof config?.password === "string" ? config.password : "";
  const database = cleanText(config?.database) || "sahl1";

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("sahl_mysql_invalid_config");
  }

  let mysql;
  try {
    mysql = require("mysql2/promise");
  } catch {
    throw new Error("sahl_mysql_driver_missing");
  }

  let conn;
  try {
    conn = await mysql.createConnection({
      host,
      port,
      user,
      password,
      database,
      connectTimeout: 8_000,
      charset: "utf8mb4",
      dateStrings: true,
      decimalNumbers: true,
      multipleStatements: false,
      namedPlaceholders: false,
    });
    await conn.query("SET SESSION TRANSACTION READ ONLY");
    if (options.requireReadOnlyAccount) await assertSahlReadOnlyAccount(conn);

    const [verRows] = await conn.query("SELECT VERSION() AS version, DATABASE() AS db");
    const serverVersion = String(verRows[0]?.version ?? "unknown");

    const colsByTable = await getSahlMysqlColumns(conn);
    if (options.catalogReconciliation && (!colsByTable.has("items") || !colsByTable.has("accounts"))) {
      throw new Error("sahl_mysql_catalog_schema_required");
    }

    const raw = {};
    await conn.query("START TRANSACTION READ ONLY");
    try {
      const tables = options.catalogReconciliation ? ["items", "accounts", "items_units"] : Object.keys(SAFE_SELECT_COLUMNS);
      for (const table of tables) {
        let available = colsByTable.get(table);
        if (available && options.catalogReconciliation) {
          available = new Set([...available].filter(column => !["qty", "balance_in", "balance_out"].includes(column)));
        }
        if (!available || !available.size) {
          raw[table] = [];
          continue;
        }
        const sql = buildSafeSelectQuery(table, available);
        if (!sql) {
          raw[table] = [];
          continue;
        }
        const [rows] = await conn.query(options.catalogReconciliation ? `${sql} LIMIT 50001` : sql);
        if (options.catalogReconciliation && rows.length > 50000) throw new Error("sahl_mysql_catalog_too_large");
        raw[table] = rows;
      }
      await conn.query("COMMIT");
    } catch (innerErr) {
      await conn.query("ROLLBACK").catch(() => undefined);
      throw innerErr;
    }

    const transformed = transformSahlMysqlRowsToSheets(raw, options);
    return {
      ...transformed,
      serverVersion,
      database,
    };
  } catch (err) {
    if (err instanceof Error && /^sahl_mysql_/.test(err.message)) throw err;
    throw new Error(classifyMysqlError(err));
  } finally {
    if (conn) await conn.end().catch(() => undefined);
  }
}

module.exports = {
  SAFE_SELECT_COLUMNS,
  readOptionsIniHints,
  detectSahlInstallation,
  normalizeSahlReadProfile,
  loadSahlReadProfile,
  saveSahlReadProfile,
  provisionSahlReadAccount,
  buildSafeSelectQuery,
  transformSahlMysqlRowsToSheets,
  readSahlMysqlDatabase,
};
