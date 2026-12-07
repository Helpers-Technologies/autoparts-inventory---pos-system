"use strict";
/**
 * Pure Trial Licensing & Anti-Tamper Quota Engine for PartFlow 11.0.
 *
 * Zero Electron / DB / OS dependencies — designed for exhaustive Vitest
 * red-team testing (snapshot rollback, clock rollback, token replay,
 * quota exhaustion, sandbox abuse, tour bonus).
 *
 * Security invariants:
 * - Trial tokens use prefix `APTRL.` and a DEDICATED Ed25519 keypair completely
 *   separate from production `APLIC.` keys. An `APTRL.` token can NEVER pass
 *   `license-core.cjs` and vice-versa.
 * - Usage quotas are evaluated strictly against `highWater = MAX(all anchors,
 *   serverHighWater)`. Rolling back SQLite or restoring a backup can never
 *   lower effective usage.
 * - Exhausted trials transition to `trial_exhausted` (read-only soft lock in
 *   main.cjs) rather than wiping customer data, preserving Loss Aversion for
 *   conversion while blocking all new business writes at the IPC layer.
 */
const crypto = require("node:crypto");
const { z } = require("zod");
const { canonicalStringify, CLOCK_SKEW_MS, MAX_TOKEN_LENGTH, parseDateMs } = require("./license-core.cjs");

const TRIAL_TOKEN_PREFIX = "APTRL.";
const TRIAL_TOKEN_KEY = "__trial_token";
const TRIAL_LAST_SEEN_KEY = "__trial_last_seen_at";
const TRIAL_HIGH_WATER_KEY = "__trial_high_water";
const TRIAL_SERVER_STATUS_KEY = "__trial_server_status";
const TRIAL_PREVIEW_TIER_KEY = "__trial_preview_tier";
const TRIAL_WORKSPACE_MODE_KEY = "__trial_workspace_mode";
const TRIAL_TOUR_BONUS_KEY = "__trial_tour_bonus_claimed";
const TRIAL_DEMO_WRITES_KEY = "__trial_demo_sandbox_writes";

/** Marketing-optimized default real-workspace usage caps. */
const DEFAULT_TRIAL_QUOTAS = Object.freeze({
  salesInvoices: 30,
  products: 60,
  purchaseInvoices: 10,
  parties: 20, // customers + suppliers combined
  returns: 8,
  quotations: 10,
});

/** Bonus granted once when the user completes the 5-step Egyptian Guided Tour. */
const TOUR_COMPLETION_SALES_BONUS = 5;

/** Max new writes allowed inside Demo Sandbox before requiring a 1-click reset. */
const DEMO_SANDBOX_MAX_WRITES = 5;

const CATALOG_TIERS = Object.freeze(["starter", "pro", "business", "enterprise"]);

/**
 * Mirror of CATALOG_2026_FEATURES for the Electron main process so IPC gates
 * enforce the exact same feature set as the renderer during package preview.
 */
const TRIAL_TIER_FEATURES = Object.freeze({
  starter: Object.freeze([
    "pos", "barcodeSystem", "salesInvoices", "purchaseInvoices", "returns",
    "quotations", "creditSales", "products", "inventory", "stocktakes",
    "alerts", "customers", "suppliers", "cashbox", "dues", "reports", "darkMode",
  ]),
  pro: Object.freeze([
    "pos", "barcodeSystem", "salesInvoices", "purchaseInvoices", "returns",
    "quotations", "creditSales", "products", "inventory", "stocktakes",
    "alerts", "customers", "suppliers", "cashbox", "dues", "reports", "darkMode",
    "vehicleCatalog", "partAlternatives", "warrantyCenter", "multiSalePrices",
    "pricingRules", "bulkProductTools", "posMultiHold", "expiryTracking",
    "employeePayroll", "employeesReport", "supplierCommissions", "excelExport",
    "dataImport",
  ]),
  business: Object.freeze([
    "pos", "barcodeSystem", "salesInvoices", "purchaseInvoices", "returns",
    "quotations", "creditSales", "products", "inventory", "stocktakes",
    "alerts", "customers", "suppliers", "drivers", "cashbox", "dues", "reports",
    "darkMode", "vehicleCatalog", "partAlternatives", "warrantyCenter",
    "multiSalePrices", "pricingRules", "bulkProductTools", "posMultiHold",
    "expiryTracking", "employeePayroll", "employeesReport", "supplierCommissions",
    "excelExport", "dataImport", "purchasingAssistant", "advancedAnalytics",
    "marketingHub", "shippingManagement", "bostaIntegration",
    "whatsappIntegration", "activityLog", "advancedSecurity", "twoFactorAuth",
    "advancedAlerts",
  ]),
  enterprise: Object.freeze([
    "pos", "barcodeSystem", "salesInvoices", "purchaseInvoices", "returns",
    "quotations", "creditSales", "products", "inventory", "stocktakes",
    "alerts", "customers", "suppliers", "drivers", "cashbox", "dues", "reports",
    "darkMode", "vehicleCatalog", "partAlternatives", "warrantyCenter",
    "multiSalePrices", "pricingRules", "bulkProductTools", "posMultiHold",
    "expiryTracking", "employeePayroll", "employeesReport", "supplierCommissions",
    "excelExport", "dataImport", "purchasingAssistant", "advancedAnalytics",
    "marketingHub", "shippingManagement", "bostaIntegration",
    "whatsappIntegration", "activityLog", "advancedSecurity", "twoFactorAuth",
    "advancedAlerts", "mobileCompanion", "cloudBackup",
  ]),
});

const quotaShapeSchema = z.object({
  salesInvoices: z.number().int().min(1).max(500),
  products: z.number().int().min(1).max(2000),
  purchaseInvoices: z.number().int().min(1).max(500),
  parties: z.number().int().min(1).max(500),
  returns: z.number().int().min(1).max(500),
  quotations: z.number().int().min(1).max(500),
});

const trialTokenSchema = z.object({
  trialId: z.string().min(1),
  purpose: z.literal("partflow_trial"),
  trialCode: z.string().min(4).max(64),
  machineHash: z.string().length(64),
  stableCoreHash: z.string().length(64),
  leadPhoneHash: z.string().min(8).max(128).optional(),
  quotas: quotaShapeSchema,
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1),
  signature: z.string().min(32),
});

function emptyUsage() {
  return {
    salesInvoices: 0,
    products: 0,
    purchaseInvoices: 0,
    parties: 0,
    returns: 0,
    quotations: 0,
  };
}

function sanitizeUsage(input) {
  const base = emptyUsage();
  if (!input || typeof input !== "object") return base;
  for (const key of Object.keys(base)) {
    const val = Number(input[key]);
    base[key] = Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  }
  return base;
}

/**
 * Monotonic high-water merge across any number of usage snapshots
 * (SQLite, Windows Registry, LocalAppData file, Server heartbeat).
 * Never decreases any counter.
 */
function mergeHighWater(...snapshots) {
  const merged = emptyUsage();
  for (const snap of snapshots) {
    const clean = sanitizeUsage(snap);
    for (const key of Object.keys(merged)) {
      if (clean[key] > merged[key]) merged[key] = clean[key];
    }
  }
  return merged;
}

/**
 * Detects snapshot rollback tampering: if the local DB reports lower usage
 * than any external anchor (Registry / LocalAppData / Server), someone tried
 * copying back an old AppData folder.
 */
function detectSnapshotRollback(dbUsage, externalHighWater) {
  const db = sanitizeUsage(dbUsage);
  const ext = sanitizeUsage(externalHighWater);
  for (const key of Object.keys(db)) {
    if (db[key] < ext[key]) return true;
  }
  return false;
}

function parseTrialToken(token, publicKey) {
  const normalized = String(token || "").replace(/\s+/g, "").trim();
  if (normalized.length > MAX_TOKEN_LENGTH) {
    throw new Error("Trial token too large");
  }
  if (!normalized.startsWith(TRIAL_TOKEN_PREFIX)) {
    throw new Error("Invalid trial token prefix");
  }
  const decoded = JSON.parse(
    Buffer.from(normalized.slice(TRIAL_TOKEN_PREFIX.length), "base64url").toString("utf8"),
  );
  const parsed = trialTokenSchema.parse(decoded);
  const { signature, ...unsignedPayload } = parsed;
  const trustedKeys = Array.isArray(publicKey) ? publicKey : [publicKey];
  let verified = false;
  for (const key of trustedKeys) {
    if (!key) continue;
    try {
      if (
        crypto.verify(
          null,
          Buffer.from(canonicalStringify(unsignedPayload)),
          key,
          Buffer.from(signature, "base64url"),
        )
      ) {
        verified = true;
        break;
      }
    } catch {
      // try next key
    }
  }
  if (!verified) {
    throw new Error("Invalid trial token signature");
  }
  return parsed;
}

/** Signs a trial payload (used by the Hostinger Trial Server & unit tests). */
function signTrialPayload(unsignedPayload, privateKey) {
  const { signature: _ignored, ...clean } = unsignedPayload;
  const sig = crypto
    .sign(null, Buffer.from(canonicalStringify(clean)), privateKey)
    .toString("base64url");
  const full = { ...clean, signature: sig };
  trialTokenSchema.parse(full);
  return `${TRIAL_TOKEN_PREFIX}${Buffer.from(JSON.stringify(full), "utf8").toString("base64url")}`;
}

function normalizePreviewTier(tier) {
  return CATALOG_TIERS.includes(tier) ? tier : "pro";
}

function computeEffectiveQuotas(baseQuotas, tourBonusClaimed, serverBonusSales = 0) {
  const base = quotaShapeSchema.parse(baseQuotas || DEFAULT_TRIAL_QUOTAS);
  const bonus = (tourBonusClaimed ? TOUR_COMPLETION_SALES_BONUS : 0) + Math.max(0, Math.floor(Number(serverBonusSales) || 0));
  return {
    ...base,
    salesInvoices: base.salesInvoices + bonus,
  };
}

function isResourceExhausted(usage, quotas, resourceKey, delta = 1) {
  const u = sanitizeUsage(usage);
  const limit = Number(quotas?.[resourceKey]);
  if (!Number.isFinite(limit) || limit <= 0) return false;
  return u[resourceKey] + Math.max(0, Math.floor(delta)) > limit;
}

function isAnyCoreQuotaExhausted(usage, quotas) {
  const u = sanitizeUsage(usage);
  // Primary exhaustion trigger: salesInvoices reaching its cap OR products + sales both maxed
  return u.salesInvoices >= quotas.salesInvoices;
}

/**
 * Evaluates a stored `APTRL.` token against hardware binding, clock, server status,
 * and merged monotonic usage anchors.
 */
function evaluateTrial(token, deps) {
  const {
    publicKey,
    isMachineHashAccepted,
    currentStableCoreHash,
    dbUsage,
    externalAnchorUsage,
    serverHighWaterUsage,
    serverStatus,
    serverBonusSales = 0,
    tourBonusClaimed = false,
    previewTier = "pro",
    workspaceMode = "real",
    lastSeenRaw = null,
    persistSeen = null,
    now = new Date(),
  } = deps;

  if (!token) {
    return { active: false, state: "inactive" };
  }

  let payload;
  try {
    payload = parseTrialToken(token, publicKey);
  } catch (error) {
    return {
      active: false,
      state: "inactive",
      message: error instanceof Error ? error.message : "Invalid trial token",
    };
  }

  const machineOk =
    (typeof isMachineHashAccepted === "function" && isMachineHashAccepted(payload.machineHash)) ||
    (currentStableCoreHash && payload.stableCoreHash === currentStableCoreHash);
  if (!machineOk) {
    return { active: false, state: "machine_mismatch", payload };
  }

  const nowMs = now.getTime();
  const issuedAtMs = parseDateMs(payload.issuedAt);
  if (issuedAtMs !== null && nowMs + CLOCK_SKEW_MS < issuedAtMs) {
    return { active: false, state: "clock_tampered", payload };
  }
  const lastSeenMs = lastSeenRaw ? parseDateMs(lastSeenRaw) : null;
  if (lastSeenMs !== null && nowMs + CLOCK_SKEW_MS < lastSeenMs) {
    return { active: false, state: "clock_tampered", payload };
  }

  if (serverStatus === "blocked") {
    return { active: false, state: "blocked", payload, message: "تم إيقاف النسخة التجريبية من الإدارة" };
  }

  const expiresAtMs = parseDateMs(payload.expiresAt);
  if (expiresAtMs === null || nowMs > expiresAtMs) {
    return { active: false, state: "expired", payload };
  }

  if (typeof persistSeen === "function" && (lastSeenMs === null || nowMs > lastSeenMs)) {
    persistSeen(now.toISOString());
  }

  const externalMerged = mergeHighWater(externalAnchorUsage, serverHighWaterUsage);
  const tamperDetected = detectSnapshotRollback(dbUsage, externalMerged);
  const effectiveUsage = mergeHighWater(dbUsage, externalMerged);
  const effectiveQuotas = computeEffectiveQuotas(payload.quotas, tourBonusClaimed, serverBonusSales);
  const exhausted = serverStatus === "exhausted" || isAnyCoreQuotaExhausted(effectiveUsage, effectiveQuotas);
  const normalizedTier = normalizePreviewTier(previewTier);
  const mode = workspaceMode === "demo" ? "demo" : "real";

  return {
    active: true,
    state: exhausted ? "trial_exhausted" : "trial_active",
    readOnly: exhausted && mode === "real",
    tamperDetected,
    payload,
    previewTier: normalizedTier,
    workspaceMode: mode,
    usage: effectiveUsage,
    quotas: effectiveQuotas,
    tourBonusClaimed: Boolean(tourBonusClaimed),
    syntheticLicense: {
      licenseId: `TRIAL-${payload.trialCode}`,
      machineHash: payload.machineHash,
      subscriptionType: "limited",
      subscriptionStartDate: payload.issuedAt,
      subscriptionExpiresAt: payload.expiresAt,
      warrantyStartDate: null,
      warrantyExpiresAt: null,
      plan: `trial:${normalizedTier}`,
      features: [...TRIAL_TIER_FEATURES[normalizedTier]],
      issuedAt: payload.issuedAt,
      signature: payload.signature,
    },
  };
}

/**
 * Checks whether a batch of collection writes is permitted under the active trial.
 * Enforced in `electron/main.cjs` before committing to SQLite.
 */
function checkTrialBatchWrite(trialEval, collectionDeltas, demoWritesUsed = 0) {
  if (!trialEval || !trialEval.active) {
    return { allowed: true, increments: emptyUsage(), demoWritesDelta: 0 };
  }

  const positiveDeltas = sanitizeUsage(collectionDeltas);
  const totalPositiveWrites = Object.values(positiveDeltas).reduce((a, b) => a + b, 0);

  if (trialEval.workspaceMode === "demo") {
    if (totalPositiveWrites > 0 && demoWritesUsed + 1 > DEMO_SANDBOX_MAX_WRITES) {
      return {
        allowed: false,
        code: "DEMO_SANDBOX_RESET_REQUIRED",
        message: "وصلت للحد التجريبي داخل مساحة البيانات الجاهزة — اضغط 'إعادة ضبط البيانات التجريبية' للمتابعة أو بدّل لبيانات محلك الحقيقية.",
        increments: emptyUsage(),
        demoWritesDelta: 0,
      };
    }
    return {
      allowed: true,
      increments: emptyUsage(),
      demoWritesDelta: totalPositiveWrites > 0 ? 1 : 0,
    };
  }

  // Real Trial Workspace: soft-lock blocks ALL new mutations when sales quota is exhausted
  if (trialEval.readOnly || trialEval.state === "trial_exhausted") {
    return {
      allowed: false,
      code: "TRIAL_QUOTA_EXCEEDED",
      resource: "salesInvoices",
      message: "اكتمل رصيد التجربة المجانية — بياناتك محفوظة بالكامل وجاهزة للاستكمال فور تفعيل نسختك.",
      increments: emptyUsage(),
      demoWritesDelta: 0,
    };
  }

  for (const resourceKey of Object.keys(positiveDeltas)) {
    const delta = positiveDeltas[resourceKey];
    if (delta > 0 && isResourceExhausted(trialEval.usage, trialEval.quotas, resourceKey, delta)) {
      return {
        allowed: false,
        code: "TRIAL_QUOTA_EXCEEDED",
        resource: resourceKey,
        message: "وصلت للحد الأقصى المسموح لهذا القسم في النسخة التجريبية — فعّل نسختك الآن لفتح الاستخدام غير المحدود.",
        increments: emptyUsage(),
        demoWritesDelta: 0,
      };
    }
  }

  return {
    allowed: true,
    increments: positiveDeltas,
    demoWritesDelta: 0,
  };
}

module.exports = {
  TRIAL_TOKEN_PREFIX,
  TRIAL_TOKEN_KEY,
  TRIAL_LAST_SEEN_KEY,
  TRIAL_HIGH_WATER_KEY,
  TRIAL_SERVER_STATUS_KEY,
  TRIAL_PREVIEW_TIER_KEY,
  TRIAL_WORKSPACE_MODE_KEY,
  TRIAL_TOUR_BONUS_KEY,
  TRIAL_DEMO_WRITES_KEY,
  DEFAULT_TRIAL_QUOTAS,
  TOUR_COMPLETION_SALES_BONUS,
  DEMO_SANDBOX_MAX_WRITES,
  CATALOG_TIERS,
  TRIAL_TIER_FEATURES,
  trialTokenSchema,
  emptyUsage,
  sanitizeUsage,
  mergeHighWater,
  detectSnapshotRollback,
  parseTrialToken,
  signTrialPayload,
  normalizePreviewTier,
  computeEffectiveQuotas,
  isResourceExhausted,
  isAnyCoreQuotaExhausted,
  evaluateTrial,
  checkTrialBatchWrite,
};
