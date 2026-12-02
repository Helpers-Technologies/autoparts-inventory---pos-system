"use strict";

// Encrypted SQLite persistence for E-Invoicing configs, atomic ICV/PIH chains,
// fiscal documents, and redacted diagnostic events.
// All tables are separate from `kv_store` (never leaked via renderer storage or
// unencrypted backups) and isolated strictly by (branch_id, platform, environment).

const crypto = require("node:crypto");
const { redactText } = require("./secrets.cjs");

// ZATCA genesis PIH = Base64(SHA-256("0")) = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ=="
const ZATCA_GENESIS_PIH = Buffer.from(
  crypto.createHash("sha256").update("0").digest("hex"),
  "utf8",
).toString("base64");

const LOCKED_FISCAL_STATUSES = new Set(["valid", "cleared", "reported"]);

function runImmediateTransaction(db, fn) {
  if (typeof db.transaction === "function") {
    const wrapped = db.transaction(fn);
    return typeof wrapped.immediate === "function" ? wrapped.immediate() : wrapped();
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try { db.exec("ROLLBACK"); } catch { /* ignore rollback error */ }
    throw err;
  }
}

function ensureEInvoicingSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS einv_configs (
      branch_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      environment TEXT NOT NULL,
      config_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (branch_id, platform, environment)
    );

    CREATE TABLE IF NOT EXISTS einv_chain (
      branch_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      environment TEXT NOT NULL,
      icv INTEGER NOT NULL DEFAULT 0,
      pih TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (branch_id, platform, environment)
    );

    CREATE TABLE IF NOT EXISTS einv_documents (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_number TEXT NOT NULL DEFAULT '',
      branch_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      environment TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'invoice',
      doc_subtype TEXT NOT NULL DEFAULT 'simplified',
      status TEXT NOT NULL DEFAULT 'queued',
      icv INTEGER,
      pih TEXT,
      invoice_hash TEXT,
      uuid TEXT,
      long_id TEXT,
      submission_id TEXT,
      qr TEXT,
      verification_url TEXT,
      signed_payload TEXT,
      tax_snapshot_json TEXT,
      errors_json TEXT,
      warnings_json TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT,
      deadline_at TEXT,
      submitted_at TEXT,
      cancelled_at TEXT,
      cancel_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (source_type, source_id, platform, environment)
    );

    CREATE INDEX IF NOT EXISTS idx_einv_docs_branch_status
      ON einv_documents (branch_id, platform, environment, status);
    CREATE INDEX IF NOT EXISTS idx_einv_docs_source
      ON einv_documents (source_type, source_id);
    CREATE INDEX IF NOT EXISTS idx_einv_docs_next_attempt
      ON einv_documents (status, next_attempt_at);

    CREATE TABLE IF NOT EXISTS einv_events (
      id TEXT PRIMARY KEY,
      document_id TEXT,
      branch_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      environment TEXT NOT NULL,
      event_type TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_einv_events_doc
      ON einv_events (document_id, created_at);
  `);
}

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function hydrateDocument(row) {
  if (!row) return null;
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceNumber: row.source_number,
    branchId: row.branch_id,
    platform: row.platform,
    environment: row.environment,
    docType: row.doc_type,
    docSubtype: row.doc_subtype,
    status: row.status,
    icv: row.icv ?? null,
    pih: row.pih ?? null,
    invoiceHash: row.invoice_hash ?? null,
    uuid: row.uuid ?? null,
    longId: row.long_id ?? null,
    submissionId: row.submission_id ?? null,
    qr: row.qr ?? null,
    verificationUrl: row.verification_url ?? null,
    signedPayload: row.signed_payload ?? null,
    taxSnapshot: parseJsonSafe(row.tax_snapshot_json, null),
    errors: parseJsonSafe(row.errors_json, []),
    warnings: parseJsonSafe(row.warnings_json, []),
    attempts: Number(row.attempts || 0),
    nextAttemptAt: row.next_attempt_at ?? null,
    deadlineAt: row.deadline_at ?? null,
    submittedAt: row.submitted_at ?? null,
    cancelledAt: row.cancelled_at ?? null,
    cancelReason: row.cancel_reason ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Renderer-safe summary (drops large raw signed XML/JSON unless explicitly requested)
function toDocumentSummary(doc) {
  if (!doc) return null;
  const { signedPayload: _omit, ...rest } = doc;
  return { ...rest, hasSignedPayload: Boolean(doc.signedPayload) };
}

function createEInvoicingStore(db) {
  ensureEInvoicingSchema(db);

  function getConfig(branchId, platform, environment) {
    const row = db.prepare(
      "SELECT config_json, enabled, updated_at FROM einv_configs WHERE branch_id = ? AND platform = ? AND environment = ?",
    ).get(branchId, platform, environment);
    if (!row) return null;
    return {
      branchId,
      platform,
      environment,
      enabled: Boolean(row.enabled),
      config: parseJsonSafe(row.config_json, {}),
      updatedAt: row.updated_at,
    };
  }

  function listConfigs(branchId) {
    const rows = branchId
      ? db.prepare("SELECT branch_id, platform, environment, config_json, enabled, updated_at FROM einv_configs WHERE branch_id = ?").all(branchId)
      : db.prepare("SELECT branch_id, platform, environment, config_json, enabled, updated_at FROM einv_configs").all();
    return rows.map((row) => ({
      branchId: row.branch_id,
      platform: row.platform,
      environment: row.environment,
      enabled: Boolean(row.enabled),
      config: parseJsonSafe(row.config_json, {}),
      updatedAt: row.updated_at,
    }));
  }

  function getActiveConfigForBranch(branchId) {
    // Prefer production if enabled, else simulation, else sandbox; branch-specific first then "default"
    const candidates = [branchId, "default"].filter(Boolean);
    for (const bid of candidates) {
      const rows = db.prepare(
        "SELECT branch_id, platform, environment, config_json, enabled, updated_at FROM einv_configs WHERE branch_id = ? AND enabled = 1",
      ).all(bid);
      if (rows.length) {
        const order = { production: 0, simulation: 1, sandbox: 2 };
        rows.sort((a, b) => (order[a.environment] ?? 9) - (order[b.environment] ?? 9));
        const top = rows[0];
        return {
          branchId: top.branch_id,
          platform: top.platform,
          environment: top.environment,
          enabled: true,
          config: parseJsonSafe(top.config_json, {}),
          updatedAt: top.updated_at,
        };
      }
    }
    return null;
  }

  function saveConfig(branchId, platform, environment, config) {
    const now = new Date().toISOString();
    const enabled = config?.enabled ? 1 : 0;
    // Strip any accidental secret fields before persisting JSON
    const clean = { ...(config || {}) };
    for (const forbidden of ["clientSecret", "usbPin", "privateKey", "complianceSecret", "productionSecret", "binarySecurityToken", "signerSharedSecret"]) {
      delete clean[forbidden];
    }
    db.prepare(`
      INSERT INTO einv_configs (branch_id, platform, environment, config_json, enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (branch_id, platform, environment) DO UPDATE SET
        config_json = excluded.config_json,
        enabled = excluded.enabled,
        updated_at = excluded.updated_at
    `).run(branchId, platform, environment, JSON.stringify(clean), enabled, now);
    return getConfig(branchId, platform, environment);
  }

  function getChainState(branchId, platform, environment) {
    const row = db.prepare(
      "SELECT icv, pih, updated_at FROM einv_chain WHERE branch_id = ? AND platform = ? AND environment = ?",
    ).get(branchId, platform, environment);
    if (!row) {
      return { branchId, platform, environment, icv: 0, pih: ZATCA_GENESIS_PIH, updatedAt: null };
    }
    return { branchId, platform, environment, icv: Number(row.icv), pih: row.pih, updatedAt: row.updated_at };
  }

  /**
   * Atomically allocate the next ICV, execute `buildAndSign(icv, pih)` to obtain
   * `invoiceHash`, and advance the chain's (icv, pih) in the SAME immediate SQLite
   * transaction. If `buildAndSign` throws, the transaction rolls back so no gap
   * or PIH break can ever occur.
   */
  function allocateChainSlotAndSeal(branchId, platform, environment, buildAndSign) {
    return runImmediateTransaction(db, () => {
      const current = getChainState(branchId, platform, environment);
      const nextIcv = current.icv + 1;
      const previousHash = current.pih;
      const sealed = buildAndSign({ icv: nextIcv, pih: previousHash });
      if (!sealed || !sealed.invoiceHash) {
        throw new Error("einvoice_missing_sealed_hash");
      }
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO einv_chain (branch_id, platform, environment, icv, pih, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (branch_id, platform, environment) DO UPDATE SET
          icv = excluded.icv,
          pih = excluded.pih,
          updated_at = excluded.updated_at
      `).run(branchId, platform, environment, nextIcv, sealed.invoiceHash, now);
      return { icv: nextIcv, pih: previousHash, ...sealed };
    });
  }

  function upsertDocument(doc) {
    const now = new Date().toISOString();
    const existing = getDocumentBySource(doc.sourceType, doc.sourceId, doc.platform, doc.environment);
    const id = existing?.id || doc.id || `einv_${crypto.randomUUID()}`;
    db.prepare(`
      INSERT INTO einv_documents (
        id, source_type, source_id, source_number, branch_id, platform, environment,
        doc_type, doc_subtype, status, icv, pih, invoice_hash, uuid, long_id,
        submission_id, qr, verification_url, signed_payload, tax_snapshot_json,
        errors_json, warnings_json, attempts, next_attempt_at, deadline_at,
        submitted_at, cancelled_at, cancel_reason, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
      ON CONFLICT (source_type, source_id, platform, environment) DO UPDATE SET
        source_number = excluded.source_number,
        doc_type = excluded.doc_type,
        doc_subtype = excluded.doc_subtype,
        status = excluded.status,
        icv = COALESCE(excluded.icv, einv_documents.icv),
        pih = COALESCE(excluded.pih, einv_documents.pih),
        invoice_hash = COALESCE(excluded.invoice_hash, einv_documents.invoice_hash),
        uuid = COALESCE(excluded.uuid, einv_documents.uuid),
        long_id = COALESCE(excluded.long_id, einv_documents.long_id),
        submission_id = COALESCE(excluded.submission_id, einv_documents.submission_id),
        qr = COALESCE(excluded.qr, einv_documents.qr),
        verification_url = COALESCE(excluded.verification_url, einv_documents.verification_url),
        signed_payload = COALESCE(excluded.signed_payload, einv_documents.signed_payload),
        tax_snapshot_json = COALESCE(excluded.tax_snapshot_json, einv_documents.tax_snapshot_json),
        errors_json = excluded.errors_json,
        warnings_json = excluded.warnings_json,
        attempts = excluded.attempts,
        next_attempt_at = excluded.next_attempt_at,
        deadline_at = COALESCE(excluded.deadline_at, einv_documents.deadline_at),
        submitted_at = COALESCE(excluded.submitted_at, einv_documents.submitted_at),
        cancelled_at = COALESCE(excluded.cancelled_at, einv_documents.cancelled_at),
        cancel_reason = COALESCE(excluded.cancel_reason, einv_documents.cancel_reason),
        updated_at = excluded.updated_at
    `).run(
      id,
      doc.sourceType,
      doc.sourceId,
      doc.sourceNumber || existing?.sourceNumber || "",
      doc.branchId,
      doc.platform,
      doc.environment,
      doc.docType || existing?.docType || "invoice",
      doc.docSubtype || existing?.docSubtype || "simplified",
      doc.status || existing?.status || "queued",
      doc.icv ?? existing?.icv ?? null,
      doc.pih ?? existing?.pih ?? null,
      doc.invoiceHash ?? existing?.invoiceHash ?? null,
      doc.uuid ?? existing?.uuid ?? null,
      doc.longId ?? existing?.longId ?? null,
      doc.submissionId ?? existing?.submissionId ?? null,
      doc.qr ?? existing?.qr ?? null,
      doc.verificationUrl ?? existing?.verificationUrl ?? null,
      doc.signedPayload ?? existing?.signedPayload ?? null,
      doc.taxSnapshot ? JSON.stringify(doc.taxSnapshot) : (existing?.taxSnapshot ? JSON.stringify(existing.taxSnapshot) : null),
      JSON.stringify(doc.errors || []),
      JSON.stringify(doc.warnings || []),
      Number(doc.attempts ?? existing?.attempts ?? 0),
      doc.nextAttemptAt ?? null,
      doc.deadlineAt ?? existing?.deadlineAt ?? null,
      doc.submittedAt ?? existing?.submittedAt ?? null,
      doc.cancelledAt ?? existing?.cancelledAt ?? null,
      doc.cancelReason ?? existing?.cancelReason ?? null,
      existing?.createdAt || now,
      now,
    );
    return getDocumentById(id);
  }

  function getDocumentById(id) {
    const row = db.prepare("SELECT * FROM einv_documents WHERE id = ?").get(id);
    return hydrateDocument(row);
  }

  function getDocumentBySource(sourceType, sourceId, platform, environment) {
    if (platform && environment) {
      const row = db.prepare(
        "SELECT * FROM einv_documents WHERE source_type = ? AND source_id = ? AND platform = ? AND environment = ?",
      ).get(sourceType, sourceId, platform, environment);
      return hydrateDocument(row);
    }
    const row = db.prepare(
      "SELECT * FROM einv_documents WHERE source_type = ? AND source_id = ? ORDER BY updated_at DESC LIMIT 1",
    ).get(sourceType, sourceId);
    return hydrateDocument(row);
  }

  function getDocumentsForSource(sourceType, sourceId) {
    const rows = db.prepare(
      "SELECT * FROM einv_documents WHERE source_type = ? AND source_id = ? ORDER BY updated_at DESC",
    ).all(sourceType, sourceId);
    return rows.map(hydrateDocument);
  }

  function listDocuments(filters = {}) {
    const clauses = [];
    const params = [];
    if (filters.branchId) { clauses.push("branch_id = ?"); params.push(filters.branchId); }
    if (filters.platform) { clauses.push("platform = ?"); params.push(filters.platform); }
    if (filters.environment) { clauses.push("environment = ?"); params.push(filters.environment); }
    if (filters.status) { clauses.push("status = ?"); params.push(filters.status); }
    if (filters.dateFrom) { clauses.push("created_at >= ?"); params.push(filters.dateFrom); }
    if (filters.dateTo) { clauses.push("created_at <= ?"); params.push(`${filters.dateTo}T23:59:59.999Z`); }
    if (filters.search) {
      const like = `%${filters.search}%`;
      clauses.push("(source_number LIKE ? OR uuid LIKE ? OR submission_id LIKE ? OR source_id LIKE ?)");
      params.push(like, like, like, like);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = Math.min(Math.max(Number(filters.limit) || 100, 1), 500);
    const offset = Math.max(Number(filters.offset) || 0, 0);
    const total = Number(db.prepare(`SELECT COUNT(*) as c FROM einv_documents ${where}`).get(...params)?.c || 0);
    const rows = db.prepare(
      `SELECT * FROM einv_documents ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ).all(...params, limit, offset);
    return { total, items: rows.map((r) => toDocumentSummary(hydrateDocument(r))) };
  }

  function listDueQueueDocuments(nowIso = new Date().toISOString(), limit = 25) {
    const rows = db.prepare(`
      SELECT * FROM einv_documents
      WHERE status IN ('queued', 'failed_retryable')
        AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
      ORDER BY created_at ASC
      LIMIT ?
    `).all(nowIso, limit);
    return rows.map(hydrateDocument);
  }

  function getStats(filters = {}) {
    const clauses = [];
    const params = [];
    if (filters.branchId) { clauses.push("branch_id = ?"); params.push(filters.branchId); }
    if (filters.platform) { clauses.push("platform = ?"); params.push(filters.platform); }
    if (filters.environment) { clauses.push("environment = ?"); params.push(filters.environment); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = db.prepare(`SELECT status, COUNT(*) as count FROM einv_documents ${where} GROUP BY status`).all(...params);
    const counts = {};
    for (const row of rows) counts[row.status] = Number(row.count);

    const nowIso = new Date().toISOString();
    const soonIso = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
    const overdueWhere = clauses.length ? `${where} AND` : "WHERE";
    const overdueCount = Number(
      db.prepare(`
        SELECT COUNT(*) as c FROM einv_documents
        ${overdueWhere} status IN ('queued', 'failed_retryable', 'rejected', 'invalid')
          AND deadline_at IS NOT NULL AND deadline_at <= ?
      `).get(...params, nowIso)?.c || 0,
    );
    const nearDeadlineCount = Number(
      db.prepare(`
        SELECT COUNT(*) as c FROM einv_documents
        ${overdueWhere} status IN ('queued', 'failed_retryable')
          AND deadline_at IS NOT NULL AND deadline_at > ? AND deadline_at <= ?
      `).get(...params, nowIso, soonIso)?.c || 0,
    );
    return { counts, overdueCount, nearDeadlineCount };
  }

  function isFiscallyLocked(sourceId, sourceType = "salesInvoice") {
    const row = db.prepare(
      "SELECT status FROM einv_documents WHERE source_type = ? AND source_id = ? AND status IN ('valid', 'cleared', 'reported') LIMIT 1",
    ).get(sourceType, sourceId);
    return Boolean(row);
  }

  function recordEvent({ documentId = null, branchId, platform, environment, eventType, message, knownSecrets = [] }) {
    const id = `eevt_${crypto.randomUUID()}`;
    const safeMsg = redactText(String(message || "").slice(0, 1000), knownSecrets);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO einv_events (id, document_id, branch_id, platform, environment, event_type, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, documentId, branchId || "default", platform, environment, eventType, safeMsg, now);
    return id;
  }

  function listEvents(documentId, limit = 50) {
    return db.prepare(
      "SELECT id, document_id as documentId, branch_id as branchId, platform, environment, event_type as eventType, message, created_at as createdAt FROM einv_events WHERE document_id = ? ORDER BY created_at DESC LIMIT ?",
    ).all(documentId, limit);
  }

  return {
    getConfig,
    listConfigs,
    getActiveConfigForBranch,
    saveConfig,
    getChainState,
    allocateChainSlotAndSeal,
    upsertDocument,
    getDocumentById,
    getDocumentBySource,
    getDocumentsForSource,
    listDocuments,
    listDueQueueDocuments,
    getStats,
    isFiscallyLocked,
    recordEvent,
    listEvents,
  };
}

module.exports = {
  ZATCA_GENESIS_PIH,
  LOCKED_FISCAL_STATUSES,
  ensureEInvoicingSchema,
  createEInvoicingStore,
  toDocumentSummary,
  runImmediateTransaction,
};
