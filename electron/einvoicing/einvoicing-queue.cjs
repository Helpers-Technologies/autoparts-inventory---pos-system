"use strict";

// Idempotent Offline Retry Queue for E-Invoicing.
// Ensures POS sales never block when offline, retries transient network/5xx errors
// with exponential backoff, and tracks statutory submission deadlines:
// - ZATCA Reporting (B2C): 24 hours from issue
// - ETA e-Invoice: 7 days from issue (cancellation window: 3 days)

const BACKOFF_SECONDS = [30, 120, 300, 900, 1800, 3600];
const MAX_AUTO_ATTEMPTS = 8;

function computeDeadlineIso(platform, docSubtype, issuedAtIso = new Date().toISOString()) {
  const baseMs = Date.parse(issuedAtIso) || Date.now();
  if (platform === "zatca") {
    // ZATCA Simplified B2C must be reported within 24 hours; Standard B2B requires clearance immediately
    const hours = docSubtype === "standard" ? 1 : 24;
    return new Date(baseMs + hours * 60 * 60 * 1000).toISOString();
  }
  // Egypt ETA: 7 days submission window (receipts: 24h)
  const hours = docSubtype === "receipt" ? 24 : 7 * 24;
  return new Date(baseMs + hours * 60 * 60 * 1000).toISOString();
}

function nextBackoffIso(attempts, nowMs = Date.now()) {
  const idx = Math.min(Math.max(Number(attempts) - 1, 0), BACKOFF_SECONDS.length - 1);
  return new Date(nowMs + BACKOFF_SECONDS[idx] * 1000).toISOString();
}

function createEInvoicingQueue({ store, processDocument, intervalMs = 60_000 }) {
  let timer = null;
  let running = false;

  function enqueue({
    sourceType = "salesInvoice",
    sourceId,
    sourceNumber = "",
    branchId = "default",
    platform,
    environment,
    docType = "invoice",
    docSubtype = "simplified",
    issuedAt,
  }) {
    // Idempotent: if already accepted (valid/cleared/reported) or queued, preserve existing record
    const existing = store.getDocumentBySource(sourceType, sourceId, platform, environment);
    if (existing && ["valid", "cleared", "reported", "submitting"].includes(existing.status)) {
      return { enqueued: false, reason: "already_processed", document: existing };
    }
    const deadlineAt = existing?.deadlineAt || computeDeadlineIso(platform, docSubtype, issuedAt);
    const doc = store.upsertDocument({
      sourceType,
      sourceId,
      sourceNumber,
      branchId,
      platform,
      environment,
      docType,
      docSubtype,
      status: "queued",
      attempts: existing?.attempts || 0,
      nextAttemptAt: new Date().toISOString(),
      deadlineAt,
      errors: existing?.errors || [],
      warnings: existing?.warnings || [],
    });
    store.recordEvent({
      documentId: doc.id,
      branchId,
      platform,
      environment,
      eventType: "enqueued",
      message: `Queued ${sourceType} ${sourceNumber || sourceId}`,
    });
    return { enqueued: true, document: doc };
  }

  async function processOne(documentId, options = {}) {
    const doc = store.getDocumentById(documentId);
    if (!doc) return { ok: false, error: "document_not_found" };
    if (["valid", "cleared", "reported", "cancelled"].includes(doc.status) && !options.force) {
      return { ok: true, skipped: true, document: doc };
    }

    const attempts = doc.attempts + 1;
    store.upsertDocument({
      ...doc,
      status: "submitting",
      attempts,
      nextAttemptAt: null,
    });

    try {
      const outcome = await processDocument(doc, options);
      if (outcome.retryable) {
        const exhausted = attempts >= MAX_AUTO_ATTEMPTS;
        const updated = store.upsertDocument({
          ...doc,
          ...outcome.patch,
          status: "failed_retryable",
          attempts,
          nextAttemptAt: exhausted ? null : nextBackoffIso(attempts),
          errors: outcome.errors || [{ code: "retryable_error", message: outcome.error || "transient_error" }],
        });
        store.recordEvent({
          documentId: doc.id,
          branchId: doc.branchId,
          platform: doc.platform,
          environment: doc.environment,
          eventType: "retry_scheduled",
          message: outcome.error || "transient_error",
          knownSecrets: outcome.knownSecrets || [],
        });
        return { ok: false, retryable: true, error: outcome.error, document: updated };
      }

      const finalStatus = outcome.status || (outcome.ok ? "valid" : "rejected");
      const updated = store.upsertDocument({
        ...doc,
        ...outcome.patch,
        status: finalStatus,
        attempts,
        nextAttemptAt: null,
        submittedAt: outcome.ok ? (outcome.submittedAt || new Date().toISOString()) : doc.submittedAt,
        errors: outcome.errors || (outcome.ok ? [] : [{ code: "rejected", message: outcome.error || "rejected" }]),
        warnings: outcome.warnings || [],
      });
      store.recordEvent({
        documentId: doc.id,
        branchId: doc.branchId,
        platform: doc.platform,
        environment: doc.environment,
        eventType: outcome.ok ? "submitted" : "rejected",
        message: outcome.ok ? `Accepted (${finalStatus})` : (outcome.error || "rejected"),
        knownSecrets: outcome.knownSecrets || [],
      });
      return { ok: Boolean(outcome.ok), document: updated, error: outcome.error };
    } catch (err) {
      const msg = err?.message || "unexpected_queue_error";
      const updated = store.upsertDocument({
        ...doc,
        status: "failed_retryable",
        attempts,
        nextAttemptAt: attempts >= MAX_AUTO_ATTEMPTS ? null : nextBackoffIso(attempts),
        errors: [{ code: "exception", message: msg }],
      });
      store.recordEvent({
        documentId: doc.id,
        branchId: doc.branchId,
        platform: doc.platform,
        environment: doc.environment,
        eventType: "error",
        message: msg,
      });
      return { ok: false, retryable: true, error: msg, document: updated };
    }
  }

  async function drainOnce({ limit = 20, nowIso = new Date().toISOString() } = {}) {
    if (running) return { processed: 0, skipped: true };
    running = true;
    const results = [];
    try {
      const due = store.listDueQueueDocuments(nowIso, limit);
      for (const doc of due) {
        const res = await processOne(doc.id);
        results.push({ id: doc.id, ok: res.ok, status: res.document?.status, error: res.error });
      }
      return { processed: results.length, results };
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      drainOnce().catch(() => { /* errors recorded per document */ });
    }, intervalMs);
    if (typeof timer.unref === "function") timer.unref();
  }

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  return {
    enqueue,
    processOne,
    drainOnce,
    start,
    stop,
    computeDeadlineIso,
    nextBackoffIso,
  };
}

module.exports = {
  BACKOFF_SECONDS,
  MAX_AUTO_ATTEMPTS,
  computeDeadlineIso,
  nextBackoffIso,
  createEInvoicingQueue,
};
