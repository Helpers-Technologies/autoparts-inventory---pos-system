"use strict";

// High-level E-Invoicing orchestration service.
// Coordinates store, secret vault, offline retry queue, ZATCA & ETA providers,
// source invoice/return/customer/product resolution, and AuditLog emission.

const crypto = require("node:crypto");
const { createEInvoicingStore, toDocumentSummary } = require("./einvoicing-store.cjs");
const { createEInvoicingQueue } = require("./einvoicing-queue.cjs");
const { createZatcaProvider } = require("./zatca-sa-provider.cjs");
const { createEtaProvider } = require("./eta-eg-provider.cjs");
const { zatcaConfigSchema, etaConfigSchema } = require("./schemas.cjs");

const ZATCA_SECRET_KEYS = [
  "privateKey",
  "csrPem",
  "complianceBinarySecurityToken",
  "complianceSecret",
  "productionBinarySecurityToken",
  "productionSecret",
];

const ETA_SECRET_KEYS = [
  "clientSecret",
  "usbPin",
  "signerSharedSecret",
];

function createEInvoicingService({
  db,
  vault,
  fetchImpl,
  resolveSource,
  appendAudit,
  queueIntervalMs = 60_000,
}) {
  const store = createEInvoicingStore(db);
  const providers = {
    zatca: createZatcaProvider({ fetchImpl }),
    eta: createEtaProvider({ fetchImpl }),
  };

  function getProvider(platform) {
    const provider = providers[platform];
    if (!provider) throw new Error(`unknown_einvoicing_platform:${platform}`);
    return provider;
  }

  function sanitizeConfigForRenderer(branchId, platform, environment) {
    const stored = store.getConfig(branchId, platform, environment);
    const schema = platform === "zatca" ? zatcaConfigSchema : etaConfigSchema;
    const defaults = schema.parse({});
    const config = { ...defaults, ...(stored?.config || {}) };
    const scope = { branchId, platform, environment };
    const secretNames = platform === "zatca" ? ZATCA_SECRET_KEYS : ETA_SECRET_KEYS;
    const secretsStatus = vault.statusForRenderer(scope, secretNames);
    const chain = store.getChainState(branchId, platform, environment);

    return {
      branchId,
      platform,
      environment,
      enabled: Boolean(stored?.enabled),
      config,
      secrets: secretsStatus,
      chain: { icv: chain.icv, pih: chain.pih, updatedAt: chain.updatedAt },
      updatedAt: stored?.updatedAt || null,
    };
  }

  function saveConfig({ branchId, platform, environment, config, secrets, productionConfirmed, actor }) {
    const schema = platform === "zatca" ? zatcaConfigSchema : etaConfigSchema;
    const current = store.getConfig(branchId, platform, environment)?.config || {};
    const merged = schema.parse({ ...current, ...(config || {}) });

    // Require explicit double-confirmation before enabling production
    if (environment === "production" && merged.enabled && !current.enabled && !productionConfirmed) {
      return { ok: false, error: "production_double_confirmation_required" };
    }

    const scope = { branchId, platform, environment };
    // Persist any updated secrets safely in safeStorage vault
    if (secrets && typeof secrets === "object") {
      if (secrets.clientSecret !== undefined && String(secrets.clientSecret).trim()) {
        vault.set(scope, "clientSecret", secrets.clientSecret);
      }
      if (secrets.usbPin !== undefined && String(secrets.usbPin).trim()) {
        vault.set(scope, "usbPin", secrets.usbPin);
      }
      if (secrets.signerSharedSecret !== undefined && String(secrets.signerSharedSecret).trim()) {
        vault.set(scope, "signerSharedSecret", secrets.signerSharedSecret);
      }
    }

    const provider = getProvider(platform);
    if (merged.enabled) {
      const validation = provider.validateConfig(merged, scope, vault);
      if (!validation.valid) {
        return { ok: false, error: "invalid_config", validationErrors: validation.errors };
      }
    }

    store.saveConfig(branchId, platform, environment, merged);
    store.recordEvent({
      branchId,
      platform,
      environment,
      eventType: "config_saved",
      message: `Config saved (enabled=${merged.enabled})`,
    });
    if (typeof appendAudit === "function" && actor) {
      appendAudit({
        action: "einvoicing_configured",
        entityLabel: `${platform.toUpperCase()} (${environment}) - ${branchId}`,
        userId: actor.id,
        userName: actor.name,
      });
    }

    return { ok: true, data: sanitizeConfigForRenderer(branchId, platform, environment) };
  }

  async function testConnection({ branchId, platform, environment }) {
    const stored = store.getConfig(branchId, platform, environment);
    const scope = { branchId, platform, environment };
    const provider = getProvider(platform);
    const result = await provider.testConnection({ scope, config: stored?.config || {}, vault });
    if (stored) {
      store.saveConfig(branchId, platform, environment, {
        ...stored.config,
        lastTestedAt: new Date().toISOString(),
        lastTestOk: Boolean(result.ok),
      });
    }
    return result;
  }

  async function buildAndSignDocument(doc, docMode = "auto") {
    const scope = { branchId: doc.branchId, platform: doc.platform, environment: doc.environment };
    const storedCfg = store.getConfig(doc.branchId, doc.platform, doc.environment)
      || store.getConfig("default", doc.platform, doc.environment);
    if (!storedCfg) {
      throw new Error(`einvoicing_not_configured:${doc.platform}:${doc.environment}`);
    }
    const config = storedCfg.config;
    const provider = getProvider(doc.platform);

    const resolved = typeof resolveSource === "function"
      ? resolveSource(doc.sourceType, doc.sourceId)
      : null;
    if (!resolved || !resolved.source) {
      throw new Error(`einvoicing_source_not_found:${doc.sourceType}:${doc.sourceId}`);
    }

    const { source, customer, productsById, originalInvoice } = resolved;
    const docType = doc.sourceType === "salesReturn" ? "credit_note" : "invoice";
    const originalEinv = originalInvoice
      ? store.getDocumentBySource("salesInvoice", originalInvoice.id, doc.platform, doc.environment)
      : null;

    let subtype = doc.docSubtype || "simplified";
    if (docMode === "b2b") subtype = "standard";
    else if (docMode === "b2c") subtype = "simplified";
    else if (docMode === "receipt") subtype = "receipt";
    else if (docMode === "invoice") subtype = customer?.taxId ? "standard" : "simplified";
    else if (docMode === "auto") {
      if (doc.platform === "eta" && config.enableEReceipt && !customer?.taxId) subtype = "receipt";
      else subtype = customer?.taxId ? "standard" : "simplified";
    }

    // If document already has a sealed signedPayload & icv, reuse it (idempotent retry!)
    if (doc.signedPayload && doc.invoiceHash) {
      return {
        signedPayload: doc.signedPayload,
        invoiceHash: doc.invoiceHash,
        icv: doc.icv,
        pih: doc.pih,
        uuid: doc.uuid,
        qr: doc.qr,
        verificationUrl: doc.verificationUrl,
        taxSnapshot: doc.taxSnapshot,
        docType: doc.docType,
        docSubtype: doc.docSubtype,
      };
    }

    // ZATCA & ETA e-Receipt use atomic ICV/PIH chain sealing inside an immediate SQLite transaction
    if (doc.platform === "zatca") {
      const sealed = store.allocateChainSlotAndSeal(
        doc.branchId,
        doc.platform,
        doc.environment,
        ({ icv, pih }) => {
          const built = provider.buildDocument({
            source,
            customer,
            productsById,
            config,
            docType,
            docSubtype: subtype,
            icv,
            pih,
            uuid: doc.uuid || crypto.randomUUID(),
            originalInvoiceNumber: originalInvoice?.invoiceNumber || source.originalInvoiceNumber,
            instructionNote: source.notes,
          });
          const signed = provider.signDocument({ builtDocument: built, scope, config, vault });
          return {
            ...signed,
            taxSnapshot: built.tax,
            docType,
            docSubtype: built.docSubtype,
          };
        },
      );
      return sealed;
    }

    // ETA e-Invoice or e-Receipt
    const chain = store.getChainState(doc.branchId, doc.platform, doc.environment);
    const built = provider.buildDocument({
      source,
      customer,
      productsById,
      config,
      docType,
      docSubtype: subtype,
      pih: chain.icv > 0 ? chain.pih : "",
      originalUuid: originalEinv?.uuid || undefined,
      scope,
    });
    const signed = await provider.signDocument({ builtDocument: built, scope, config, vault });
    if (built.kind === "ereceipt") {
      store.allocateChainSlotAndSeal(doc.branchId, doc.platform, doc.environment, () => ({
        invoiceHash: signed.uuid,
      }));
    }
    return {
      ...signed,
      taxSnapshot: built.tax,
      docType,
      docSubtype: built.docSubtype,
    };
  }

  async function processDocument(doc, options = {}) {
    const scope = { branchId: doc.branchId, platform: doc.platform, environment: doc.environment };
    const storedCfg = store.getConfig(doc.branchId, doc.platform, doc.environment)
      || store.getConfig("default", doc.platform, doc.environment);
    if (!storedCfg) {
      return { ok: false, retryable: false, status: "rejected", error: "einvoicing_not_configured" };
    }
    const provider = getProvider(doc.platform);

    const sealed = await buildAndSignDocument(doc, options.docMode || "auto");
    const preparedDoc = store.upsertDocument({
      ...doc,
      docType: sealed.docType || doc.docType,
      docSubtype: sealed.docSubtype || doc.docSubtype,
      icv: sealed.icv ?? doc.icv,
      pih: sealed.pih ?? doc.pih,
      invoiceHash: sealed.invoiceHash ?? doc.invoiceHash,
      uuid: sealed.uuid ?? doc.uuid,
      qr: sealed.qr ?? doc.qr,
      verificationUrl: sealed.verificationUrl ?? doc.verificationUrl,
      signedPayload: sealed.signedPayload,
      taxSnapshot: sealed.taxSnapshot ?? doc.taxSnapshot,
      status: "submitting",
    });

    const outcome = await provider.submitDocument({
      document: preparedDoc,
      scope,
      config: storedCfg.config,
      vault,
    });

    return {
      ...outcome,
      patch: {
        docType: preparedDoc.docType,
        docSubtype: preparedDoc.docSubtype,
        icv: preparedDoc.icv,
        pih: preparedDoc.pih,
        invoiceHash: preparedDoc.invoiceHash,
        uuid: preparedDoc.uuid,
        qr: preparedDoc.qr,
        verificationUrl: preparedDoc.verificationUrl,
        signedPayload: preparedDoc.signedPayload,
        taxSnapshot: preparedDoc.taxSnapshot,
        ...(outcome.patch || {}),
      },
    };
  }

  const queue = createEInvoicingQueue({
    store,
    processDocument,
    intervalMs: queueIntervalMs,
  });

  function resolveBranchTarget(branchId, explicitPlatform, explicitEnvironment) {
    const bid = branchId || "default";
    if (explicitPlatform && explicitEnvironment) {
      const cfg = store.getConfig(bid, explicitPlatform, explicitEnvironment)
        || store.getConfig("default", explicitPlatform, explicitEnvironment);
      return cfg ? { branchId: cfg.branchId, platform: cfg.platform, environment: cfg.environment, config: cfg.config, enabled: cfg.enabled } : null;
    }
    return store.getActiveConfigForBranch(bid);
  }

  /**
   * Non-blocking hook called right after `sales:create` commits.
   * Never throws or delays POS checkout.
   */
  function enqueueSaleIfEnabled(invoice) {
    try {
      const branchId = invoice?.branchId || "default";
      const active = store.getActiveConfigForBranch(branchId);
      if (!active || !active.enabled || active.config.autoEnqueue === false) return null;
      const result = queue.enqueue({
        sourceType: "salesInvoice",
        sourceId: invoice.id,
        sourceNumber: invoice.invoiceNumber || "",
        branchId: active.branchId,
        platform: active.platform,
        environment: active.environment,
        docType: "invoice",
        docSubtype: active.platform === "eta" && active.config.enableEReceipt ? "receipt" : "simplified",
        issuedAt: invoice.createdAt || invoice.date,
      });
      if (active.config.autoSubmit && result.document?.id) {
        queue.processOne(result.document.id).catch(() => { /* retryable via queue */ });
      }
      return result;
    } catch {
      return null;
    }
  }

  async function submitSource({ sourceType = "salesInvoice", sourceId, branchId, platform, environment, docMode = "auto", actor }) {
    const resolved = typeof resolveSource === "function" ? resolveSource(sourceType, sourceId) : null;
    if (!resolved?.source) return { ok: false, error: "source_not_found" };
    const effectiveBranchId = branchId || resolved.source.branchId || "default";
    const target = resolveBranchTarget(effectiveBranchId, platform, environment);
    if (!target) return { ok: false, error: "einvoicing_not_configured" };

    const enq = queue.enqueue({
      sourceType,
      sourceId,
      sourceNumber: resolved.source.invoiceNumber || resolved.source.returnNumber || "",
      branchId: target.branchId,
      platform: target.platform,
      environment: target.environment,
      docType: sourceType === "salesReturn" ? "credit_note" : "invoice",
      docSubtype: docMode === "b2b" ? "standard" : docMode === "receipt" ? "receipt" : "simplified",
      issuedAt: resolved.source.createdAt || resolved.source.date,
    });

    const outcome = await queue.processOne(enq.document.id, { docMode });
    if (outcome.ok && typeof appendAudit === "function" && actor) {
      appendAudit({
        action: "einvoicing_submitted",
        entityLabel: `${resolved.source.invoiceNumber || resolved.source.returnNumber || sourceId} (${target.platform.toUpperCase()})`,
        userId: actor.id,
        userName: actor.name,
      });
    }
    return {
      ok: outcome.ok,
      retryable: Boolean(outcome.retryable),
      error: outcome.error,
      document: toDocumentSummary(outcome.document),
    };
  }

  async function submitBatchByIds({ documentIds, actor }) {
    const results = [];
    for (const id of documentIds) {
      const outcome = await queue.processOne(id);
      if (outcome.ok && typeof appendAudit === "function" && actor) {
        appendAudit({
          action: "einvoicing_submitted",
          entityLabel: `${outcome.document?.sourceNumber || id} (${outcome.document?.platform?.toUpperCase()})`,
          userId: actor.id,
          userName: actor.name,
        });
      }
      results.push({
        id,
        ok: outcome.ok,
        status: outcome.document?.status,
        error: outcome.error,
      });
    }
    return { ok: results.every((r) => r.ok), results };
  }

  async function checkDocumentStatus(documentId) {
    const doc = store.getDocumentById(documentId);
    if (!doc) return { ok: false, error: "document_not_found" };
    const storedCfg = store.getConfig(doc.branchId, doc.platform, doc.environment)
      || store.getConfig("default", doc.platform, doc.environment);
    if (!storedCfg) return { ok: false, error: "einvoicing_not_configured" };
    const provider = getProvider(doc.platform);
    const scope = { branchId: doc.branchId, platform: doc.platform, environment: doc.environment };
    const res = await provider.checkStatus({ document: doc, scope, config: storedCfg.config, vault });
    if (!res.ok) return res;
    const updated = store.upsertDocument({
      ...doc,
      ...(res.patch || {}),
      status: res.status || doc.status,
      errors: res.errors?.length ? res.errors : doc.errors,
    });
    return { ok: true, document: toDocumentSummary(updated) };
  }

  async function cancelDocument({ documentId, reason, actor }) {
    const doc = store.getDocumentById(documentId);
    if (!doc) return { ok: false, error: "document_not_found" };
    const storedCfg = store.getConfig(doc.branchId, doc.platform, doc.environment)
      || store.getConfig("default", doc.platform, doc.environment);
    if (!storedCfg) return { ok: false, error: "einvoicing_not_configured" };
    const provider = getProvider(doc.platform);
    const scope = { branchId: doc.branchId, platform: doc.platform, environment: doc.environment };
    const res = await provider.cancelOrCreditNote({ document: doc, reason, scope, config: storedCfg.config, vault });
    if (!res.ok) return res;
    const updated = store.upsertDocument({
      ...doc,
      status: "cancelled",
      cancelledAt: res.cancelledAt || new Date().toISOString(),
      cancelReason: reason,
    });
    store.recordEvent({
      documentId: doc.id,
      branchId: doc.branchId,
      platform: doc.platform,
      environment: doc.environment,
      eventType: "cancelled",
      message: reason,
    });
    if (typeof appendAudit === "function" && actor) {
      appendAudit({
        action: "einvoicing_cancelled",
        entityLabel: `${doc.sourceNumber || doc.sourceId} (${doc.platform.toUpperCase()})`,
        userId: actor.id,
        userName: actor.name,
      });
    }
    return { ok: true, document: toDocumentSummary(updated) };
  }

  // ZATCA Onboarding Wizard methods
  async function zatcaGenerateCsr({ branchId, environment, actor }) {
    const stored = store.getConfig(branchId, "zatca", environment);
    if (!stored) return { ok: false, error: "zatca_save_config_first" };
    const scope = { branchId, platform: "zatca", environment };
    const res = await providers.zatca.generateCsrForScope({ scope, config: stored.config, vault });
    if (res.ok) {
      store.saveConfig(branchId, "zatca", environment, {
        ...stored.config,
        egsSerialNumber: res.egsSerialNumber,
        commonName: res.commonName,
        csrGeneratedAt: res.csrGeneratedAt,
      });
      if (typeof appendAudit === "function" && actor) {
        appendAudit({
          action: "einvoicing_configured",
          entityLabel: `ZATCA CSR (${environment}) - ${branchId}`,
          userId: actor.id,
          userName: actor.name,
        });
      }
    }
    return { ...res, data: sanitizeConfigForRenderer(branchId, "zatca", environment) };
  }

  async function zatcaOnboardCompliance({ branchId, environment, otp, actor }) {
    const stored = store.getConfig(branchId, "zatca", environment);
    if (!stored) return { ok: false, error: "zatca_save_config_first" };
    const scope = { branchId, platform: "zatca", environment };
    const res = await providers.zatca.onboardCompliance({ scope, otp, vault });
    if (res.ok) {
      store.saveConfig(branchId, "zatca", environment, {
        ...stored.config,
        complianceRequestId: res.requestId,
        complianceOnboardedAt: res.onboardedAt,
      });
      if (typeof appendAudit === "function" && actor) {
        appendAudit({
          action: "einvoicing_configured",
          entityLabel: `ZATCA Compliance CSID (${environment}) - ${branchId}`,
          userId: actor.id,
          userName: actor.name,
        });
      }
    }
    return { ...res, data: sanitizeConfigForRenderer(branchId, "zatca", environment) };
  }

  async function zatcaRunComplianceChecks({ branchId, environment }) {
    const stored = store.getConfig(branchId, "zatca", environment);
    if (!stored) return { ok: false, error: "zatca_save_config_first" };
    const scope = { branchId, platform: "zatca", environment };
    const res = await providers.zatca.runComplianceChecks({ scope, config: stored.config, vault });
    if (res.ok) {
      store.saveConfig(branchId, "zatca", environment, {
        ...stored.config,
        complianceChecksPassedAt: res.checkedAt,
      });
    }
    return { ...res, data: sanitizeConfigForRenderer(branchId, "zatca", environment) };
  }

  async function zatcaOnboardProduction({ branchId, environment, actor }) {
    const stored = store.getConfig(branchId, "zatca", environment);
    if (!stored) return { ok: false, error: "zatca_save_config_first" };
    const scope = { branchId, platform: "zatca", environment };
    const res = await providers.zatca.onboardProduction({
      scope,
      complianceRequestId: stored.config?.complianceRequestId,
      vault,
    });
    if (res.ok) {
      store.saveConfig(branchId, "zatca", environment, {
        ...stored.config,
        productionRequestId: res.requestId,
        productionOnboardedAt: res.onboardedAt,
      });
      if (typeof appendAudit === "function" && actor) {
        appendAudit({
          action: "einvoicing_configured",
          entityLabel: `ZATCA Production CSID (${environment}) - ${branchId}`,
          userId: actor.id,
          userName: actor.name,
        });
      }
    }
    return { ...res, data: sanitizeConfigForRenderer(branchId, "zatca", environment) };
  }

  return {
    store,
    queue,
    providers,
    sanitizeConfigForRenderer,
    saveConfig,
    testConnection,
    enqueueSaleIfEnabled,
    submitSource,
    submitBatchByIds,
    checkDocumentStatus,
    cancelDocument,
    zatcaGenerateCsr,
    zatcaOnboardCompliance,
    zatcaRunComplianceChecks,
    zatcaOnboardProduction,
    isFiscallyLocked: (invoiceId, sourceType = "salesInvoice") => store.isFiscallyLocked(invoiceId, sourceType),
    getDocumentsForSource: (sourceType, sourceId) => store.getDocumentsForSource(sourceType, sourceId).map(toDocumentSummary),
  };
}

module.exports = { createEInvoicingService };
