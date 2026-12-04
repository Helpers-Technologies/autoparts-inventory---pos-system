"use strict";

// IPC registration bridge for the E-Invoicing module.
// Keeps electron/main.cjs minimal and enforces server-side RBAC + branch scope on every call.

const { branchAccessAllowed, assignedBranchId } = require("../branch-scope.cjs");
const { createSecretVault } = require("./secrets.cjs");
const { createEInvoicingService } = require("./service.cjs");
const {
  platformSchema,
  environmentSchema,
  branchIdSchema,
  saveConfigInputSchema,
  listDocumentsInputSchema,
  submitInputSchema,
  cancelInputSchema,
  zatcaOtpSchema,
} = require("./schemas.cjs");

function userCanEInvoice(user, action) {
  if (!user) return false;
  if (user.role === "owner") return true;
  const perms = user.permissions?.einvoicing;
  if (!perms) return false;
  return Boolean(perms[action]);
}

function hasPermission(user, module, action) {
  if (!user) return false;
  if (user.role === "owner") return true;
  return user.permissions?.[module]?.[action] === true;
}

function isBranchAllowedForUser(user, branchId) {
  const assigned = assignedBranchId(user);
  if (!assigned) return true;
  if (!branchId || branchId === "default") return false;
  return branchAccessAllowed(user, branchId);
}

function registerEInvoicingIpc({
  ipcMain,
  openDatabase,
  getSessionUser,
  storeIntegrationSecret,
  readIntegrationSecret,
  deleteIntegrationSecret,
  resolveSource,
  appendAudit,
  fetchImpl,
}) {
  const vault = createSecretVault({
    storeSecret: storeIntegrationSecret,
    readSecret: readIntegrationSecret,
    deleteSecret: deleteIntegrationSecret,
  });

  let serviceInstance = null;
  function getService() {
    if (!serviceInstance) {
      serviceInstance = createEInvoicingService({
        db: openDatabase(),
        vault,
        fetchImpl,
        resolveSource,
        appendAudit,
      });
      serviceInstance.queue.start();
    }
    return serviceInstance;
  }

  function assertAccess(event, action, branchId) {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, action)) return { ok: false, error: "not_authorized" };
    if (assignedBranchId(user)) {
      if (!isBranchAllowedForUser(user, branchId)) {
        return { ok: false, error: "branch_access_denied" };
      }
    } else if (branchId && branchId !== "default" && !branchAccessAllowed(user, branchId)) {
      return { ok: false, error: "branch_access_denied" };
    }
    return { ok: true, user };
  }

  ipcMain.handle("einvoicing:get-overview", (event, payload) => {
    const branchId = String(payload?.branchId || "").trim() || assignedBranchId(getSessionUser(event)) || "default";
    const auth = assertAccess(event, "view", branchId);
    if (!auth.ok) return auth;
    const svc = getService();
    const active = svc.store.getActiveConfigForBranch(branchId);
    const stats = svc.store.getStats({ branchId: branchId === "default" ? undefined : branchId });
    return {
      ok: true,
      branchId,
      active: active ? { platform: active.platform, environment: active.environment, enabled: active.enabled } : null,
      stats,
    };
  });

  ipcMain.handle("einvoicing:get-config", (event, payload) => {
    const branchId = branchIdSchema.safeParse(payload?.branchId || "default");
    const platform = platformSchema.safeParse(payload?.platform);
    const environment = environmentSchema.safeParse(payload?.environment);
    if (!branchId.success || !platform.success || !environment.success) {
      return { ok: false, error: "invalid_config_scope" };
    }
    const auth = assertAccess(event, "view", branchId.data);
    if (!auth.ok) return auth;
    const svc = getService();
    return {
      ok: true,
      data: svc.sanitizeConfigForRenderer(branchId.data, platform.data, environment.data),
    };
  });

  ipcMain.handle("einvoicing:save-config", (event, payload) => {
    const parsed = saveConfigInputSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: "invalid_config_payload" };
    const auth = assertAccess(event, "configure", parsed.data.branchId);
    if (!auth.ok) return auth;
    try {
      return getService().saveConfig({ ...parsed.data, actor: auth.user });
    } catch (err) {
      return { ok: false, error: err?.message || "save_config_failed" };
    }
  });

  ipcMain.handle("einvoicing:test-connection", async (event, payload) => {
    const branchId = branchIdSchema.safeParse(payload?.branchId || "default");
    const platform = platformSchema.safeParse(payload?.platform);
    const environment = environmentSchema.safeParse(payload?.environment);
    if (!branchId.success || !platform.success || !environment.success) {
      return { ok: false, error: "invalid_config_scope" };
    }
    const auth = assertAccess(event, "configure", branchId.data);
    if (!auth.ok) return auth;
    return getService().testConnection({
      branchId: branchId.data,
      platform: platform.data,
      environment: environment.data,
    });
  });

  ipcMain.handle("einvoicing:zatca:generate-csr", async (event, payload) => {
    const branchId = branchIdSchema.safeParse(payload?.branchId || "default");
    const environment = environmentSchema.safeParse(payload?.environment);
    if (!branchId.success || !environment.success) return { ok: false, error: "invalid_scope" };
    const auth = assertAccess(event, "configure", branchId.data);
    if (!auth.ok) return auth;
    try {
      return await getService().zatcaGenerateCsr({
        branchId: branchId.data,
        environment: environment.data,
        actor: auth.user,
      });
    } catch (err) {
      return { ok: false, error: err?.message || "csr_generation_failed" };
    }
  });

  ipcMain.handle("einvoicing:zatca:onboard-compliance", async (event, payload) => {
    const parsed = zatcaOtpSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message || "invalid_otp" };
    const auth = assertAccess(event, "configure", parsed.data.branchId);
    if (!auth.ok) return auth;
    return getService().zatcaOnboardCompliance({ ...parsed.data, actor: auth.user });
  });

  ipcMain.handle("einvoicing:zatca:run-compliance-checks", async (event, payload) => {
    const branchId = branchIdSchema.safeParse(payload?.branchId || "default");
    const environment = environmentSchema.safeParse(payload?.environment);
    if (!branchId.success || !environment.success) return { ok: false, error: "invalid_scope" };
    const auth = assertAccess(event, "configure", branchId.data);
    if (!auth.ok) return auth;
    return getService().zatcaRunComplianceChecks({
      branchId: branchId.data,
      environment: environment.data,
    });
  });

  ipcMain.handle("einvoicing:zatca:onboard-production", async (event, payload) => {
    const branchId = branchIdSchema.safeParse(payload?.branchId || "default");
    const environment = environmentSchema.safeParse(payload?.environment);
    if (!branchId.success || !environment.success) return { ok: false, error: "invalid_scope" };
    const auth = assertAccess(event, "configure", branchId.data);
    if (!auth.ok) return auth;
    return getService().zatcaOnboardProduction({
      branchId: branchId.data,
      environment: environment.data,
      actor: auth.user,
    });
  });

  ipcMain.handle("einvoicing:list-documents", (event, payload) => {
    const parsed = listDocumentsInputSchema.safeParse(payload || {});
    if (!parsed.success) return { ok: false, error: "invalid_filter" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "view")) return { ok: false, error: "not_authorized" };
    const forcedBranch = assignedBranchId(user);
    const branchId = forcedBranch || parsed.data.branchId || undefined;
    const svc = getService();
    const list = svc.store.listDocuments({ ...parsed.data, branchId });
    const stats = svc.store.getStats({
      branchId,
      platform: parsed.data.platform,
      environment: parsed.data.environment,
    });
    return { ok: true, ...list, stats };
  });

  ipcMain.handle("einvoicing:get-source-status", (event, payload) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "view") && !hasPermission(user, "salesInvoices", "view")) {
      return { ok: false, error: "not_authorized" };
    }
    const sourceType = payload?.sourceType === "salesReturn" ? "salesReturn" : "salesInvoice";
    const sourceId = String(payload?.sourceId || "").trim();
    if (!sourceId) return { ok: false, error: "invalid_source_id" };
    const svc = getService();
    const documents = svc.getDocumentsForSource(sourceType, sourceId);
    if (assignedBranchId(user)) {
      const resolved = typeof resolveSource === "function" ? resolveSource(sourceType, sourceId) : null;
      const resolvedBranch = resolved?.source?.branchId || resolved?.originalInvoice?.branchId || documents[0]?.branchId || "default";
      if (!isBranchAllowedForUser(user, resolvedBranch)) {
        return { ok: false, error: "branch_access_denied" };
      }
      if (documents.some((doc) => !isBranchAllowedForUser(user, doc.branchId))) {
        return { ok: false, error: "branch_access_denied" };
      }
    }
    const locked = svc.isFiscallyLocked(sourceId, sourceType);
    return { ok: true, locked, documents, primary: documents[0] || null };
  });

  ipcMain.handle("einvoicing:submit", async (event, payload) => {
    const parsed = submitInputSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: "invalid_submit_payload" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "submit")) return { ok: false, error: "not_authorized" };
    const svc = getService();
    const resolved = resolveSource(parsed.data.sourceType, parsed.data.sourceId);
    if (!resolved?.source) return { ok: false, error: "source_not_found" };
    const docBranch = resolved.source.branchId || resolved.originalInvoice?.branchId || "default";
    if (!isBranchAllowedForUser(user, docBranch)) {
      return { ok: false, error: "branch_access_denied" };
    }
    return svc.submitSource({ ...parsed.data, branchId: docBranch, actor: user });
  });

  ipcMain.handle("einvoicing:submit-batch", async (event, payload) => {
    const ids = Array.isArray(payload?.documentIds) ? payload.documentIds.map(String).slice(0, 100) : [];
    if (!ids.length) return { ok: false, error: "empty_batch" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "submit")) return { ok: false, error: "not_authorized" };
    const svc = getService();
    // Enforce branch scope on every document in batch
    for (const id of ids) {
      const doc = svc.store.getDocumentById(id);
      if (doc && !isBranchAllowedForUser(user, doc.branchId)) {
        return { ok: false, error: "branch_access_denied" };
      }
    }
    return svc.submitBatchByIds({ documentIds: ids, actor: user });
  });

  ipcMain.handle("einvoicing:retry", async (event, payload) => {
    const documentId = String(payload?.documentId || "").trim();
    if (!documentId) return { ok: false, error: "invalid_document_id" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "submit")) return { ok: false, error: "not_authorized" };
    const svc = getService();
    const doc = svc.store.getDocumentById(documentId);
    if (!doc) return { ok: false, error: "document_not_found" };
    if (!isBranchAllowedForUser(user, doc.branchId)) {
      return { ok: false, error: "branch_access_denied" };
    }
    const res = await svc.queue.processOne(documentId);
    return { ok: res.ok, retryable: Boolean(res.retryable), error: res.error, document: res.document };
  });

  ipcMain.handle("einvoicing:check-status", async (event, payload) => {
    const documentId = String(payload?.documentId || "").trim();
    if (!documentId) return { ok: false, error: "invalid_document_id" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "view")) return { ok: false, error: "not_authorized" };
    const svc = getService();
    const doc = svc.store.getDocumentById(documentId);
    if (!doc) return { ok: false, error: "document_not_found" };
    if (!isBranchAllowedForUser(user, doc.branchId)) {
      return { ok: false, error: "branch_access_denied" };
    }
    return svc.checkDocumentStatus(documentId);
  });

  ipcMain.handle("einvoicing:cancel", async (event, payload) => {
    const parsed = cancelInputSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: "invalid_cancel_payload" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "cancel")) return { ok: false, error: "not_authorized" };
    const svc = getService();
    const doc = svc.store.getDocumentById(parsed.data.documentId);
    if (!doc) return { ok: false, error: "document_not_found" };
    if (!isBranchAllowedForUser(user, doc.branchId)) {
      return { ok: false, error: "branch_access_denied" };
    }
    return svc.cancelDocument({ ...parsed.data, actor: user });
  });

  ipcMain.handle("einvoicing:drain-queue", async (event) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authenticated" };
    if (!userCanEInvoice(user, "submit")) return { ok: false, error: "not_authorized" };
    const svc = getService();
    const scopedBranch = assignedBranchId(user);
    if (scopedBranch) {
      const due = svc.store.listDueQueueDocuments(new Date().toISOString(), 200)
        .filter((doc) => doc.branchId === scopedBranch)
        .slice(0, 20);
      const results = [];
      for (const doc of due) {
        const res = await svc.queue.processOne(doc.id);
        results.push({ id: doc.id, ok: res.ok, status: res.document?.status, error: res.error });
      }
      return { ok: true, processed: results.length, results };
    }
    return { ok: true, ...(await svc.queue.drainOnce()) };
  });

  return {
    getService,
    isFiscallyLocked: (invoiceId, sourceType = "salesInvoice") => {
      try { return getService().isFiscallyLocked(invoiceId, sourceType); }
      catch { return false; }
    },
    enqueueSaleIfEnabled: (invoice) => {
      try { return getService().enqueueSaleIfEnabled(invoice); }
      catch { return null; }
    },
    stop: () => {
      if (serviceInstance) serviceInstance.queue.stop();
    },
  };
}

module.exports = { registerEInvoicingIpc, userCanEInvoice };
