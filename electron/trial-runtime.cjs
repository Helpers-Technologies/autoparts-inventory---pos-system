"use strict";
/**
 * Runtime glue for PartFlow 11.0 Trial Edition inside Electron main process.
 *
 * Keeps `electron/main.cjs` clean and modular by owning:
 * - Trial metadata file (`userData/trial-meta.json`) so switching between
 *   `real` and `demo` SQLite databases never loses the `APTRL.` token,
 *   high-water usage, or preview tier.
 * - 3-Anchor monotonic store (`createAnchorStore`).
 * - Online activation (`POST /api/trial/activate`) & silent heartbeat
 *   (`POST /api/trial/heartbeat`) against Hostinger (`try-partflow.dartecheg.com`).
 * - Computing positive collection deltas on `storage:set-batch` and enforcing
 *   `checkTrialBatchWrite` BEFORE SQLite commit.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  TRIAL_TOKEN_KEY,
  TRIAL_HIGH_WATER_KEY,
  DEMO_SANDBOX_MAX_WRITES,
  emptyUsage,
  sanitizeUsage,
  mergeHighWater,
  normalizePreviewTier,
  evaluateTrial,
  checkTrialBatchWrite,
} = require("./trial-core.cjs");
const { createAnchorStore } = require("./trial-anchors.cjs");

let TRIAL_PUBLIC_KEY_PEM = null;
let TRIAL_API_BASE_URL = "https://try-partflow.dartecheg.com/api/trial";
try {
  const cfg = require("./trial-public-key.cjs");
  TRIAL_PUBLIC_KEY_PEM = cfg.TRIAL_PUBLIC_KEY_PEM || null;
  if (cfg.TRIAL_API_BASE_URL) TRIAL_API_BASE_URL = cfg.TRIAL_API_BASE_URL;
} catch {
  // Missing local trial-public-key.cjs is non-fatal (dev builds without trial key)
}

function getTrialPublicKeyObject() {
  if (!TRIAL_PUBLIC_KEY_PEM) return null;
  try {
    return crypto.createPublicKey(TRIAL_PUBLIC_KEY_PEM);
  } catch {
    return null;
  }
}

function createTrialRuntime(deps) {
  const {
    getUserDataDir,
    getMachineCode,
    getMachineHash,
    getStableCoreHash,
    isMachineHashAccepted,
    isVirtualMachine,
    getMainWindow,
    closeActiveDatabase,
    appVersion,
  } = deps;

  function metaFilePath() {
    return path.join(getUserDataDir(), "trial-meta.json");
  }

  function readMeta() {
    try {
      const raw = fs.readFileSync(metaFilePath(), "utf8");
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeMeta(patch) {
    const prev = readMeta();
    const next = { ...prev, ...patch, updatedAt: new Date().toISOString() };
    fs.mkdirSync(path.dirname(metaFilePath()), { recursive: true });
    fs.writeFileSync(metaFilePath(), JSON.stringify(next, null, 2), "utf8");
    return next;
  }

  function getAnchorStore() {
    return createAnchorStore({
      stableCoreHash: getStableCoreHash(),
      storageGet: (key) => {
        const meta = readMeta();
        return typeof meta[key] === "string" ? meta[key] : null;
      },
      storageSet: (key, value) => {
        writeMeta({ [key]: String(value) });
      },
    });
  }

  function getWorkspaceMode() {
    const meta = readMeta();
    return meta.workspaceMode === "demo" ? "demo" : "real";
  }

  function getDatabaseFileName() {
    return getWorkspaceMode() === "demo"
      ? "autoparts-demo-sandbox.secure.sqlite"
      : "autoparts-inventory.secure.sqlite";
  }

  function evaluateCurrentTrial(persistSeen = true) {
    const pubKey = getTrialPublicKeyObject();
    const meta = readMeta();
    const token = typeof meta[TRIAL_TOKEN_KEY] === "string" ? meta[TRIAL_TOKEN_KEY] : null;
    if (!token || !pubKey) {
      return {
        active: false,
        state: "inactive",
        readOnly: false,
        tamperDetected: false,
        previewTier: normalizePreviewTier(meta.previewTier),
        workspaceMode: getWorkspaceMode(),
        usage: emptyUsage(),
        quotas: emptyUsage(),
        tourBonusClaimed: false,
        demoWritesUsed: 0,
        demoWritesMax: DEMO_SANDBOX_MAX_WRITES,
      };
    }

    const anchors = getAnchorStore();
    // Peek trialId before full verify so anchors match the exact trial
    let peekTrialId = meta.trialId || "";
    const anchorSnapshot = anchors.readAll(peekTrialId);

    const evaluated = evaluateTrial(token, {
      publicKey: pubKey,
      isMachineHashAccepted,
      currentStableCoreHash: getStableCoreHash(),
      dbUsage: anchorSnapshot.dbUsage,
      externalAnchorUsage: anchorSnapshot.externalUsage,
      serverHighWaterUsage: meta.serverHighWaterUsage || null,
      serverStatus: meta.serverStatus || null,
      serverBonusSales: Number(meta.serverBonusSales || 0),
      tourBonusClaimed: Boolean(meta.tourBonusClaimed),
      previewTier: meta.previewTier || "pro",
      workspaceMode: getWorkspaceMode(),
      lastSeenRaw: meta.lastSeenAt || null,
      persistSeen: persistSeen ? (iso) => writeMeta({ lastSeenAt: iso }) : null,
    });

    if (evaluated.active && evaluated.tamperDetected) {
      // Heal DB anchor up to high-water immediately
      anchors.writeMonotonic(evaluated.payload.trialId, evaluated.usage, meta.serverHighWaterUsage);
    }

    return {
      ...evaluated,
      demoWritesUsed: Number(meta.demoWritesUsed || 0),
      demoWritesMax: DEMO_SANDBOX_MAX_WRITES,
    };
  }

  function toPublicTrialStatus(evalResult) {
    if (!evalResult || !evalResult.active) {
      return {
        active: false,
        state: evalResult?.state || "inactive",
        readOnly: false,
        tamperDetected: Boolean(evalResult?.tamperDetected),
        previewTier: evalResult?.previewTier || "pro",
        workspaceMode: evalResult?.workspaceMode || "real",
        usage: emptyUsage(),
        quotas: emptyUsage(),
        tourBonusClaimed: false,
        demoWritesUsed: 0,
        demoWritesMax: DEMO_SANDBOX_MAX_WRITES,
        message: evalResult?.message,
      };
    }
    return {
      active: true,
      state: evalResult.state,
      trialId: evalResult.payload?.trialId,
      trialCode: evalResult.payload?.trialCode,
      readOnly: Boolean(evalResult.readOnly),
      tamperDetected: Boolean(evalResult.tamperDetected),
      previewTier: evalResult.previewTier,
      workspaceMode: evalResult.workspaceMode,
      usage: evalResult.usage,
      quotas: evalResult.quotas,
      tourBonusClaimed: Boolean(evalResult.tourBonusClaimed),
      demoWritesUsed: Number(evalResult.demoWritesUsed || 0),
      demoWritesMax: DEMO_SANDBOX_MAX_WRITES,
      expiresAt: evalResult.payload?.expiresAt,
      message: evalResult.message,
    };
  }

  function activateTokenLocally(token, serverHighWater = null, serverStatus = null) {
    const pubKey = getTrialPublicKeyObject();
    if (!pubKey) {
      return { ok: false, error: "trial_key_missing", message: "مفتاح التحقق من النسخة التجريبية غير مهيأ." };
    }
    const check = evaluateTrial(token, {
      publicKey: pubKey,
      isMachineHashAccepted,
      currentStableCoreHash: getStableCoreHash(),
      dbUsage: emptyUsage(),
      externalAnchorUsage: emptyUsage(),
      serverHighWaterUsage: serverHighWater,
      serverStatus,
      previewTier: "pro",
      workspaceMode: "real",
    });
    if (!check.active) {
      return {
        ok: false,
        error: check.state,
        message: check.message || "كود النسخة التجريبية غير صالح لهذا الجهاز.",
      };
    }

    const trialId = check.payload.trialId;
    writeMeta({
      [TRIAL_TOKEN_KEY]: String(token).trim(),
      trialId,
      trialCode: check.payload.trialCode,
      serverHighWaterUsage: sanitizeUsage(serverHighWater),
      serverStatus: serverStatus || "active",
      lastSeenAt: new Date().toISOString(),
      previewTier: "pro",
      workspaceMode: "real",
    });
    getAnchorStore().writeMonotonic(trialId, check.usage, serverHighWater);
    return { ok: true, evalResult: evaluateCurrentTrial(true) };
  }

  async function activateOnline(input = {}) {
    const baseUrl = (process.env.PARTFLOW_TRIAL_API_URL || TRIAL_API_BASE_URL || "").replace(/\/$/, "");
    if (!baseUrl) {
      return { ok: false, error: "trial_api_unconfigured", message: "خدمة التفعيل التجريبي غير مهيأة." };
    }
    try {
      const res = await fetch(`${baseUrl}/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          trialCode: input.trialCode ? String(input.trialCode).trim().toUpperCase() : undefined,
          name: input.name ? String(input.name).trim() : undefined,
          phone: input.phone ? String(input.phone).trim() : undefined,
          shopName: input.shopName ? String(input.shopName).trim() : undefined,
          businessType: input.businessType ? String(input.businessType).trim() : undefined,
          email: input.email ? String(input.email).trim() : undefined,
          machineCode: getMachineCode(),
          machineHash: getMachineHash(),
          stableCoreHash: getStableCoreHash(),
          isVirtualMachine: Boolean(isVirtualMachine?.()),
          appVersion: appVersion || "11.0.0",
        }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.token) {
        return {
          ok: false,
          error: data?.error || `http_${res.status}`,
          message: data?.message || "تعذّر تفعيل النسخة التجريبية. تأكد من الاتصال بالإنترنت أو كود التجربة.",
        };
      }
      return activateTokenLocally(data.token, data.serverHighWater || null, data.status || "active");
    } catch {
      return {
        ok: false,
        error: "network_error",
        message: "تفعيل التجربة لأول مرة يتطلب اتصالًا بالإنترنت لثوانٍ. تأكد من النت وحاول مرة أخرى.",
      };
    }
  }

  /**
   * Computes newly added entity counts from a `storage:set-batch` payload
   * and enforces trial quotas BEFORE SQLite commit.
   */
  function enforceBatchQuotas(allowedEntries, readPrevCollection, storePrefix) {
    const evalResult = evaluateCurrentTrial(false);
    if (!evalResult.active) return { allowed: true };

    const countAddedIds = (entityName) => {
      const key = `${storePrefix}${entityName}`;
      if (!Object.prototype.hasOwnProperty.call(allowedEntries, key)) return 0;
      let nextRows;
      try {
        nextRows = JSON.parse(allowedEntries[key]);
      } catch {
        return 0;
      }
      if (!Array.isArray(nextRows)) return 0;
      const prevRows = readPrevCollection(entityName);
      const prevIds = new Set(prevRows.map((r) => r?.id).filter(Boolean));
      let added = 0;
      for (const row of nextRows) {
        if (row?.id && !prevIds.has(row.id)) added += 1;
      }
      return added;
    };

    const deltas = {
      salesInvoices: countAddedIds("salesInvoices"),
      products: countAddedIds("products"),
      purchaseInvoices: countAddedIds("purchaseInvoices"),
      parties: countAddedIds("customers") + countAddedIds("suppliers"),
      returns: countAddedIds("salesReturns") + countAddedIds("purchaseReturns"),
      quotations: countAddedIds("quotations"),
    };

    const check = checkTrialBatchWrite(evalResult, deltas, evalResult.demoWritesUsed);
    if (!check.allowed) {
      const win = getMainWindow?.();
      if (win && !win.isDestroyed()) {
        win.webContents.send("trial:quota-blocked", {
          code: check.code,
          resource: check.resource,
          message: check.message,
        });
      }
      return check;
    }

    return {
      allowed: true,
      onCommitted: () => {
        if (evalResult.workspaceMode === "demo") {
          if (check.demoWritesDelta > 0) {
            const meta = readMeta();
            writeMeta({ demoWritesUsed: Number(meta.demoWritesUsed || 0) + check.demoWritesDelta });
          }
          return;
        }
        const totalInc = Object.values(check.increments).reduce((a, b) => a + b, 0);
        if (totalInc > 0) {
          const nextUsage = emptyUsage();
          for (const k of Object.keys(nextUsage)) {
            nextUsage[k] = (evalResult.usage[k] || 0) + (check.increments[k] || 0);
          }
          getAnchorStore().writeMonotonic(evalResult.payload.trialId, nextUsage);
          void sendHeartbeat("usage_increment");
        }
      },
    };
  }

  function setPreviewTier(tier) {
    const normalized = normalizePreviewTier(tier);
    writeMeta({ previewTier: normalized });
    void sendHeartbeat("tier_switched");
    return evaluateCurrentTrial(false);
  }

  function switchWorkspace(mode) {
    const nextMode = mode === "demo" ? "demo" : "real";
    const evalResult = evaluateCurrentTrial(false);
    if (!evalResult.active) {
      return { ok: false, error: "not_in_trial" };
    }
    if (getWorkspaceMode() === nextMode) {
      return { ok: true, reloadRequired: false, mode: nextMode };
    }
    closeActiveDatabase?.();
    writeMeta({ workspaceMode: nextMode });
    return { ok: true, reloadRequired: true, mode: nextMode };
  }

  function resetDemoSandbox() {
    const evalResult = evaluateCurrentTrial(false);
    if (!evalResult.active) return { ok: false, error: "not_in_trial" };
    const wasDemo = getWorkspaceMode() === "demo";
    if (wasDemo) closeActiveDatabase?.();
    const demoDbPath = path.join(getUserDataDir(), "autoparts-demo-sandbox.secure.sqlite");
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        if (fs.existsSync(`${demoDbPath}${suffix}`)) fs.unlinkSync(`${demoDbPath}${suffix}`);
      } catch {
        // ignore if locked/missing
      }
    }
    writeMeta({ demoWritesUsed: 0, demoSeededVersion: null });
    return { ok: true, reloadRequired: wasDemo };
  }

  function claimTourBonus() {
    const evalResult = evaluateCurrentTrial(false);
    if (!evalResult.active) return { ok: false, bonusAdded: 0 };
    if (evalResult.tourBonusClaimed) {
      return { ok: true, bonusAdded: 0, evalResult };
    }
    writeMeta({ tourBonusClaimed: true });
    void sendHeartbeat("tour_completed");
    return { ok: true, bonusAdded: 5, evalResult: evaluateCurrentTrial(false) };
  }

  function onPaidLicenseActivated() {
    // Switch cleanly back to real workspace if user upgraded while browsing Demo Sandbox
    if (getWorkspaceMode() === "demo") {
      closeActiveDatabase?.();
      writeMeta({ workspaceMode: "real" });
    }
    void sendHeartbeat("converted");
  }

  async function sendHeartbeat(eventType = "heartbeat") {
    const evalResult = evaluateCurrentTrial(false);
    if (!evalResult.active || !evalResult.payload) return;
    const baseUrl = (process.env.PARTFLOW_TRIAL_API_URL || TRIAL_API_BASE_URL || "").replace(/\/$/, "");
    if (!baseUrl) return;
    const meta = readMeta();
    try {
      const res = await fetch(`${baseUrl}/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({
          token: meta[TRIAL_TOKEN_KEY],
          eventType,
          highWaterUsage: evalResult.usage,
          previewTier: evalResult.previewTier,
          workspaceMode: evalResult.workspaceMode,
          tourCompleted: Boolean(evalResult.tourBonusClaimed),
          tamperDetected: Boolean(evalResult.tamperDetected),
          appVersion: appVersion || "11.0.0",
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data || !data.ok) return;
      const mergedServer = mergeHighWater(meta.serverHighWaterUsage, data.serverHighWater);
      writeMeta({
        serverHighWaterUsage: mergedServer,
        serverStatus: data.status || meta.serverStatus || "active",
        serverBonusSales: Number(data.bonusSales ?? meta.serverBonusSales ?? 0),
      });
      getAnchorStore().writeMonotonic(evalResult.payload.trialId, evalResult.usage, mergedServer);
    } catch {
      // Offline-first: heartbeat silently retries next time
    }
  }

  return {
    getWorkspaceMode,
    getDatabaseFileName,
    evaluateCurrentTrial,
    toPublicTrialStatus,
    activateTokenLocally,
    activateOnline,
    enforceBatchQuotas,
    setPreviewTier,
    switchWorkspace,
    resetDemoSandbox,
    claimTourBonus,
    onPaidLicenseActivated,
    sendHeartbeat,
    readMeta,
    writeMeta,
  };
}

module.exports = {
  createTrialRuntime,
  TRIAL_HIGH_WATER_KEY,
};
