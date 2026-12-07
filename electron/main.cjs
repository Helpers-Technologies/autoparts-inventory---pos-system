const { splitSalesTender, moneyAdd, moneySubtract, moneyMultiply, moneySum } = require("./decimal-money.cjs");
const { calculateDeliverySettlement } = require("./delivery-settlement.cjs");
const { assertMoney } = require("./money-safety.cjs");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const childProcess = require("node:child_process");
const { Worker } = require("node:worker_threads");
const { pathToFileURL } = require("node:url");
const electronRuntime = require("electron");
const Database = require("better-sqlite3-multiple-ciphers");
const argon2 = require("argon2");
const { machineIdSync } = require("node-machine-id");
const { z } = require("zod");
const queryProjection = require("./query-projection.cjs");
const { assignedBranchId, branchAccessAllowed, requireBranchAccess, selectPostingShift } = require("./branch-scope.cjs");
const { scopedNames: scopedStorageCollections, branchStorageView, rebaseBranchStorage, projectCommittedRows, projectProductStock } = require("./branch-storage.cjs");
const { assertBranchStockIntegrity } = require("./branch-stock-integrity.cjs");
const {
  DEFAULT_LAN_PORT,
  LAN_ALLOWED_CHANNELS,
  LAN_MUTATING_CHANNELS,
  loadLanConfig,
  saveLanConfig,
  createLanHostController,
  pairWithLanHost,
  createLanClient,
} = require("./lan-network.cjs");

const PHASE9_PROFILE_PATH = process.env.PARTFLOW_PHASE9_PROFILE_PATH || "";
const PHASE14B_CRASH_PATH = process.env.PARTFLOW_PHASE14B_CRASH_PATH || "";
const PHASE9_MODULE_STARTED = performance.now();
function phase9Record(stage, startedAt, detail = {}) {
  if (!PHASE9_PROFILE_PATH) return;
  const row = {
    stage,
    durationMs: Number((performance.now() - startedAt).toFixed(3)),
    atMs: Number((performance.now()).toFixed(3)),
    ...detail,
  };
  fs.appendFileSync(PHASE9_PROFILE_PATH, `${JSON.stringify(row)}\n`);
}
function phase14bCrashRecord(event, detail = {}) {
  if (!PHASE14B_CRASH_PATH) return;
  fs.appendFileSync(PHASE14B_CRASH_PATH, `${JSON.stringify({
    at: new Date().toISOString(), event, mainRssBytes: process.memoryUsage().rss, ...detail,
  })}\n`);
}

let LICENSE_PUBLIC_KEY;
let LICENSE_PUBLIC_KEYS;
const LEGACY_LICENSE_PUBLIC_KEY_10_5_0 =
  "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA9eSw8m/4xFxxzbkMttyzJJdASArfYDPFdXyZTDhq1Kw=\n-----END PUBLIC KEY-----\n";
try {
  ({ LICENSE_PUBLIC_KEY, LICENSE_PUBLIC_KEYS } = require("./license-public-key.cjs"));
} catch (e) {
  if (
    e &&
    (e.code === "MODULE_NOT_FOUND" || e.code === "ERR_MODULE_NOT_FOUND")
  ) {
    console.error(
      "[electron] Missing `electron/license-public-key.cjs`.\n" +
        "Copy `electron/license-public-key.example.cjs` to `electron/license-public-key.cjs` " +
        "and replace the PEM with your deployment Ed25519 public key (team-only; do not commit).",
    );
  }
  throw e;
}

// Optional — unlike the public key above, a missing/unset heartbeat URL is
// not fatal, it just means remote block/unblock stays off for this build.
let LICENSE_HEARTBEAT_URL = null;
try {
  ({ LICENSE_HEARTBEAT_URL } = require("./license-heartbeat-url.cjs"));
} catch (e) {
  if (
    !e ||
    (e.code !== "MODULE_NOT_FOUND" && e.code !== "ERR_MODULE_NOT_FOUND")
  )
    throw e;
}

if (!electronRuntime.app) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const electronPath =
    typeof electronRuntime === "string" ? electronRuntime : process.execPath;
  const result = childProcess.spawnSync(
    electronPath,
    [path.join(__dirname, ".."), ...process.argv.slice(2)],
    { env, stdio: "inherit" },
  );
  process.exit(result.status ?? 0);
}

const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell, session } =
  electronRuntime;
const internalPrintWebContents = new Map();

const APP_ID = "com.helperstechnologies.autoparts";
const APP_SALT = "autoparts-inventory-system-v1-local-license";
// License verification lives in ./license-core.cjs so it can be unit-tested
// without Electron. Its constants (clock tolerances, token size cap) and the
// three storage keys come from there, so there is one definition of each.
const {
  licenseSchema,
  supportSchema,
  branchActivationSchema,
  parseDateMs,
  parseSignedPayload: verifySignedPayload,
  evaluateLicense: evaluateLicenseCore,
  licenseAllowsFeature,
  licensedModuleEnabled,
  LICENSE_TOKEN_KEY,
  LICENSE_LAST_SEEN_KEY,
  LICENSE_SERVER_STATUS_KEY,
} = require("./license-core.cjs");
const { createTrialRuntime } = require("./trial-runtime.cjs");
const {
  listSupportTools,
  launchSupportTool,
  openWhatsappSupport,
} = require("./support-tools.cjs");

const MAX_USERNAME_LENGTH = 80;
const MAX_PASSWORD_LENGTH = 256;

// ── E2E test mode — gated by HW_E2E=1 AND an unpackaged build. ──
// SECURITY: `app.isPackaged` is true for any electron-builder output, so the
// env var alone can never re-enable this in a shipped installer — it only works
// when running main.cjs directly (dev / Playwright), which is exactly how the
// E2E harness launches it. This closes the license-bypass via `HW_E2E=1`.
const HW_E2E = process.env.HW_E2E === "1" && !app.isPackaged;

// ── ASAR integrity self-check (compensating control) ─────────────────────
// enableEmbeddedAsarIntegrityValidation is off at build time (see
// scripts/sign-win.cjs) to work around an electron-builder v26 + Electron 39
// bug that otherwise crashes the app at launch. This is a best-effort
// stand-in, not equivalent assurance: it catches accidental corruption and
// naive tampering of app.asar, but NOT a motivated attacker, since this
// check itself runs from inside the archive it verifies — a rebuilt app.asar
// can simply omit the check. Re-enable the real fuse once the upstream bug
// is fixed instead of relying on this long-term.
(function verifyAsarIntegrityOrExit() {
  if (!app.isPackaged) return; // no app.asar in dev/E2E runs
  const failIntegrity = (detail) => {
    dialog.showErrorBox(
      "فشل التحقق من سلامة التطبيق",
      "ملفات التطبيق الأساسية تم تعديلها أو تلفها. أعد تثبيت البرنامج من مصدر رسمي.\n\n" +
        `App integrity check failed (${detail}). Reinstall from an official source.`,
    );
    app.exit(1);
    process.exit(1);
  };
  const rawFs = require("original-fs");
  const asarPath = path.join(process.resourcesPath, "app.asar");
  const hashPath = path.join(process.resourcesPath, "asar-integrity.sha256");
  if (!rawFs.existsSync(asarPath) || !rawFs.existsSync(hashPath)) {
    failIntegrity("missing_integrity_manifest");
  }
  let expected;
  try {
    expected = rawFs.readFileSync(hashPath, "utf8").trim().toLowerCase();
  } catch {
    failIntegrity("unreadable_integrity_manifest");
  }
  if (!/^[a-f0-9]{64}$/.test(expected)) {
    failIntegrity("malformed_integrity_manifest");
  }
  let actual;
  try {
    actual = crypto
      .createHash("sha256")
      .update(rawFs.readFileSync(asarPath))
      .digest("hex");
  } catch {
    failIntegrity("unreadable_asar_archive");
  }
  if (actual !== expected) {
    failIntegrity("asar_hash_mismatch");
  }
})();

// ── Storage security: pure predicates and redaction helpers ─────────────
const {
  STORE_PREFIX,
  REDACTED_PASSWORD_HASH,
  PROTECTED_KEYS,
  isRendererStorageKey,
  safeUserForRenderer,
  safeUsersForRenderer,
  readChunkedCollection,
  isChunkedTombstone,
} = require("./storage-security.cjs");
const {
  describeKey: describeRendererMutationKey,
  mayWriteKey: mayWriteRendererStorageKey,
  authorizeStorageBatch,
} = require("./storage-mutation-policy.cjs");
const { prepareCloudArchiveRestore, commitCloudArchiveRestore, archiveRestoreErrorCode } = require("./cloud-archive-restore.cjs");
const {
  collectMacAddresses,
  pickPrimaryMac,
  buildFingerprintMaterial,
  machineCodeFromMaterial,
  acceptedMachineHashes,
  stableCoreHash,
} = require("./machine-fingerprint.cjs");

// ── Mobile push: what to say, and whether to say it again ────────────────
const {
  alertSignature,
  formatNotificationBody,
  shopAlertSummary,
  shouldNotify,
} = require("./mobile-notifications.cjs");

// ── Rate-limiting: pure state machine ────────────────────────────────────
const {
  checkRateLimit,
  recordFailedAttempt,
  recordFailedSupportAttempt,
  clearAttempts,
} = require("./rate-limit.cjs");
const {
  generateTotpSecret,
  buildOtpAuthUri,
  verifyTotp,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  recoveryCodeDigest,
} = require("./mfa.cjs");

// Derived keys used only inside main.cjs
const COMMERCE_SYNC_HASH_KEY = "__commerce_sync_hash";
const COMMERCE_SYNC_AT_KEY = "__commerce_sync_at";
const COMMERCE_SYNC_SOURCE_REVISION_KEY = "__commerce_sync_source_revision";
const COMMERCE_SYNC_ERROR_KEY = "__commerce_sync_error";
const COMMERCE_PUBLISHER_KEY = "__commerce_publisher";
const MOBILE_NOTIFY_STATE_KEY = "__mobile_notify_state";
const BRANCH_ACTIVATIONS_KEY = "__branch_license_activations";
const BRANCH_LEGACY_SLOTS_KEY = "__branch_license_legacy_slots";
const BRANCHES_STORAGE_KEY = `${STORE_PREFIX}branches`;
const AUTH_STATE_KEY = `${STORE_PREFIX}auth`;
const BOSTA_CONFIG_KEY = "__integration_bosta_config";
const BOSTA_API_KEY = "__integration_bosta_api_key";
const BOSTA_WEBHOOK_HEADER_VALUE = "__integration_bosta_webhook_header_value";
const BOSTA_WEBHOOK_POLL_TOKEN = "__integration_bosta_webhook_poll_token";
const LAN_PAIRED_TERMINALS_KEY = "__lan_paired_terminals";
const BOSTA_API_BASE = "https://app.bosta.co/api/v2";
const BOSTA_TRACKING_API_BASE = "https://tracking.bosta.co";

// ── Auto-update system ──────────────────────────────────────────────────
const UPDATE_INSTALLATION_ID_KEY = "__update_installation_id";
const UPDATE_PREFERENCES_KEY = "__update_preferences";
const UPDATE_SKIPPED_RELEASES_KEY = "__update_skipped_releases";
const UPDATE_LAST_CHECK_KEY = "__update_last_check";
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const {
  DEFAULT_UPDATE_PREFERENCES,
  normalizeUpdatePreferences,
  normalizeUpdateRelease,
  canSkipUpdate,
  shouldAutoDownloadUpdate,
  shouldBlockForUpdate,
  shouldShowPersistentUpdate,
} = require("./update-policy.cjs");

// In-memory update state — never persisted beyond the kv_store keys above.
let _updateState = {
  /** @type {"idle"|"checking"|"available"|"downloading"|"downloaded"|"installing"|"error"} */
  phase: "idle",
  /** @type {object|null} Portal-provided release metadata (normalised). */
  release: null,
  /** @type {{latestYmlUrl:string, expiresAt:string}|null} */
  feed: null,
  /** @type {number} 0..100 */
  downloadPercent: 0,
  /** @type {string|null} */
  error: null,
  /** @type {string|null} ISO timestamp of last successful check. */
  lastCheckAt: null,
};
let _updateCheckTimer = null;
/** @type {import("builder-util-runtime").CancellationToken|null} */
let _updateCancellationToken = null;

// ── SECURITY: Login brute-force protection ──────────────────────────────
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 60 * 1000; // in-memory fast-path lockout
const loginAttempts = new Map(); // key: username → { count, lockedUntil }
const loginInFlight = new Map(); // key: username → Promise chain (prevents concurrent TOCTOU bursts)
// Persisted, escalating lockout — survives an app restart so a brute-forcer
// can't clear the in-memory counter by relaunching the app. Each consecutive
// lockout (without a successful login in between) steps up the duration.
const LOGIN_LOCKS_KEY = "__login_locks"; // { [key]: { lockedUntil, level } }
const LOGIN_LOCKOUT_STEPS_MS = [
  60 * 1000,
  5 * 60 * 1000,
  15 * 60 * 1000,
  60 * 60 * 1000,
];
const LOGIN_LOCK_RETENTION_MS = 24 * 60 * 60 * 1000; // prune stale keys after 24h
const SUPPORT_MAX_ATTEMPTS = 5;
const SUPPORT_LOCKOUT_MS = 10 * 60 * 1000;
const supportAttempts = new Map(); // key: sender id → { count, lockedUntil }
const MFA_MAX_ATTEMPTS = 5;
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MFA_RECOVERY_LOCKOUT_MS = 10 * 60 * 1000;
const MFA_POLICY_MODES = new Set([
  "disabled",
  "optional",
  "required_owner",
  "required_all",
]);
const mfaChallenges = new Map(); // challenge id → password-verified login/enrollment state
const recoveryAttempts = new Map(); // sender id → recovery-code throttle

let db = null;
let activeDbPath = null;
let walCheckpointInterval = null; // handle for the periodic WAL flush timer
let isQuitting = false; // set once shutdown starts so late IPC never re-touches the DB
let projectionUpgradeWorker = null;
let projectionUpgradeStatus = { state: "NOT_REQUIRED", percent: 100, processedRecords: 0, totalRecords: 0 };

// ── LAN Multi-Terminal state (ADR 001) ──────────────────────────────────
let lanMode = "standalone"; // "standalone" | "host" | "client"
let lanHostController = null;
let lanClient = null;
let clientStorageCache = {};
const ipcHandlerRegistry = new Map();
let activateLanClientFn = null;

function getLanConfigPath() {
  if (HW_E2E && process.env.PARTFLOW_LAN_CONFIG_PATH) {
    return process.env.PARTFLOW_LAN_CONFIG_PATH;
  }
  return path.join(app.getPath("userData"), "lan-config.json");
}

function getLanCertPath() {
  if (HW_E2E && process.env.PARTFLOW_LAN_CERT_PATH) {
    return process.env.PARTFLOW_LAN_CERT_PATH;
  }
  return path.join(app.getPath("userData"), "lan-host-cert.json");
}

function getPublicLanStatus() {
  return {
    mode: lanMode,
    host: lanHostController
      ? lanHostController.getStatus()
      : {
          running: false,
          port: null,
          bindAddress: null,
          fingerprint: "",
          localAddresses: [],
          onlineCount: 0,
          terminals: [],
        },
    client: lanClient ? lanClient.getStatus() : null,
  };
}

function broadcastLanStatus() {
  const status = getPublicLanStatus();
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send("lan:status-changed", status);
    }
  }
}

function broadcastLanRemoteRevision(payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send("lan:remote-revision", payload);
    }
  }
}

async function bootstrapLanMode() {
  try {
    if (HW_E2E && process.env.PARTFLOW_LAN_HOST_PORT && lanHostController) {
      const port = Number(process.env.PARTFLOW_LAN_HOST_PORT);
      if (Number.isInteger(port) && port >= 0 && port <= 65535) {
        await lanHostController.start({ port, bindAddress: "127.0.0.1" });
        lanMode = "host";
        broadcastLanStatus();
        return;
      }
    }
    const cfg = loadLanConfig(getLanConfigPath(), HW_E2E ? null : safeStorage);
    if (cfg.mode === "host" && lanHostController) {
      const port = Number(cfg.host?.port) || DEFAULT_LAN_PORT;
      const bindAddress = String(cfg.host?.bindAddress || "0.0.0.0");
      await lanHostController.start({ port, bindAddress });
      lanMode = "host";
      broadcastLanStatus();
    } else if (cfg.mode === "client" && cfg.client && typeof activateLanClientFn === "function") {
      activateLanClientFn(cfg.client);
    }
  } catch (err) {
    if (HW_E2E) console.error("[lan] bootstrap failed:", err?.message || err);
  }
}
let projectionUpgradePeakRssBytes = 0;
let einvoicingController = null;
const printDocumentNames = new Map();
const rendererSessions = new Map(); // key: webContents id → { userId, role, createdAt, lastActivityAt }
const rendererFinancialRevisions = new Map(); // key: webContents id → number

function isSmokeTestRun() {
  return (
    process.argv.includes("--smoke-test") ||
    process.env.HELPERS_SMOKE_TEST === "1"
  );
}

function exitForSmokeTest() {
  isQuitting = true;
  try {
    closeDatabase();
  } catch {
    // Ignore shutdown cleanup errors in smoke mode.
  } finally {
    app.exit(0);
  }
}

const permissionTemplate = {
  products: { view: true, add: true, edit: true, delete: true },
  inventory: { view: true, adjust: true },
  purchaseInvoices: {
    view: true,
    add: true,
    edit: true,
    pay: true,
    delete: true,
  },
  salesInvoices: {
    view: true,
    add: true,
    receive: true,
    cancel: true,
    delete: true,
  },
  customers: { view: true, add: true, edit: true, delete: true },
  suppliers: {
    view: true,
    add: true,
    edit: true,
    delete: true,
    commissions: true,
  },
  drivers: { view: true, add: true, edit: true, delete: true },
  returns: { view: true, add: true },
  alerts: { view: true },
  cashbox: { view: true, add: true, spend: true, editOpeningBalance: true },
  reports: { view: true },
  einvoicing: { view: true, configure: true, submit: true, cancel: true },
};

if (process.platform === "win32") {
  app.setAppUserModelId(APP_ID);
}

function getAppIconPath() {
  const iconFileName = process.platform === "win32" ? "icon.ico" : "icon.png";
  const iconCandidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, "build", iconFileName),
        path.join(process.resourcesPath, "app.asar", "build", iconFileName),
        path.join(process.resourcesPath, "app", "build", iconFileName),
      ]
    : [path.join(__dirname, "..", "build", iconFileName)];

  return (
    iconCandidates.find((candidate) => fs.existsSync(candidate)) ||
    iconCandidates[0]
  );
}

const branchCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  address: z.string().trim().max(240).optional(),
  phone: z.string().trim().max(40).optional(),
});

function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function normalizeUsername(username) {
  return String(username || "")
    .trim()
    .slice(0, MAX_USERNAME_LENGTH);
}

function normalizePassword(password) {
  return String(password ?? "");
}

function isPasswordLengthAllowed(password, minLength = 0) {
  const cleanPassword = normalizePassword(password);
  return (
    cleanPassword.length >= minLength &&
    cleanPassword.length <= MAX_PASSWORD_LENGTH
  );
}

function isArgonPasswordHash(value) {
  return typeof value === "string" && value.startsWith("$argon2");
}

// safeUserForRenderer and safeUsersForRenderer imported from ./storage-security.cjs

const SESSION_ABSOLUTE_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_IDLE_TTL_MS = 4 * 60 * 60 * 1000;

function getSession(event) {
  const sessionInfo = rendererSessions.get(event.sender.id) || null;
  if (!sessionInfo) return null;
  const now = Date.now();
  if (
    (sessionInfo.createdAt && now - sessionInfo.createdAt > SESSION_ABSOLUTE_TTL_MS) ||
    (sessionInfo.lastActivityAt && now - sessionInfo.lastActivityAt > SESSION_IDLE_TTL_MS)
  ) {
    rendererSessions.delete(event.sender.id);
    return null;
  }
  sessionInfo.lastActivityAt = now;
  return sessionInfo;
}

function setSession(event, user) {
  if (!user?.id) return;
  const now = Date.now();
  rendererSessions.set(event.sender.id, {
    userId: user.id,
    role: user.role,
    createdAt: now,
    lastActivityAt: now,
  });
}

function clearSession(event) {
  rendererSessions.delete(event.sender.id);
}

function revokeUserSessions(userId, keepSenderId = null) {
  for (const [senderId, info] of rendererSessions.entries()) {
    if (info?.userId === userId && senderId !== keepSenderId) {
      rendererSessions.delete(senderId);
      rendererFinancialRevisions.delete(senderId);
    }
  }
  try {
    lanHostController?.revokeUserSessions?.(userId);
  } catch {
    // Ignore if LAN host is inactive.
  }
}

function hasOwnerSession(event) {
  return getSession(event)?.role === "owner";
}

// The first-run wizard asks for backup/invoice folders before it creates the
// owner account. Preserve that one-time bootstrap path while keeping directory
// access owner-only after the first user exists.
function canSelectSetupDirectory(event) {
  return hasOwnerSession(event) || getUsers().length === 0;
}

// Resolve the full stored user record for the caller's session (permissions live
// on the user object, not on the lightweight session record).
function getSessionUser(event) {
  const info = getSession(event);
  if (!info) return null;
  const user = getUsers().find((u) => u.id === info.userId) || null;
  if (!user) return null;
  const terminalBranchId = event?.lanTerminal?.branchId || "";
  return terminalBranchId ? { ...user, _terminalBranchId: terminalBranchId } : user;
}

function getRawSessionUserBySenderId(senderId) {
  const info = rendererSessions.get(senderId);
  if (!info) return null;
  return getUsers().find((u) => u.id === info.userId) || null;
}

// SECURITY: server-side authorization for a permission module. Mirrors the
// renderer's hasPermission() so print/PDF IPC can't be used to read documents
// the caller has no "view" permission for. Owners always pass.
function sessionCanViewModule(event, module) {
  const user = getSessionUser(event);
  if (!user) return false;
  if (user.role === "owner") return true;
  const perms = user.permissions;
  return Boolean(perms && perms[module] && perms[module].view);
}

function sessionCanMutateModule(event, module, action = "add") {
  const user = getSessionUser(event);
  if (!user) return false;
  if (user.role === "owner") return true;
  return Boolean(user.permissions?.[module]?.[action]);
}

// Quotations and sales share the sales permission. Assigned staff also need
// access to the document's branch before the privileged print window exists.
function printAccessError(event, route) {
  const user = getSessionUser(event);
  if (!user) return "not_authenticated";
  let cleanRoute;
  try { cleanRoute = normalizePrintRoute(route); }
  catch { return "invalid_route"; }
  const module = cleanRoute.startsWith("/purchases/") ? "purchaseInvoices" : "salesInvoices";
  if (!sessionCanViewModule(event, module)) return "not_authorized";
  if (!assignedBranchId(user)) return null;
  try {
    const { invoice } = getInvoiceForPrint(cleanRoute);
    return branchAccessAllowed(user, invoice.branchId) ? null : "branch_access_denied";
  } catch (error) {
    return error.message || "print_failed";
  }
}

function getMachineMaterial() {
  try {
    return machineIdSync(true);
  } catch {
    return sha256(
      [os.hostname(), os.platform(), os.arch(), os.cpus()?.[0]?.model || "cpu"]
        .filter(Boolean)
        .join("|"),
    );
  }
}

// ── Hardware probes ───────────────────────────────────────────────────────
//
// Both probes shell out to PowerShell, and a probe that came back empty used
// to silently change this machine's identity: the fingerprint dropped empty
// components, so a single missed reading shifted every later component into a
// different slot and minted a brand-new machine hash. The license then read
// as `machine_mismatch` and the app demanded a fresh serial on the next
// launch. Two things stop that now — retries with a timeout long enough for a
// cold-boot PowerShell start, and a last-known-good cache in the encrypted
// kv_store that a failed probe falls back to.
const FINGERPRINT_PROBE_CACHE_KEY = "__fingerprint_probes";

function runPowerShellProbe(command) {
  // 5s was not enough on a machine still booting with antivirus scanning the
  // PowerShell host; two attempts at 15s each cost nothing on a warm machine
  // (the probes run once per launch) and turn a fingerprint-breaking timeout
  // back into a normal read.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const out = childProcess.execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", command],
        { encoding: "utf8", timeout: 15000, windowsHide: true },
      );
      const value = out.trim();
      if (value) return value;
    } catch {
      /* fall through to the retry, then to the cached value */
    }
  }
  return "";
}

function readProbeCache() {
  try {
    const parsed = JSON.parse(storageGet(FINGERPRINT_PROBE_CACHE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    // Storage not open yet, or the row is unreadable. Not fatal: a live probe
    // still answers, we just lose the fallback for this launch.
    return {};
  }
}

/** Runs `probe`, remembering the last non-empty answer. A failed probe returns
 *  the remembered value rather than "" so the fingerprint holds still. */
function probeWithCache(name, probe) {
  const cache = readProbeCache();
  const fresh = probe();
  if (!fresh) return cache[name] || "";
  if (cache[name] !== fresh) {
    try {
      storageSet(
        FINGERPRINT_PROBE_CACHE_KEY,
        JSON.stringify({ ...cache, [name]: fresh }),
      );
    } catch {
      /* best effort — the fresh reading is still what we use this run */
    }
  }
  return fresh;
}

function getSmbiosUuid() {
  if (process.platform !== "win32") return "";
  return runPowerShellProbe(
    "(Get-CimInstance -ClassName Win32_ComputerSystemProduct).UUID",
  );
}

function getPrimaryDiskSerial() {
  if (process.platform !== "win32") return "";
  return runPowerShellProbe(
    "(Get-CimInstance -ClassName Win32_DiskDrive | Sort-Object Index | Select-Object -First 1).SerialNumber",
  );
}

// Anti-clone hardware fingerprint used ONLY for license binding
// (getMachineCode/getMachineHash) — deliberately NOT used for getDbKey or the
// MFA-secret derivations below, which stay on the MachineGuid-only
// getMachineMaterial() so a fingerprint change here never orphans an existing
// encrypted database or MFA enrollment. MachineGuid alone is a single
// registry value that a raw disk-image clone reproduces verbatim; combining
// it with the SMBIOS system UUID, primary disk serial, and a physical MAC
// address (none of which live in the cloned filesystem image alone —
// SMBIOS/disk serial come from the physical hardware) means a clone landing
// on different physical hardware gets a different license fingerprint. This
// does not stop a byte-identical clone of BOTH the disk and the underlying
// VM/hardware (e.g. a VM snapshot restored on the same host), and it is still
// local offline logic — it raises the bar on the common "image one machine,
// deploy to N POS terminals" cloning path, it does not add real seat counting
// (which needs server-side enforcement, out of scope here).
//
// The pure half — which MACs count, how the components are joined, which
// variants an existing license may match — lives in machine-fingerprint.cjs
// so it can be unit-tested without Electron. MUST stay in sync with the
// identical derivation in autoparts-license-studio/scripts/license-studio.cjs
// and generate-license.cjs.
let _fingerprintPartsCache = null;
function getFingerprintParts() {
  if (_fingerprintPartsCache) return _fingerprintPartsCache;
  _fingerprintPartsCache = {
    machineGuid: getMachineMaterial(),
    smbiosUuid: probeWithCache("smbiosUuid", getSmbiosUuid),
    diskSerial: probeWithCache("diskSerial", getPrimaryDiskSerial),
  };
  return _fingerprintPartsCache;
}

function listMacAddresses() {
  return collectMacAddresses(os.networkInterfaces());
}

let _licenseFingerprintCache = null;
function getLicenseFingerprintMaterial() {
  if (_licenseFingerprintCache) return _licenseFingerprintCache;
  _licenseFingerprintCache = buildFingerprintMaterial(
    getFingerprintParts(),
    pickPrimaryMac(listMacAddresses()),
  );
  return _licenseFingerprintCache;
}

function getMachineCode() {
  return machineCodeFromMaterial(getLicenseFingerprintMaterial(), APP_SALT);
}

function getMachineHash() {
  return sha256(getMachineCode());
}

// Bindings that already proved themselves on this machine, alongside the
// stable-core hash they were proved under. Licenses issued before the
// fingerprint was stabilised are bound to whatever MAC the old rule picked —
// often a Hyper-V address that Windows will re-draw. Without this, the next
// re-draw kicks a paying customer back to the activation screen exactly the
// way the original bug did. The record is only honoured while the stable core
// still matches, and it lives in the machine-bound encrypted store, so it
// cannot be carried to another machine.
const LICENSE_BOUND_HASHES_KEY = "__license_bound_hashes";
const MAX_REMEMBERED_BINDINGS = 8;

function readRememberedBindings() {
  try {
    const parsed = JSON.parse(storageGet(LICENSE_BOUND_HASHES_KEY) || "null");
    if (!parsed || parsed.core !== stableCoreHash(getFingerprintParts(), APP_SALT))
      return []; // different machine core — the memory no longer applies
    return Array.isArray(parsed.hashes) ? parsed.hashes : [];
  } catch {
    return [];
  }
}

function rememberBinding(hash) {
  try {
    const current = readRememberedBindings();
    if (current.includes(hash)) return;
    storageSet(
      LICENSE_BOUND_HASHES_KEY,
      JSON.stringify({
        core: stableCoreHash(getFingerprintParts(), APP_SALT),
        hashes: [hash, ...current].slice(0, MAX_REMEMBERED_BINDINGS),
      }),
    );
  } catch {
    /* best effort — validation already succeeded for this launch */
  }
}

/** True when `hash` identifies this machine: either under a variant it can
 *  present right now (see acceptedMachineHashes in machine-fingerprint.cjs),
 *  or under one it presented before while it was the same machine. */
function isMachineHashAccepted(hash) {
  if (!hash) return false;
  const live = acceptedMachineHashes(
    getFingerprintParts(),
    listMacAddresses(),
    APP_SALT,
  );
  if (live.has(hash)) {
    rememberBinding(hash);
    return true;
  }
  return readRememberedBindings().includes(hash);
}

function getDbKey() {
  return sha256(`${APP_SALT}:db:${getMachineMaterial()}`);
}

// Backup encryption — delegates to the pure backup-crypto module so the
// encrypt/decrypt logic can be unit-tested independently of main.cjs.
const {
  encryptBackupContent,
  decryptBackupContent,
  encryptBackupWithPassphrase,
  encryptBackupWithPassphraseAsync,
  decryptBackupWithPassphrase,
  getBackupEnvelopeVersion,
} = require("./backup-crypto.cjs");

function getBackupKey() {
  // Bind to the machine so v1 (silent/automatic) backups are not trivially
  // decryptable on a different device. Previously this was just
  // sha256(APP_SALT:backup) — identical on every installation.
  return Buffer.from(
    sha256(`${APP_SALT}:backup:${getMachineMaterial()}`),
    "hex",
  );
}

function normalizeBackupPassphrase(passphrase) {
  return typeof passphrase === "string" ? passphrase.trim() : "";
}

// A non-empty passphrase produces a portable, passphrase-protected v2 envelope;
// otherwise we fall back to the app-key v1 envelope (silent folder backups).
function encryptBackup(plaintext, passphrase) {
  const pass = normalizeBackupPassphrase(passphrase);
  if (pass) return encryptBackupWithPassphrase(plaintext, pass);
  return encryptBackupContent(plaintext, getBackupKey());
}

// Legacy key used before per-machine binding was added. Needed to restore
// v1 backups that were created before this change.
function getLegacyBackupKey() {
  return Buffer.from(sha256(`${APP_SALT}:backup`), "hex");
}

// Chooses the decryptor by envelope version. v2 requires the passphrase; v1
// (and legacy) use the app key — try the new per-machine key first, then
// fall back to the legacy global key for pre-migration backups.
function decryptBackup(encryptedStr, passphrase) {
  const version = getBackupEnvelopeVersion(encryptedStr);
  // v3 is v2 plus gzip; both are passphrase-sealed, so both take this branch.
  // Testing for 2 alone would send every compressed archive down the app-key
  // path and fail to restore it.
  if (version === 2 || version === 3) {
    const pass = normalizeBackupPassphrase(passphrase);
    if (!pass) throw new Error("passphrase_required");
    return decryptBackupWithPassphrase(encryptedStr, pass);
  }
  // Try per-machine key first (new backups), then legacy global key (old ones)
  try {
    return decryptBackupContent(encryptedStr, getBackupKey());
  } catch {
    return decryptBackupContent(encryptedStr, getLegacyBackupKey());
  }
}

function openDatabase() {
  if (db) return db;

  const openStarted = performance.now();

  const dbPath =
    HW_E2E && process.env.HW_E2E_DB_PATH
      ? process.env.HW_E2E_DB_PATH
      : path.join(app.getPath("userData"), getTrialRuntime().getDatabaseFileName());
  const isDemoSandboxDb = !HW_E2E && getTrialRuntime().getWorkspaceMode() === "demo";
  activeDbPath = dbPath;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const existed = fs.existsSync(dbPath);

  let stageStarted = performance.now();
  db = new Database(dbPath);
  phase9Record("database-construct", stageStarted, { existed });
  // SECURITY: Use parameterized key setting to prevent SQL injection.
  // The key is hex-only (SHA-256 output) but we use x'' literal for safety.
  stageStarted = performance.now();
  const dbKeyHex = getDbKey();
  phase9Record("database-key-derivation", stageStarted);
  stageStarted = performance.now();
  if (existed) {
    db.pragma(`key="x'${dbKeyHex}'"`);
  } else {
    db.pragma(`rekey="x'${dbKeyHex}'"`);
  }
  phase9Record("sqlcipher-initialize", stageStarted);
  stageStarted = performance.now();
  db.pragma("journal_mode = WAL");
  db.prepare(
    "CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)",
  ).run();
  if (isDemoSandboxDb) {
    const hasUsers = db.prepare("SELECT 1 FROM kv_store WHERE key = ?").get(`${STORE_PREFIX}users`);
    if (!hasUsers) {
      const { buildDemoSandboxEntries } = require("./demo-sandbox-seed.cjs");
      const demoPassHash = sha256("demo1234");
      const seedEntries = buildDemoSandboxEntries(STORE_PREFIX, demoPassHash);
      const seedStmt = db.prepare(
        "INSERT OR REPLACE INTO kv_store (key, value, updated_at) VALUES (?, ?, ?)",
      );
      const seededAt = new Date().toISOString();
      db.transaction(() => {
        for (const [k, v] of Object.entries(seedEntries)) {
          seedStmt.run(k, v, seededAt);
        }
      })();
    }
  }
  db.prepare(
    `CREATE TABLE IF NOT EXISTS user_mfa (
      user_id TEXT PRIMARY KEY,
      secret_encrypted TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      enrolled_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_used_counter INTEGER
    )`,
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
      user_id TEXT NOT NULL,
      code_digest TEXT NOT NULL,
      created_at TEXT NOT NULL,
      consumed_at TEXT,
      PRIMARY KEY (user_id, code_digest)
    )`,
  ).run();
  db.prepare(
    "CREATE INDEX IF NOT EXISTS idx_mfa_recovery_digest ON mfa_recovery_codes(code_digest, consumed_at)",
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS auth_security_policy (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      mode TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS mfa_attempt_locks (
      user_id TEXT PRIMARY KEY,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
  ).run();
  db.prepare(
    `CREATE TABLE IF NOT EXISTS consumed_support_codes (
      support_id TEXT PRIMARY KEY,
      consumed_at TEXT NOT NULL
    )`,
  ).run();
  db.prepare(
    "INSERT OR IGNORE INTO auth_security_policy (id, mode, updated_at) VALUES (1, 'optional', ?)",
  ).run(new Date().toISOString());
  // Projection control metadata is tiny. Derived tables are created/upgraded by
  // the authenticated worker workflow, never by the first Dashboard query.
  queryProjection.createControlSchema(db);
  db.prepare("DELETE FROM kv_store WHERE key = ?").run(AUTH_STATE_KEY);
  phase9Record("schema-and-migration-checks", stageStarted);

  // Flush the WAL file periodically so it never grows unboundedly.
  // A large WAL file makes every read slower over time — this is a key cause
  // of the renderer freezing after hours of use.
  // Clear any prior timer first so repeated open/close cycles don't leak timers.
  if (walCheckpointInterval) clearInterval(walCheckpointInterval);
  walCheckpointInterval = setInterval(
    () => {
      try {
        db?.pragma("wal_checkpoint(PASSIVE)");
      } catch {
        /* ignore */
      }
    },
    10 * 60 * 1000,
  ); // every 10 minutes

  phase9Record("database-open-total", openStarted, { existed });
  return db;
}

// Tear down the DB cleanly: stop the WAL timer, drop cached prepared statements
// (they hold a reference to the connection and become "not open" after close),
// then close and null the handle. Resetting the statement cache is what prevents
// a late synchronous IPC call (e.g. storage:get during shutdown) from touching a
// stale statement and throwing "The database connection is not open".
function closeDatabase() {
  if (walCheckpointInterval) {
    clearInterval(walCheckpointInterval);
    walCheckpointInterval = null;
  }
  _stmtGet = null;
  _stmtSet = null;
  _stmtRemove = null;
  _stmtClearPrefix = null;
  try {
    db?.close();
  } finally {
    db = null;
  }
}

function publicProjectionStatus(status = projectionUpgradeStatus) {
  const result = {
    state: status.state,
    percent: Number(status.percent) || 0,
    processedRecords: Number(status.processedRecords) || 0,
    totalRecords: Number(status.totalRecords) || 0,
    entity: status.entity || "",
    chunk: Number(status.chunk) || 0,
    chunks: Number(status.chunks) || 0,
    detail: status.detail || status.stageDetail || "",
    errorCode: status.errorCode || "",
    completedAt: status.completedAt || "",
    workerRssBytes: Number(status.workerRssBytes) || 0,
    mainRssBytes: process.memoryUsage().rss,
  };
  if (HW_E2E) {
    result.sourceSignature = status.sourceSignature || "";
    result.completionValid = Boolean(status.completionValid);
    result.currentEntities = status.currentEntities || [];
    result.pendingEntities = status.pendingEntities || [];
    result.snapshot = status.snapshot || [];
  }
  return result;
}

function broadcastProjectionStatus() {
  const status = publicProjectionStatus();
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send("projection:progress", status);
  }
}

function detectProjectionUpgrade() {
  let detected = queryProjection.inspectUpgrade(openDatabase());
  // Phase 12B databases already have fully validated v6 per-entity markers.
  // Adopt them without rebuilding; this is metadata-only and preserves the
  // current-version no-op contract.
  if (detected.state === "NOT_REQUIRED" && !detected.completionValid) detected = queryProjection.adoptCurrentProjection(openDatabase());
  projectionUpgradeStatus = {
    ...projectionUpgradeStatus,
    ...detected,
    state: detected.state,
    percent: detected.state === "NOT_REQUIRED" ? 100 : detected.state === "FAILED" ? 0 : 0,
    processedRecords: detected.state === "NOT_REQUIRED" ? detected.totalRecords : 0,
  };
  return publicProjectionStatus();
}

function startProjectionUpgrade() {
  if (projectionUpgradeWorker) return publicProjectionStatus();
  const detected = queryProjection.inspectUpgrade(openDatabase());
  if (detected.state === "NOT_REQUIRED") return detectProjectionUpgrade();
  const runId = crypto.randomUUID();
  projectionUpgradePeakRssBytes = 0;
  projectionUpgradeStatus = {
    state: "PREPARING", percent: 0, processedRecords: 0,
    totalRecords: detected.totalRecords, detail: "worker-start", runId,
  };
  broadcastProjectionStatus();
  const worker = new Worker(path.join(__dirname, "projection-upgrade-worker.cjs"), {
    workerData: { dbPath: activeDbPath, dbKeyHex: getDbKey(), runId },
  });
  projectionUpgradeWorker = worker;
  worker.on("message", (message) => {
    projectionUpgradePeakRssBytes = Math.max(projectionUpgradePeakRssBytes, Number(message.workerRssBytes) || 0);
    if (message.type === "progress") {
      projectionUpgradeStatus = { ...projectionUpgradeStatus, ...message.progress, workerRssBytes: projectionUpgradePeakRssBytes };
      broadcastProjectionStatus();
    } else if (message.type === "complete") {
      projectionUpgradeStatus = { ...projectionUpgradeStatus, ...message.result, state: "COMPLETE", percent: 100, workerRssBytes: projectionUpgradePeakRssBytes };
      broadcastProjectionStatus();
    } else if (message.type === "failed") {
      projectionUpgradeStatus = { ...projectionUpgradeStatus, state: "FAILED", errorCode: message.error || "projection_upgrade_failed", workerRssBytes: projectionUpgradePeakRssBytes };
      broadcastProjectionStatus();
    }
  });
  worker.on("error", (error) => {
    projectionUpgradeStatus = { ...projectionUpgradeStatus, state: "FAILED", errorCode: String(error?.message || "projection_worker_failed").slice(0, 240) };
    broadcastProjectionStatus();
  });
  worker.on("exit", (code) => {
    if (projectionUpgradeWorker === worker) projectionUpgradeWorker = null;
    if (code !== 0 && projectionUpgradeStatus.state !== "FAILED") {
      projectionUpgradeStatus = { ...projectionUpgradeStatus, state: "INTERRUPTED", errorCode: "projection_worker_interrupted" };
      broadcastProjectionStatus();
    }
  });
  return publicProjectionStatus();
}

async function interruptProjectionUpgrade() {
  const worker = projectionUpgradeWorker;
  if (!worker) return;
  projectionUpgradeWorker = null;
  try { await worker.terminate(); } catch { /* shutdown remains safe */ }
  projectionUpgradeStatus = { ...projectionUpgradeStatus, state: "INTERRUPTED", errorCode: "user_closed_during_upgrade" };
}

function projectionQueriesAvailable() {
  if (!["COMPLETE", "NOT_REQUIRED"].includes(projectionUpgradeStatus.state)) return false;
  try {
    const database = openDatabase();
    if (database.prepare("SELECT version FROM pf_projection_completion WHERE singleton=1").get()?.version !== queryProjection.VERSION) return false;
    require("./sales-numbering.cjs").repairPlaceholderSalesNumbers(database, queryProjection);
    return true;
  } catch { return false; }
}

// Cached prepared statements — created once after DB is first opened.
let _stmtGet = null;
let _stmtSet = null;
let _stmtRemove = null;
let _stmtClearPrefix = null;

function getStmtGet() {
  if (!_stmtGet)
    _stmtGet = openDatabase().prepare(
      "SELECT value FROM kv_store WHERE key = ?",
    );
  return _stmtGet;
}
function getStmtSet() {
  if (!_stmtSet)
    _stmtSet = openDatabase().prepare(
      "INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    );
  return _stmtSet;
}
function getStmtRemove() {
  if (!_stmtRemove)
    _stmtRemove = openDatabase().prepare("DELETE FROM kv_store WHERE key = ?");
  return _stmtRemove;
}
function getStmtClearPrefix() {
  if (!_stmtClearPrefix)
    _stmtClearPrefix = openDatabase().prepare(
      "DELETE FROM kv_store WHERE key LIKE ?",
    );
  return _stmtClearPrefix;
}

function storageGet(key) {
  const row = getStmtGet().get(key);
  return row?.value ?? null;
}

function storageSet(key, value) {
  getStmtSet().run(key, String(value), new Date().toISOString());
  return true;
}

function storageRemove(key) {
  getStmtRemove().run(key);
  return true;
}

function storageClearPrefix(prefix) {
  getStmtClearPrefix().run(`${prefix}%`);
  return true;
}

function readJsonKey(key, fallback) {
  const raw = storageGet(key);
  if (!raw) return fallback;
  // Large collections are stored as chunks with the base row left as a
  // tombstone. Reassemble here rather than at each call site: this function is
  // how the main process reads shop data, and a caller that forgot would get
  // the fallback — an empty array — with nothing to indicate anything was
  // wrong. That is exactly how the commerce snapshot came to upload an empty
  // shop to the portal.
  if (isChunkedTombstone(raw)) {
    const rebuilt = readChunkedCollection(key, (rowKey) => storageGet(rowKey));
    return rebuilt === null ? fallback : rebuilt;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonKey(key, value) {
  return storageSet(key, JSON.stringify(value));
}

const BUSINESS_CHUNK_SIZE = 500;
const BUSINESS_CHUNK_TOMBSTONE = '"__partflow_chunked__"';
const businessChunkKey = (name, index) => `${STORE_PREFIX}${name}#${String(index).padStart(4, "0")}`;

function readPendingRow(rows, key) {
  return Object.hasOwn(rows, key) ? rows[key] : storageGet(key);
}

function readChunkMeta(name, rows = {}) {
  const base = `${STORE_PREFIX}${name}`;
  const rawBase = readPendingRow(rows, base);
  if (rawBase && rawBase !== BUSINESS_CHUNK_TOMBSTONE) {
    const value = JSON.parse(rawBase);
    if (!Array.isArray(value)) throw new Error(`invalid_${name}`);
    return { legacy: value, chunks: value.length ? 1 : 0, total: value.length };
  }
  const raw = readPendingRow(rows, `${base}#meta`);
  if (!raw) return { legacy: null, chunks: 0, total: 0 };
  const meta = JSON.parse(raw);
  if (!Number.isInteger(meta?.chunks) || meta.chunks < 0 || !Number.isInteger(meta?.total) || meta.total < 0) {
    throw new Error(`invalid_${name}_meta`);
  }
  return { legacy: null, chunks: meta.chunks, total: meta.total };
}

function writeWholeChunkedRows(name, value, rows) {
  const previous = readChunkMeta(name, rows);
  const chunks = Math.ceil(value.length / BUSINESS_CHUNK_SIZE);
  for (let index = 0; index < chunks; index += 1) {
    rows[businessChunkKey(name, index)] = JSON.stringify(value.slice(index * BUSINESS_CHUNK_SIZE, (index + 1) * BUSINESS_CHUNK_SIZE));
  }
  for (let index = chunks; index < previous.chunks; index += 1) rows[businessChunkKey(name, index)] = "[]";
  rows[`${STORE_PREFIX}${name}#meta`] = JSON.stringify({ chunks, size: BUSINESS_CHUNK_SIZE, total: value.length });
  rows[`${STORE_PREFIX}${name}`] = BUSINESS_CHUNK_TOMBSTONE;
}

function appendChunkedRows(name, additions, rows) {
  if (!additions.length) return;
  const meta = readChunkMeta(name, rows);
  if (meta.legacy) {
    writeWholeChunkedRows(name, [...meta.legacy, ...additions], rows);
    return;
  }
  let chunks = meta.chunks;
  let tail = [];
  if (chunks > 0) {
    const tailKey = businessChunkKey(name, chunks - 1);
    tail = JSON.parse(readPendingRow(rows, tailKey) || "[]");
    if (!Array.isArray(tail)) throw new Error(`invalid_${name}_chunk`);
  }
  let pending = [...tail, ...additions];
  if (chunks === 0) chunks = 1;
  let index = chunks - 1;
  while (pending.length > BUSINESS_CHUNK_SIZE) {
    rows[businessChunkKey(name, index)] = JSON.stringify(pending.slice(0, BUSINESS_CHUNK_SIZE));
    pending = pending.slice(BUSINESS_CHUNK_SIZE);
    index += 1;
    chunks = Math.max(chunks, index + 1);
  }
  rows[businessChunkKey(name, index)] = JSON.stringify(pending);
  rows[`${STORE_PREFIX}${name}#meta`] = JSON.stringify({ chunks, size: BUSINESS_CHUNK_SIZE, total: meta.total + additions.length });
  rows[`${STORE_PREFIX}${name}`] = BUSINESS_CHUNK_TOMBSTONE;
}

function updateCanonicalRecords(name, updates, rows) {
  if (!updates.size) return;
  const db = openDatabase();
  const meta = readChunkMeta(name, rows);
  if (meta.legacy) {
    const next = meta.legacy.map((row) => updates.get(row?.id) || row);
    if (next.filter((row) => updates.has(row?.id)).length !== updates.size) throw new Error(`missing_${name}_record`);
    writeWholeChunkedRows(name, next, rows);
    return;
  }
  const locations = db.prepare("SELECT id,chunk_index,ordinal FROM pf_query_records WHERE entity=? AND id=?");
  const byChunk = new Map();
  for (const [id, value] of updates) {
    const loc = locations.get(name, id);
    if (!loc) throw new Error(`missing_${name}_record`);
    if (!byChunk.has(loc.chunk_index)) byChunk.set(loc.chunk_index, []);
    byChunk.get(loc.chunk_index).push({ id, ordinal: loc.ordinal, value });
  }
  for (const [chunkIndex, changes] of byChunk) {
    const key = businessChunkKey(name, chunkIndex);
    const chunk = JSON.parse(readPendingRow(rows, key) || "[]");
    if (!Array.isArray(chunk)) throw new Error(`invalid_${name}_chunk`);
    for (const change of changes) {
      const index = chunk[change.ordinal]?.id === change.id ? change.ordinal : chunk.findIndex((row) => row?.id === change.id);
      if (index < 0) throw new Error(`missing_${name}_record`);
      chunk[index] = change.value;
    }
    rows[key] = JSON.stringify(chunk);
  }
}

function updateBranchStockRows(branchId, soldByProduct, rows, updatedAt, products) {
  const meta = readChunkMeta("branchStocks", rows);
  const apply = (source) => {
    const found = new Set();
    const next = source.map((row) => {
      const sold = row?.branchId === branchId ? soldByProduct.get(row.productId) : 0;
      if (!sold) return row;
      found.add(row.productId);
      const product=products.get(row.productId);
      return {...require('./inventory-units.cjs').changeStockBaseUnits(product,row,-sold),updatedAt};
    });
    return { next, found };
  };
  if (meta.legacy) {
    const { next, found } = apply(meta.legacy);
    if ([...soldByProduct.keys()].some((id) => !found.has(id))) throw new Error("branch_stock_missing");
    writeWholeChunkedRows("branchStocks", next, rows);
    return next.filter((row) => row?.branchId === branchId && found.has(row?.productId));
  }
  const remaining = new Set(soldByProduct.keys());
  const patches = [];
  for (let index = 0; index < meta.chunks && remaining.size; index += 1) {
    const key = businessChunkKey("branchStocks", index);
    const chunk = JSON.parse(readPendingRow(rows, key) || "[]");
    if (!Array.isArray(chunk)) throw new Error("invalid_branchStocks_chunk");
    const { next, found } = apply(chunk);
    if (!found.size) continue;
    rows[key] = JSON.stringify(next);
    for (const id of found) {
      remaining.delete(id);
      const changed = next.find((row) => row?.branchId === branchId && row?.productId === id);
      if (changed) patches.push(changed);
    }
  }
  if (remaining.size) throw new Error("branch_stock_missing");
  return patches;
}

function readBranchStockRow(branchId, productId) {
  const meta = readChunkMeta("branchStocks");
  if (meta.legacy) return meta.legacy.find((row) => row?.branchId === branchId && row?.productId === productId) || null;
  for (let index = 0; index < meta.chunks; index += 1) {
    const chunk = JSON.parse(storageGet(businessChunkKey("branchStocks", index)) || "[]");
    if (!Array.isArray(chunk)) throw new Error("invalid_branchStocks_chunk");
    const row = chunk.find((candidate) => candidate?.branchId === branchId && candidate?.productId === productId);
    if (row) return row;
  }
  return null;
}

function updateCatalogProducts(productUpdates, rows) {
  if (!productUpdates.size) return;
  const meta = readChunkMeta("products", rows);
  if (meta.legacy) {
    writeWholeChunkedRows("products", meta.legacy.map((product) => productUpdates.get(product?.id) || product), rows);
    return;
  }
  const locate = openDatabase().prepare("SELECT id,chunk_index,ordinal FROM pf_catalog_search WHERE entity='products' AND id=?");
  const byChunk = new Map();
  for (const [id, value] of productUpdates) {
    const loc = locate.get(id);
    if (!loc) throw new Error("product_not_found");
    if (!byChunk.has(loc.chunk_index)) byChunk.set(loc.chunk_index, []);
    byChunk.get(loc.chunk_index).push({ id, ordinal: loc.ordinal, value });
  }
  for (const [chunkIndex, changes] of byChunk) {
    const key = businessChunkKey("products", chunkIndex);
    const chunk = JSON.parse(readPendingRow(rows, key) || "[]");
    for (const change of changes) {
      const index = chunk[change.ordinal]?.id === change.id ? change.ordinal : chunk.findIndex((row) => row?.id === change.id);
      if (index < 0) throw new Error("product_not_found");
      chunk[index] = change.value;
    }
    rows[key] = JSON.stringify(chunk);
  }
}

function readEffectiveCollection(name, rows = {}) {
  const base = `${STORE_PREFIX}${name}`;
  const rawBase = readPendingRow(rows, base);
  if (rawBase && rawBase !== BUSINESS_CHUNK_TOMBSTONE) {
    const value = JSON.parse(rawBase);
    if (!Array.isArray(value)) throw new Error(`invalid_${name}`);
    return value;
  }
  const rawMeta = readPendingRow(rows, `${base}#meta`);
  if (!rawMeta) return [];
  const meta = JSON.parse(rawMeta);
  if (!Number.isInteger(meta?.chunks) || meta.chunks < 0) throw new Error(`invalid_${name}_meta`);
  const result = [];
  for (let index = 0; index < meta.chunks; index += 1) {
    const part = JSON.parse(readPendingRow(rows, businessChunkKey(name, index)) || "[]");
    if (!Array.isArray(part)) throw new Error(`invalid_${name}_chunk`);
    result.push(...part);
  }
  if (Number.isInteger(meta.total) && result.length !== meta.total) throw new Error(`invalid_${name}_total`);
  return result;
}

function touchesBranchStockIntegrity(rows) {
  return Object.keys(rows).some((key) => ["branchStocks", "products", "branches"].some((name) => (
    key === `${STORE_PREFIX}${name}` || key.startsWith(`${STORE_PREFIX}${name}#`)
  )));
}

function assertPendingAccountingIntegrity(rows) {
  require("./cash-aggregate-safety.cjs").assertCashAggregate(openDatabase(), rows, readEffectiveCollection, readPendingRow);
  if (!touchesBranchStockIntegrity(rows)) return;
  const previousProducts = new Map(readEffectiveCollection("products").map((p) => [p.id, p]));
  const products = readEffectiveCollection("products", rows);
  const { assertAdditionalInventoryUnits } = require("./inventory-units.cjs");
  for (const product of products) {
    const prev = previousProducts.get(product.id);
    if (product.additionalUnits !== undefined || prev?.additionalUnits !== undefined) {
      assertAdditionalInventoryUnits(product, prev);
    }
  }
  assertBranchStockIntegrity(readEffectiveCollection("branchStocks", rows), products, readEffectiveCollection("branches", rows));
}

function storeIntegrationSecret(key, value) {
  const clean = String(value || "").trim();
  if (!clean) return false;
  if (safeStorage?.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(clean).toString("base64");
    return storageSet(key, `safe:${encrypted}`);
  }
  // Development/Linux fallback when no OS credential backend is available.
  // The key is still machine-bound and the plaintext is never exposed through
  // renderer storage or backups.
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getMfaEncryptionKey(),
    iv,
  );
  const body = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return storageSet(
    key,
    `machine:${Buffer.concat([iv, tag, body]).toString("base64")}`,
  );
}

function readIntegrationSecret(key) {
  const raw = storageGet(key);
  if (!raw) return "";
  try {
    if (raw.startsWith("safe:")) {
      if (!safeStorage?.isEncryptionAvailable()) return "";
      return safeStorage.decryptString(Buffer.from(raw.slice(5), "base64"));
    }
    if (raw.startsWith("machine:")) {
      const packed = Buffer.from(raw.slice(8), "base64");
      const iv = packed.subarray(0, 12);
      const tag = packed.subarray(12, 28);
      const body = packed.subarray(28);
      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        getMfaEncryptionKey(),
        iv,
      );
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString(
        "utf8",
      );
    }
  } catch {
    return "";
  }
  return "";
}

function cleanBostaConfig() {
  const stored = readJsonKey(BOSTA_CONFIG_KEY, {});
  const key = readIntegrationSecret(BOSTA_API_KEY);
  const webhookHeaderValue = readIntegrationSecret(BOSTA_WEBHOOK_HEADER_VALUE);
  const webhookPollToken = readIntegrationSecret(BOSTA_WEBHOOK_POLL_TOKEN);
  return {
    enabled: Boolean(stored.enabled),
    autoTrackingEnabled: stored.autoTrackingEnabled !== false,
    autoTrackingIntervalMinutes: [2, 5, 10, 15, 30].includes(
      Number(stored.autoTrackingIntervalMinutes),
    )
      ? Number(stored.autoTrackingIntervalMinutes)
      : 5,
    businessLocationId:
      String(stored.businessLocationId || "").trim() || undefined,
    webhookUrl: String(stored.webhookUrl || "").trim() || undefined,
    webhookHeaderName:
      String(stored.webhookHeaderName || "").trim() || undefined,
    webhookHeaderConfigured: Boolean(
      stored.webhookHeaderName && webhookHeaderValue,
    ),
    webhookHeaderHint: webhookHeaderValue
      ? `••••${webhookHeaderValue.slice(-4)}`
      : undefined,
    webhookRelayReady: Boolean(
      stored.webhookUrl && stored.webhookHeaderName && webhookHeaderValue && webhookPollToken,
    ),
    webhookPollTokenConfigured: Boolean(webhookPollToken),
    webhookPollTokenHint: webhookPollToken
      ? `••••${webhookPollToken.slice(-4)}`
      : undefined,
    defaultPackageType: [
      "SMALL",
      "MEDIUM",
      "LARGE",
      "Light Bulky",
      "Heavy Bulky",
    ].includes(stored.defaultPackageType)
      ? stored.defaultPackageType
      : "SMALL",
    allowOpenPackage: Boolean(stored.allowOpenPackage),
    configured: Boolean(key),
    apiKeyHint: key ? `••••${key.slice(-4)}` : undefined,
    lastTestedAt: stored.lastTestedAt,
    lastTestOk: stored.lastTestOk,
  };
}

async function bostaRequest(pathname, options = {}) {
  const apiKey = readIntegrationSecret(BOSTA_API_KEY);
  if (!apiKey) return { ok: false, status: 401, error: "api_key_missing" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${BOSTA_API_BASE}${pathname}`, {
      method: options.method || "GET",
      headers: {
        Authorization: apiKey,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text ? { message: text.slice(0, 500) } : null;
    }
    if (!response.ok) {
      const message = String(
        data?.message ||
          data?.error ||
          data?.errorMessage ||
          "bosta_request_failed",
      ).slice(0, 500);
      return { ok: false, status: response.status, error: message, data };
    }
    return { ok: true, status: response.status, data };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error?.name === "AbortError" ? "request_timeout" : "network_error",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function bostaPublicTrackingRequest(reference) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(
      `${BOSTA_TRACKING_API_BASE}/shipments/track/${encodeURIComponent(reference)}?lang=ar`,
      {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      },
    );
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          response.status === 404
            ? "tracking_not_found"
            : response.status === 429
              ? "rate_limit_exceeded"
              : "tracking_request_failed",
      };
    }
    return { ok: true, status: response.status, data };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error?.name === "AbortError" ? "request_timeout" : "network_error",
    };
  } finally {
    clearTimeout(timer);
  }
}

function bostaWebhookRelayUrl(webhookUrl, operation) {
  try {
    const parsed = new URL(String(webhookUrl || ""));
    if (parsed.protocol !== "https:") return "";
    parsed.search = "";
    parsed.hash = "";
    const webhookSuffix = "/v1/bosta/webhook";
    if (!parsed.pathname.endsWith(webhookSuffix)) return "";
    const basePath = parsed.pathname.slice(0, -webhookSuffix.length);
    parsed.pathname = `${basePath}${
      operation === "health"
        ? "/health"
        : operation === "ack"
          ? "/v1/bosta/events/ack"
          : "/v1/bosta/events"
    }`;
    return parsed.toString();
  } catch {
    return "";
  }
}

function bostaWebhookNetworkError(error) {
  const code = String(error?.cause?.code || error?.code || "").toUpperCase();
  if (["ENOTFOUND", "EAI_AGAIN", "EAI_FAIL"].includes(code)) {
    return "webhook_dns_unavailable";
  }
  if (
    code.startsWith("CERT_") ||
    code.startsWith("ERR_TLS_") ||
    [
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "SELF_SIGNED_CERT_IN_CHAIN",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    ].includes(code)
  ) {
    return "webhook_tls_invalid";
  }
  return "webhook_relay_unavailable";
}

async function testBostaWebhookRelay(input = {}) {
  const config = cleanBostaConfig();
  const webhookUrl = String(input?.webhookUrl || config.webhookUrl || "").trim();
  const pollToken = String(
    input?.webhookPollToken || readIntegrationSecret(BOSTA_WEBHOOK_POLL_TOKEN),
  ).trim();
  const healthUrl = bostaWebhookRelayUrl(webhookUrl, "health");
  const eventsUrl = bostaWebhookRelayUrl(webhookUrl, "events");
  if (!healthUrl || !eventsUrl) {
    return { ok: false, error: "invalid_webhook_relay_url", stage: "url" };
  }
  if (pollToken.length < 24 || pollToken.length > 2048) {
    return { ok: false, error: "invalid_webhook_poll_token", stage: "token" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const healthResponse = await fetch(healthUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const healthData = await healthResponse.json().catch(() => null);
    if (!healthResponse.ok || healthData?.ok !== true) {
      const serviceError = String(healthData?.error || "");
      return {
        ok: false,
        error: ["service_not_configured", "database_unavailable"].includes(
          serviceError,
        )
          ? `webhook_${serviceError}`
          : healthResponse.status === 404
            ? "webhook_service_not_found"
            : "webhook_health_failed",
        stage: "health",
        status: healthResponse.status,
      };
    }

    const eventsResponse = await fetch(eventsUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${pollToken}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    const eventsData = await eventsResponse.json().catch(() => null);
    if (!eventsResponse.ok || eventsData?.ok !== true) {
      return {
        ok: false,
        error:
          eventsResponse.status === 401
            ? "webhook_relay_unauthorized"
            : eventsResponse.status === 404
              ? "webhook_service_not_found"
              : "webhook_relay_unavailable",
        stage: "authorization",
        status: eventsResponse.status,
      };
    }

    return {
      ok: true,
      stage: "complete",
      service: String(healthData.service || "autoparts-bosta-webhook"),
      pendingEvents: Array.isArray(eventsData.events)
        ? eventsData.events.length
        : 0,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error?.name === "AbortError"
          ? "request_timeout"
          : bostaWebhookNetworkError(error),
      stage: "network",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function bostaWebhookRelayRequest(operation, ids) {
  const config = cleanBostaConfig();
  const url = bostaWebhookRelayUrl(config.webhookUrl, operation);
  const token = readIntegrationSecret(BOSTA_WEBHOOK_POLL_TOKEN);
  if (!url || !token) return { ok: false, error: "webhook_relay_not_configured" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      method: operation === "ack" ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: operation === "ack" ? JSON.stringify({ ids }) : undefined,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false,
        error:
          response.status === 401
            ? "webhook_relay_unauthorized"
            : "webhook_relay_unavailable",
      };
    }
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      error:
        error?.name === "AbortError"
          ? "request_timeout"
          : "webhook_relay_unavailable",
    };
  } finally {
    clearTimeout(timer);
  }
}

function bostaPickupLocations(data) {
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.data?.list)
      ? data.data.list
      : Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.pickupLocations)
          ? data.pickupLocations
          : [];
  return list
    .map((item) => ({
      id: String(item?._id || item?.id || ""),
      name: String(
        item?.name ||
          item?.locationName ||
          item?.address?.firstLine ||
          "موقع استلام",
      ),
    }))
    .filter((item) => item.id);
}

function cleanBostaDeliveryPayload(payload) {
  const receiverName = String(payload?.receiver?.fullName || "")
    .trim()
    .slice(0, 160);
  const nameParts = receiverName.split(/\s+/).filter(Boolean);
  const firstName = nameParts.shift() || "عميل";
  const lastName = nameParts.join(" ") || firstName;
  const phone = String(payload?.receiver?.phone || "")
    .replace(/[^0-9+]/g, "")
    .slice(0, 20);
  const email = String(payload?.receiver?.email || "")
    .trim()
    .toLowerCase()
    .slice(0, 160);
  const address = payload?.dropOffAddress || {};
  const city = String(address.bosta?.cityName || address.city || "")
    .trim()
    .slice(0, 120);
  const firstLine = String(address.addressLine || "")
    .trim()
    .slice(0, 400);
  if (!phone || !city || firstLine.length < 6)
    throw new Error("invalid_delivery_address");
  const dropOffAddress = {
    city,
    firstLine,
    isWorkAddress: false,
  };
  const optional = {
    cityId: address.bosta?.cityId,
    zoneId: address.bosta?.zoneId,
    districtId: address.bosta?.districtId,
    districtName: address.bosta?.districtName || address.district,
    secondLine: address.landmark,
    buildingNumber: address.buildingNumber,
    floor: address.floor,
    apartment: address.apartment,
  };
  for (const [key, value] of Object.entries(optional)) {
    const clean = String(value || "").trim();
    if (clean) dropOffAddress[key] = clean.slice(0, 160);
  }
  // Prefer Bosta IDs when the address was mapped from coverage data. For
  // legacy/manual addresses we still send the documented city text and let
  // Bosta validate coverage instead of blocking order creation locally.
  const specs = payload?.specs || {};
  const selectedSize = [
    "SMALL",
    "MEDIUM",
    "LARGE",
    "Light Bulky",
    "Heavy Bulky",
  ].includes(specs.packageType)
    ? specs.packageType
    : "SMALL";
  const packageType = ["Light Bulky", "Heavy Bulky"].includes(selectedSize)
    ? selectedSize
    : "Parcel";
  const result = {
    type: 10,
    businessReference: String(payload?.businessReference || "")
      .trim()
      .slice(0, 120),
    receiver: {
      firstName,
      lastName,
      phone,
      ...(email ? { email } : {}),
    },
    dropOffAddress,
    cod: Math.max(0, Number(payload?.cod) || 0),
    specs: {
      packageType,
      size: selectedSize,
      packageDetails: {
        itemsCount: Math.max(1, Math.round(Number(specs.itemsCount) || 1)),
        description: String(specs.description || "قطع غيار سيارات")
          .trim()
          .slice(0, 300),
      },
    },
    allowToOpenPackage: Boolean(payload?.allowOpenPackage),
  };
  const goodsValue = Math.max(0, Number(payload?.goodsValue) || 0);
  if (goodsValue > 0) result.goodsInfo = { amount: goodsValue };
  const businessLocationId = String(payload?.businessLocationId || "").trim();
  const notes = String(payload?.notes || "").trim();
  if (businessLocationId)
    result.businessLocationId = businessLocationId.slice(0, 160);
  if (notes) result.notes = notes.slice(0, 500);
  const integrationConfig = cleanBostaConfig();
  if (integrationConfig.webhookUrl) {
    result.webhookUrl = integrationConfig.webhookUrl;
    const webhookHeaderValue = readIntegrationSecret(
      BOSTA_WEBHOOK_HEADER_VALUE,
    );
    if (integrationConfig.webhookHeaderName && webhookHeaderValue) {
      result.webhookCustomHeaders = {
        [integrationConfig.webhookHeaderName]: webhookHeaderValue,
      };
    }
  }
  return result;
}

function getUsers() {
  const users = readJsonKey(`${STORE_PREFIX}users`, []);
  if (!Array.isArray(users)) return [];
  return users.map((user) => ({
    ...user,
    name: String(user.name || user.username || "").trim(),
  }));
}

function setUsers(users) {
  writeJsonKey(`${STORE_PREFIX}users`, users);
}

function getMfaEncryptionKey() {
  return Buffer.from(
    sha256(`${APP_SALT}:mfa-secret:${getMachineMaterial()}`),
    "hex",
  );
}

function getMfaRecoveryPepper() {
  return Buffer.from(
    sha256(`${APP_SALT}:mfa-recovery:${getMachineMaterial()}`),
    "hex",
  );
}

function encryptMfaSecret(secret) {
  const clean = String(secret);
  if (!HW_E2E && safeStorage?.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(clean).toString("base64");
    return `safe:${encrypted}`;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getMfaEncryptionKey(),
    iv,
  );
  const ciphertext = Buffer.concat([
    cipher.update(clean, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

function decryptMfaSecret(envelope) {
  const raw = String(envelope || "");
  if (raw.startsWith("safe:")) {
    if (!safeStorage?.isEncryptionAvailable()) {
      throw new Error("safe_storage_unavailable");
    }
    return safeStorage.decryptString(Buffer.from(raw.slice(5), "base64"));
  }
  const [version, ivPart, tagPart, ciphertextPart] = raw.split(".");
  if (version !== "v1" || !ivPart || !tagPart || !ciphertextPart) {
    throw new Error("invalid_mfa_secret");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getMfaEncryptionKey(),
    Buffer.from(ivPart, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function getMfaPolicyMode() {
  const row = openDatabase()
    .prepare("SELECT mode FROM auth_security_policy WHERE id = 1")
    .get();
  return MFA_POLICY_MODES.has(row?.mode) ? row.mode : "optional";
}

function getMfaPolicy() {
  return { mode: getEffectiveMfaPolicyMode() };
}

// MFA is a paid add-on. This check lives in the main process so changing the
// renderer/UI cannot enable it without a signed license feature entitlement.
function isFeatureLicensed(featureKey) {
  if (HW_E2E) return true;
  return licenseAllowsFeature(getLicenseStatus(), featureKey);
}

function isAccountingModuleEnabled(featureKey, legacyDefault) {
  const settings = readJsonKey(`${STORE_PREFIX}settings`, {});
  return licensedModuleEnabled(getLicenseStatus(), featureKey, settings?.features?.[featureKey], legacyDefault);
}

function isMfaFeatureLicensed() {
  return isFeatureLicensed("twoFactorAuth");
}

function isBostaFeatureLicensed() {
  return isFeatureLicensed("bostaIntegration");
}

function isMobileCompanionFeatureLicensed() {
  return isFeatureLicensed("mobileCompanion");
}

function isCloudBackupFeatureLicensed() {
  return isFeatureLicensed("cloudBackup");
}

function getEffectiveMfaPolicyMode() {
  return isMfaFeatureLicensed() ? getMfaPolicyMode() : "disabled";
}

function getMfaRecord(userId) {
  return openDatabase()
    .prepare(
      "SELECT user_id, secret_encrypted, enabled, enrolled_at, updated_at, last_used_counter FROM user_mfa WHERE user_id = ?",
    )
    .get(String(userId || ""));
}

function isMfaRequiredForUser(user, mode = getEffectiveMfaPolicyMode()) {
  if (!user || mode === "disabled" || mode === "optional") return false;
  return (
    mode === "required_all" ||
    (mode === "required_owner" && user.role === "owner")
  );
}

function countRecoveryCodes(userId) {
  const row = openDatabase()
    .prepare(
      "SELECT COUNT(*) AS count FROM mfa_recovery_codes WHERE user_id = ? AND consumed_at IS NULL",
    )
    .get(String(userId || ""));
  return Number(row?.count || 0);
}

function checkMfaVerificationLock(userId) {
  const row = openDatabase()
    .prepare(
      "SELECT failed_attempts, locked_until FROM mfa_attempt_locks WHERE user_id = ?",
    )
    .get(String(userId || ""));
  if (!row) return null;
  const now = Date.now();
  if (Number(row.locked_until) > now) {
    return {
      ok: false,
      error: "rate_limited",
      remainSeconds: Math.ceil((Number(row.locked_until) - now) / 1000),
      attemptsRemaining: 0,
    };
  }
  if (Number(row.locked_until) > 0) {
    openDatabase()
      .prepare("DELETE FROM mfa_attempt_locks WHERE user_id = ?")
      .run(userId);
  }
  return null;
}

function recordFailedMfaVerification(userId) {
  const limited = checkMfaVerificationLock(userId);
  if (limited) return limited;
  const now = Date.now();
  const row = openDatabase()
    .prepare("SELECT failed_attempts FROM mfa_attempt_locks WHERE user_id = ?")
    .get(userId);
  const failedAttempts = Number(row?.failed_attempts || 0) + 1;
  const lockedUntil =
    failedAttempts >= MFA_MAX_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : 0;
  openDatabase()
    .prepare(
      `INSERT INTO mfa_attempt_locks (user_id, failed_attempts, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         failed_attempts = excluded.failed_attempts,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`,
    )
    .run(
      userId,
      lockedUntil ? 0 : failedAttempts,
      lockedUntil,
      new Date(now).toISOString(),
    );
  if (lockedUntil) {
    return {
      ok: false,
      error: "rate_limited",
      remainSeconds: Math.ceil(LOGIN_LOCKOUT_MS / 1000),
      attemptsRemaining: 0,
    };
  }
  return {
    ok: false,
    error: "invalid_code",
    attemptsRemaining: MFA_MAX_ATTEMPTS - failedAttempts,
  };
}

function clearMfaVerificationAttempts(userId) {
  openDatabase()
    .prepare("DELETE FROM mfa_attempt_locks WHERE user_id = ?")
    .run(userId);
}

function getMfaStatusForUser(user) {
  const mode = getEffectiveMfaPolicyMode();
  const record = user ? getMfaRecord(user.id) : null;
  return {
    enabled: Boolean(record?.enabled),
    required: isMfaRequiredForUser(user, mode),
    available: mode !== "disabled",
    recoveryCodesRemaining: record?.enabled ? countRecoveryCodes(user.id) : 0,
    policy: { mode },
  };
}

function getMfaIssuer() {
  const settings = readJsonKey(`${STORE_PREFIX}settings`, {});
  const candidate = String(
    settings?.companyNameAr || settings?.companyName || "PartFlow",
  )
    .replace(/:/g, "-")
    .trim()
    .slice(0, 80);
  return candidate || "PartFlow";
}

function pruneMfaChallenges(now = Date.now()) {
  for (const [challengeId, challenge] of mfaChallenges.entries()) {
    if (!challenge || challenge.expiresAt <= now)
      mfaChallenges.delete(challengeId);
  }
}

function createMfaChallenge(event, user, type, extra = {}) {
  pruneMfaChallenges();
  for (const [existingId, existing] of mfaChallenges.entries()) {
    if (existing?.senderId === event.sender.id && existing?.type === type) {
      mfaChallenges.delete(existingId);
    }
  }
  const challengeId = crypto.randomBytes(32).toString("base64url");
  const challenge = {
    id: challengeId,
    senderId: event.sender.id,
    userId: user.id,
    type,
    attempts: 0,
    expiresAt: Date.now() + MFA_CHALLENGE_TTL_MS,
    ...extra,
  };
  mfaChallenges.set(challengeId, challenge);
  return challenge;
}

function getMfaChallenge(event, challengeId, allowedTypes) {
  const cleanId = String(challengeId || "").trim();
  const challenge = mfaChallenges.get(cleanId);
  if (!challenge) return { error: "challenge_expired" };
  if (challenge.expiresAt <= Date.now()) {
    mfaChallenges.delete(cleanId);
    return { error: "challenge_expired" };
  }
  if (challenge.senderId !== event.sender.id)
    return { error: "invalid_challenge" };
  if (allowedTypes && !allowedTypes.includes(challenge.type))
    return { error: "invalid_challenge" };
  return { challenge };
}

function recordFailedMfaChallenge(challenge) {
  challenge.attempts += 1;
  if (challenge.attempts >= MFA_MAX_ATTEMPTS) {
    mfaChallenges.delete(challenge.id);
    return {
      ok: false,
      error: "rate_limited",
      remainSeconds: 60,
      attemptsRemaining: 0,
    };
  }
  return {
    ok: false,
    error: "invalid_code",
    attemptsRemaining: MFA_MAX_ATTEMPTS - challenge.attempts,
  };
}

function revokeUserChallenges(userId) {
  for (const [challengeId, challenge] of mfaChallenges.entries()) {
    if (challenge?.userId === userId) mfaChallenges.delete(challengeId);
  }
}

function revokeSenderChallenges(senderId) {
  for (const [challengeId, challenge] of mfaChallenges.entries()) {
    if (challenge?.senderId === senderId) mfaChallenges.delete(challengeId);
  }
}

function revokeUserSessions(userId) {
  for (const [senderId, sessionInfo] of rendererSessions.entries()) {
    if (sessionInfo?.userId === userId) rendererSessions.delete(senderId);
  }
}

function deleteMfaForUser(userId) {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId) return;
  const tx = openDatabase().transaction(() => {
    openDatabase()
      .prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ?")
      .run(cleanUserId);
    openDatabase()
      .prepare("DELETE FROM user_mfa WHERE user_id = ?")
      .run(cleanUserId);
    openDatabase()
      .prepare("DELETE FROM mfa_attempt_locks WHERE user_id = ?")
      .run(cleanUserId);
  });
  tx();
  revokeUserChallenges(cleanUserId);
}

function cleanupMfaForMissingUsers() {
  const validUserIds = new Set(getUsers().map((user) => user.id));
  const rows = openDatabase()
    .prepare(
      "SELECT user_id FROM user_mfa UNION SELECT user_id FROM mfa_recovery_codes UNION SELECT user_id FROM mfa_attempt_locks",
    )
    .all();
  for (const row of rows) {
    if (row?.user_id && !validUserIds.has(row.user_id))
      deleteMfaForUser(row.user_id);
  }
}

function replaceRecoveryCodes(userId) {
  const codes = generateRecoveryCodes(10);
  const now = new Date().toISOString();
  const pepper = getMfaRecoveryPepper();
  const insert = openDatabase().prepare(
    "INSERT INTO mfa_recovery_codes (user_id, code_digest, created_at, consumed_at) VALUES (?, ?, ?, NULL)",
  );
  const tx = openDatabase().transaction(() => {
    openDatabase()
      .prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ?")
      .run(userId);
    for (const code of codes)
      insert.run(userId, recoveryCodeDigest(code, pepper), now);
  });
  tx();
  return codes;
}

function storeMfaEnrollment(userId, secret, lastUsedCounter) {
  const now = new Date().toISOString();
  const codes = generateRecoveryCodes(10);
  const pepper = getMfaRecoveryPepper();
  const upsertMfa = openDatabase().prepare(
    `INSERT INTO user_mfa
      (user_id, secret_encrypted, enabled, enrolled_at, updated_at, last_used_counter)
     VALUES (?, ?, 1, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
      secret_encrypted = excluded.secret_encrypted,
      enabled = 1,
      enrolled_at = excluded.enrolled_at,
      updated_at = excluded.updated_at,
      last_used_counter = excluded.last_used_counter`,
  );
  const insertCode = openDatabase().prepare(
    "INSERT INTO mfa_recovery_codes (user_id, code_digest, created_at, consumed_at) VALUES (?, ?, ?, NULL)",
  );
  const tx = openDatabase().transaction(() => {
    upsertMfa.run(userId, encryptMfaSecret(secret), now, now, lastUsedCounter);
    openDatabase()
      .prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ?")
      .run(userId);
    for (const code of codes)
      insertCode.run(userId, recoveryCodeDigest(code, pepper), now);
  });
  tx();
  return codes;
}

function tryNormalizeRecoveryCode(code) {
  try {
    return normalizeRecoveryCode(code);
  } catch {
    return null;
  }
}

function consumeRecoveryCodeForUser(userId, code) {
  const normalized = tryNormalizeRecoveryCode(code);
  if (!normalized) return false;
  const digest = recoveryCodeDigest(normalized, getMfaRecoveryPepper());
  const result = openDatabase()
    .prepare(
      `UPDATE mfa_recovery_codes
       SET consumed_at = ?
       WHERE user_id = ? AND code_digest = ? AND consumed_at IS NULL`,
    )
    .run(new Date().toISOString(), userId, digest);
  return result.changes === 1;
}

function findAndConsumeRecoveryCode(code) {
  const normalized = tryNormalizeRecoveryCode(code);
  if (!normalized) return null;
  const digest = recoveryCodeDigest(normalized, getMfaRecoveryPepper());
  const tx = openDatabase().transaction(() => {
    const row = openDatabase()
      .prepare(
        "SELECT user_id FROM mfa_recovery_codes WHERE code_digest = ? AND consumed_at IS NULL",
      )
      .get(digest);
    if (!row?.user_id || !getUsers().some((user) => user.id === row.user_id))
      return null;
    const update = openDatabase()
      .prepare(
        "UPDATE mfa_recovery_codes SET consumed_at = ? WHERE code_digest = ? AND consumed_at IS NULL",
      )
      .run(new Date().toISOString(), digest);
    return update.changes === 1 ? row.user_id : null;
  });
  return tx();
}

function verifyMfaProofForUser(user, code) {
  const record = getMfaRecord(user?.id);
  if (!record?.enabled) return { ok: false, error: "not_enabled" };
  const limited = checkMfaVerificationLock(user.id);
  if (limited) return limited;
  const cleanCode = String(code || "")
    .replace(/\s+/g, "")
    .trim();

  if (/^\d{6}$/.test(cleanCode)) {
    try {
      const secret = decryptMfaSecret(record.secret_encrypted);
      const accepted = verifyTotp(cleanCode, secret, { window: 1 });
      if (!accepted) return recordFailedMfaVerification(user.id);
      const updated = openDatabase()
        .prepare(
          `UPDATE user_mfa
           SET last_used_counter = ?, updated_at = ?
           WHERE user_id = ?
             AND enabled = 1
             AND (last_used_counter IS NULL OR last_used_counter < ?)`,
        )
        .run(
          accepted.counter,
          new Date().toISOString(),
          user.id,
          accepted.counter,
        );
      if (updated.changes !== 1) {
        const failed = recordFailedMfaVerification(user.id);
        return failed.error === "rate_limited"
          ? failed
          : { ...failed, error: "code_reused" };
      }
      clearMfaVerificationAttempts(user.id);
      return { ok: true, method: "totp", counter: accepted.counter };
    } catch {
      return recordFailedMfaVerification(user.id);
    }
  }

  if (consumeRecoveryCodeForUser(user.id, cleanCode)) {
    clearMfaVerificationAttempts(user.id);
    return { ok: true, method: "recovery_code" };
  }
  return recordFailedMfaVerification(user.id);
}

function createEnrollmentChallenge(event, user, type) {
  const secret = generateTotpSecret();
  const challenge = createMfaChallenge(event, user, type, { secret });
  return {
    challengeId: challenge.id,
    expiresAt: new Date(challenge.expiresAt).toISOString(),
    manualKey: secret,
    otpauthUri: buildOtpAuthUri({
      secret,
      accountName: String(user.username || user.name || user.id).replace(
        /:/g,
        "-",
      ),
      issuer: getMfaIssuer(),
    }),
  };
}

function buildMfaLoginResult(event, user) {
  const mode = getEffectiveMfaPolicyMode();
  const record = getMfaRecord(user.id);
  if (
    mode !== "disabled" &&
    (record?.enabled || isMfaRequiredForUser(user, mode))
  ) {
    const limited = checkMfaVerificationLock(user.id);
    if (limited) return limited;
  }
  if (mode !== "disabled" && record?.enabled) {
    const challenge = createMfaChallenge(event, user, "login_factor");
    return {
      ok: false,
      error: "second_factor_required",
      requiresSecondFactor: true,
      challengeId: challenge.id,
      expiresAt: new Date(challenge.expiresAt).toISOString(),
      methods: ["totp", "recovery_code"],
    };
  }
  if (isMfaRequiredForUser(user, mode)) {
    return {
      ok: false,
      error: "mfa_enrollment_required",
      requiresMfaEnrollment: true,
      ...createEnrollmentChallenge(event, user, "login_enrollment"),
    };
  }
  return null;
}

function updateMfaPolicy(mode) {
  if (!isMfaFeatureLicensed())
    return { ok: false, error: "feature_not_licensed" };
  const cleanMode = String(mode || "").trim();
  if (!MFA_POLICY_MODES.has(cleanMode))
    return { ok: false, error: "invalid_policy" };
  const users = getUsers();
  const missingUsers = users.filter((user) => {
    if (cleanMode === "required_owner" && user.role !== "owner") return false;
    if (cleanMode !== "required_owner" && cleanMode !== "required_all")
      return false;
    return !getMfaRecord(user.id)?.enabled;
  });
  // Existing users must enrol before a mandatory policy is switched on. If a
  // new user is later added, login still has a safe password-verified enrolment path.
  if (missingUsers.length > 0) {
    return {
      ok: false,
      error: "users_not_enrolled",
      missingUsers: missingUsers.map((user) => ({
        id: user.id,
        name: user.name,
        username: user.username,
      })),
    };
  }
  openDatabase()
    .prepare(
      "UPDATE auth_security_policy SET mode = ?, updated_at = ? WHERE id = 1",
    )
    .run(cleanMode, new Date().toISOString());
  return { ok: true, policy: { mode: cleanMode } };
}

function getPublicKeys() {
  const configured = Array.isArray(LICENSE_PUBLIC_KEYS)
    ? LICENSE_PUBLIC_KEYS
    : [LICENSE_PUBLIC_KEY];
  return [...new Set([...configured, LEGACY_LICENSE_PUBLIC_KEY_10_5_0])].map(
    (key) => crypto.createPublicKey(key),
  );
}

function parseSignedPayload(token, prefix, schema) {
  let lastError;
  for (const publicKey of getPublicKeys()) {
    try {
      return verifySignedPayload(token, prefix, schema, publicKey);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Invalid signature");
}

function buildLicenseStatus(state, extra = {}) {
  return {
    state,
    machineCode: getMachineCode(),
    machineHash: getMachineHash(),
    ...extra,
  };
}

function evaluateLicense(serial, persistSeen) {
  return evaluateLicenseCore(serial, {
    publicKey: getPublicKeys(),
    schema: licenseSchema,
    isMachineHashAccepted,
    storageGet,
    storageSet,
    buildStatus: buildLicenseStatus,
    persistSeen,
  });
}

let _trialRuntime = null;
function getTrialRuntime() {
  if (!_trialRuntime) {
    _trialRuntime = createTrialRuntime({
      getUserDataDir: () => app.getPath("userData"),
      getMachineCode,
      getMachineHash,
      getStableCoreHash: () => stableCoreHash(getFingerprintParts(), APP_SALT),
      isMachineHashAccepted,
      isVirtualMachine: () => {
        try {
          const macs = collectMacAddresses(os.networkInterfaces());
          return macs.length > 0 && !pickPrimaryMac(macs);
        } catch {
          return false;
        }
      },
      getMainWindow: () => mainWindow,
      closeActiveDatabase: () => closeDatabase(),
      appVersion: app.getVersion(),
    });
  }
  return _trialRuntime;
}

function getLicenseStatus() {
  if (HW_E2E)
    return buildLicenseStatus("active", {
      mode: "licensed",
      license: {
        subscriptionType: "lifetime",
        subscriptionStartDate: new Date().toISOString(),
        subscriptionExpiresAt: null,
        features: ["*"],
      },
    });
  const paid = evaluateLicense(storageGet(LICENSE_TOKEN_KEY), true);
  if (paid.state === "active") {
    return { ...paid, mode: "licensed" };
  }
  const trialEval = getTrialRuntime().evaluateCurrentTrial(true);
  if (trialEval.active) {
    return buildLicenseStatus("active", {
      mode: "trial",
      license: trialEval.syntheticLicense,
      trial: getTrialRuntime().toPublicTrialStatus(trialEval),
    });
  }
  return paid;
}

function getStoredBranchesForLicense() {
  const stored = readJsonKey(BRANCHES_STORAGE_KEY, []);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  return [
    {
      id: "branch_main",
      code: "MAIN",
      name: "الفرع الرئيسي",
      isMain: true,
      active: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  ];
}

function getBranchActivations() {
  const stored = readJsonKey(BRANCH_ACTIVATIONS_KEY, []);
  if (!Array.isArray(stored)) return [];
  return stored.filter((item) => item && typeof item.activationId === "string");
}

// Existing branches from installations made before paid branch licensing are
// grandfathered once. The value lives outside renderer storage and backups, so
// importing or editing app data cannot manufacture extra paid slots.
function getLegacyBranchSlots() {
  const raw = storageGet(BRANCH_LEGACY_SLOTS_KEY);
  const stored = Number(raw);
  if (raw !== null && Number.isSafeInteger(stored) && stored >= 0)
    return stored;
  const legacySlots = Math.max(0, getStoredBranchesForLicense().length - 1);
  storageSet(BRANCH_LEGACY_SLOTS_KEY, String(legacySlots));
  return legacySlots;
}

function getBranchLicenseStatusInternal() {
  const branches = getStoredBranchesForLicense();
  const legacySlots = getLegacyBranchSlots();
  const activations = getBranchActivations();
  const activatedSlots = activations.length;
  const branchLimit = 1 + legacySlots + activatedSlots;
  const unusedActivations = activations.filter(
    (item) => !item.consumedAt,
  ).length;
  return {
    machineCode: getMachineCode(),
    branchCount: branches.length,
    branchLimit,
    availableSlots: Math.max(
      0,
      Math.min(unusedActivations, branchLimit - branches.length),
    ),
    activatedSlots,
    legacySlots,
  };
}

function activateBranchSlot(serial) {
  if (getLicenseStatus().state !== "active") {
    return {
      ok: false,
      error: "license_inactive",
      status: getBranchLicenseStatusInternal(),
    };
  }

  let activation;
  try {
    activation = parseSignedPayload(serial, "APBRN.", branchActivationSchema);
  } catch {
    return {
      ok: false,
      error: "invalid_code",
      status: getBranchLicenseStatusInternal(),
    };
  }

  if (!isMachineHashAccepted(activation.machineHash)) {
    return {
      ok: false,
      error: "machine_mismatch",
      status: getBranchLicenseStatusInternal(),
    };
  }

  const activations = getBranchActivations();
  if (
    activations.some((item) => item.activationId === activation.activationId)
  ) {
    return {
      ok: false,
      error: "code_already_used",
      status: getBranchLicenseStatusInternal(),
    };
  }

  const currentStatus = getBranchLicenseStatusInternal();
  if (currentStatus.availableSlots > 0) {
    return {
      ok: false,
      error: "slot_already_available",
      status: currentStatus,
    };
  }

  activations.push({
    activationId: activation.activationId,
    issuedAt: activation.issuedAt,
    activatedAt: new Date().toISOString(),
  });
  writeJsonKey(BRANCH_ACTIVATIONS_KEY, activations);
  return { ok: true, status: getBranchLicenseStatusInternal() };
}

function nextBranchCode(branches) {
  const used = new Set(
    branches.map((branch) => String(branch?.code || "").toUpperCase()),
  );
  let number = 2;
  while (used.has(`BR-${String(number).padStart(2, "0")}`)) number += 1;
  return `BR-${String(number).padStart(2, "0")}`;
}

function createLicensedBranch(input) {
  if (getLicenseStatus().state !== "active") {
    return {
      ok: false,
      error: "license_inactive",
      status: getBranchLicenseStatusInternal(),
    };
  }

  const parsed = branchCreateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "invalid_branch",
      status: getBranchLicenseStatusInternal(),
    };
  }

  return openDatabase().transaction(() => {
    const status = getBranchLicenseStatusInternal();
    if (status.availableSlots < 1) {
      return { ok: false, error: "activation_required", status };
    }

    const branches = getStoredBranchesForLicense();
    const activations = getBranchActivations();
    const activationIndex = activations.findIndex((item) => !item.consumedAt);
    if (activationIndex < 0) {
      return {
        ok: false,
        error: "activation_required",
        status: getBranchLicenseStatusInternal(),
      };
    }
    const now = new Date().toISOString();
    const branch = {
      id: `branch_${crypto.randomUUID()}`,
      code: nextBranchCode(branches),
      name: parsed.data.name,
      isMain: false,
      active: true,
      createdAt: now,
      ...(parsed.data.address ? { address: parsed.data.address } : {}),
      ...(parsed.data.phone ? { phone: parsed.data.phone } : {}),
    };
    writeJsonKey(BRANCHES_STORAGE_KEY, [...branches, branch]);
    activations[activationIndex] = {
      ...activations[activationIndex],
      consumedAt: now,
      branchId: branch.id,
    };
    writeJsonKey(BRANCH_ACTIVATIONS_KEY, activations);
    return { ok: true, branch, status: getBranchLicenseStatusInternal() };
  })();
}

function validateBranchStorageValue(value) {
  const branches = JSON.parse(String(value));
  if (!Array.isArray(branches) || branches.length < 1)
    throw new Error("invalid_branches_payload");
  if (branches.length > getBranchLicenseStatusInternal().branchLimit) {
    throw new Error("branch_activation_required");
  }
  const storedIds = new Set(
    getStoredBranchesForLicense().map((branch) => branch?.id),
  );
  if (
    branches.some(
      (branch) =>
        !branch || typeof branch.id !== "string" || !storedIds.has(branch.id),
    )
  ) {
    throw new Error("branch_creation_must_use_license_api");
  }
  return JSON.stringify(branches);
}

// ── Heartbeat API Configuration ──────────────────────────────
// Polls the license portal (autoparts-license-portal, a separate repo) for
// whether this machine's license has been remotely blocked/unblocked by the
// vendor. Endpoint shape intentionally matches the Firebase Realtime
// Database REST convention (GET .../{key}.json → {status: "..."} or 404)
// this code originally targeted, even though it isn't Firebase — see that
// repo's src/routes/public.js. Fails silently and open: any network error,
// or no URL configured at all (see license-heartbeat-url.cjs), leaves the
// existing offline signature-only validation completely unaffected — a shop
// with no internet keeps working exactly as before this existed.
const HEARTBEAT_BASE_URL = LICENSE_HEARTBEAT_URL?.replace(/\/$/, "") || null;
let REFERRAL_PORTAL_ORIGIN = null;
if (HEARTBEAT_BASE_URL) {
  try {
    REFERRAL_PORTAL_ORIGIN = new URL(HEARTBEAT_BASE_URL).origin;
  } catch {
    REFERRAL_PORTAL_ORIGIN = null;
  }
}

async function checkLicenseOnline() {
  if (HW_E2E || !HEARTBEAT_BASE_URL) return;
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token) return;

  try {
    const license = parseSignedPayload(token, "APLIC.", licenseSchema);
    // Key the lookup by the hash the license was ISSUED against, not the one
    // recomputed here. The portal filed the record under the issued hash, so
    // recomputing meant that any accepted fingerprint variant (a Docker
    // adapter coming or going — see getAcceptedMachineHashes) quietly pointed
    // the heartbeat at a URL that does not exist, and remote block/unblock
    // stopped reaching the machine with nothing logged.
    const url = `${HEARTBEAT_BASE_URL}/${license.machineHash}.json`;
    const response = await fetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });
    const data = response.ok ? await response.json() : null;

    if (data && data.status === "blocked") {
      storageSet(LICENSE_SERVER_STATUS_KEY, "blocked");

      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) {
          win.webContents.send("license:revoked");
        }
      });
    } else if (data && data.status === "active") {
      const wasBlocked = storageGet(LICENSE_SERVER_STATUS_KEY) === "blocked";
      if (wasBlocked) {
        storageRemove(LICENSE_SERVER_STATUS_KEY);
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) {
            win.webContents.send("license:restored");
          }
        });
      }
    }
  } catch (err) {
    // Silent fail if offline or error
  }
}

// ── Auto-update engine ────────────────────────────────────────────────────
// Follows the same trust model as checkLicenseOnline: the portal's answer is
// advisory until electron-updater verifies the downloaded artifact's SHA-512
// and publisher certificate. Network errors never break the offline app.

function getInstallationId() {
  let id = storageGet(UPDATE_INSTALLATION_ID_KEY);
  if (id && /^[A-Za-z0-9-]{8,128}$/.test(id)) return id;
  id = crypto.randomUUID();
  storageSet(UPDATE_INSTALLATION_ID_KEY, id);
  return id;
}

function getUpdatePreferences() {
  return normalizeUpdatePreferences(readJsonKey(UPDATE_PREFERENCES_KEY, null));
}

function setUpdatePreferencesStore(prefs) {
  const merged = normalizeUpdatePreferences({
    ...getUpdatePreferences(),
    ...(prefs && typeof prefs === "object" ? prefs : {}),
  });
  writeJsonKey(UPDATE_PREFERENCES_KEY, merged);
  // Apply immediately — the "تثبيت عند الإغلاق" toggle would otherwise only
  // take effect on the next download, and never at all if none is pending.
  try {
    require("electron-updater").autoUpdater.autoInstallOnAppQuit = merged.autoInstallOnQuit;
  } catch {
    // electron-updater unavailable (dev/unpackaged) — preference still saved.
  }
  return merged;
}

function getSkippedReleases() {
  const arr = readJsonKey(UPDATE_SKIPPED_RELEASES_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

function addSkippedRelease(releaseId) {
  const list = getSkippedReleases();
  if (!list.includes(releaseId)) {
    list.push(releaseId);
    // Keep a bounded window — nobody needs more than the last 50 skipped.
    writeJsonKey(UPDATE_SKIPPED_RELEASES_KEY, list.slice(-50));
  }
}

function broadcastUpdateState(extra) {
  const payload = {
    phase: _updateState.phase,
    release: _updateState.release,
    downloadPercent: _updateState.downloadPercent,
    error: _updateState.error,
    lastCheckAt: _updateState.lastCheckAt,
    ...extra,
  };
  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed()) {
      win.webContents.send("updates:state-changed", payload);
    }
  });
}

async function reportUpdateEvent(eventType, extraFields) {
  if (HW_E2E || !REFERRAL_PORTAL_ORIGIN) return;
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    await fetch(`${REFERRAL_PORTAL_ORIGIN}/api/public/updates/event`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        installationId: getInstallationId(),
        clientEventId: crypto.randomUUID(),
        eventType,
        appVersion: app.getVersion(),
        occurredAt: new Date().toISOString(),
        ...extraFields,
      }),
      signal: controller.signal,
    });
  } catch {
    // Best-effort — portal will see next check-in regardless.
  } finally {
    clearTimeout(timeout);
  }
}

async function checkForUpdateOnline(reason) {
  if (HW_E2E || !REFERRAL_PORTAL_ORIGIN) return { updateAvailable: false };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token) return { updateAvailable: false };

  const prefs = getUpdatePreferences();
  if (!prefs.autoCheck && reason !== "manual") return { updateAvailable: false };

  if (_updateState.phase === "checking") return { updateAvailable: false };
  _updateState.phase = "checking";
  _updateState.error = null;
  broadcastUpdateState();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(
      `${REFERRAL_PORTAL_ORIGIN}/api/public/updates/check`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          installationId: getInstallationId(),
          currentVersion: app.getVersion(),
          machineHash: getMachineHash(),
          platform: process.platform,
          arch: process.arch,
          autoCheck: prefs.autoCheck,
          autoDownload: prefs.autoDownload,
          reason: reason || "scheduled",
        }),
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      _updateState.phase = "idle";
      _updateState.lastCheckAt = new Date().toISOString();
      broadcastUpdateState();
      void reportUpdateEvent("check_error", {
        errorCode: `HTTP_${response.status}`,
        errorMessage: response.statusText,
      });
      return { updateAvailable: false };
    }
    const data = await response.json();
    _updateState.lastCheckAt = new Date().toISOString();
    writeJsonKey(UPDATE_LAST_CHECK_KEY, _updateState.lastCheckAt);

    if (!data.updateAvailable) {
      _updateState.phase = "idle";
      _updateState.release = null;
      _updateState.feed = null;
      broadcastUpdateState();
      return { updateAvailable: false };
    }

    const release = normalizeUpdateRelease(data.release);
    if (!release) {
      _updateState.phase = "idle";
      broadcastUpdateState();
      return { updateAvailable: false };
    }

    // Skip releases the user explicitly dismissed (only normal severity).
    const skipped = getSkippedReleases();
    if (canSkipUpdate(release) && skipped.includes(release.id)) {
      _updateState.phase = "idle";
      broadcastUpdateState();
      return { updateAvailable: false, skipped: true };
    }

    _updateState.phase = "available";
    _updateState.release = release;
    _updateState.feed = data.feed || null;
    _updateState.downloadPercent = 0;
    broadcastUpdateState();

    // Report discovery
    void reportUpdateEvent("update_available", {
      targetVersion: release.version,
      fromVersion: app.getVersion(),
    });

    // Notify renderer(s)
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send("updates:available", {
          release,
          canSkip: canSkipUpdate(release),
          persistent: shouldShowPersistentUpdate(release),
        });
      }
    });

    // Auto-download if policy allows
    if (shouldAutoDownloadUpdate(release, prefs)) {
      void downloadUpdate();
    }

    return { updateAvailable: true, release };
  } catch (err) {
    _updateState.phase = _updateState.release ? "available" : "idle";
    _updateState.error = err?.message || "فشل الاتصال بالخادم";
    broadcastUpdateState();
    void reportUpdateEvent("check_error", {
      errorCode: "NETWORK",
      errorMessage: String(err?.message || "").slice(0, 200),
    });
    return { updateAvailable: false, error: _updateState.error };
  } finally {
    clearTimeout(timeout);
  }
}

async function downloadUpdate() {
  if (!_updateState.release || !_updateState.feed) return false;
  if (_updateState.phase === "downloading" || _updateState.phase === "downloaded") return false;

  _updateState.phase = "downloading";
  _updateState.downloadPercent = 0;
  _updateState.error = null;
  broadcastUpdateState();
  void reportUpdateEvent("download_started", { targetVersion: _updateState.release.version, fromVersion: app.getVersion() });

  try {
    // electron-updater's autoUpdater with a generic (custom) feed URL.
    const { autoUpdater, CancellationToken } = require("electron-updater");
    autoUpdater.autoDownload = false;
    // Honour the user's "install on quit" preference instead of hardcoding it.
    autoUpdater.autoInstallOnAppQuit = getUpdatePreferences().autoInstallOnQuit;
    autoUpdater.allowPrerelease = false;
    autoUpdater.forceDevUpdateConfig = !app.isPackaged;
    // Differential (delta) downloads need a `blockMapSize` field per file in
    // the portal's latest.yml (AppImage/Mac) or a separate <file>.blockmap
    // upload alongside the installer (NSIS web installer) — the portal
    // serves neither today, so electron-updater's own blockmap parser
    // computes a NaN offset and throws mid-download. It already falls back
    // to a full download on that failure, but disabling it up front avoids
    // the failed attempt (and its console/log noise) entirely rather than
    // relying on a caught exception every single update.
    autoUpdater.disableDifferentialDownload = true;

    const feedUrl = _updateState.feed.latestYmlUrl;
    // The feed URL from the portal is relative — resolve against the portal origin.
    const resolvedUrl = feedUrl.startsWith("http")
      ? feedUrl
      : new URL(feedUrl, REFERRAL_PORTAL_ORIGIN).toString();

    // Generic provider: electron-updater fetches latest.yml from this URL.
    autoUpdater.setFeedURL({
      provider: "generic",
      url: resolvedUrl.replace(/\/latest\.yml$/, ""),
    });

    // Wire up progress & completion events
    autoUpdater.removeAllListeners("download-progress");
    autoUpdater.removeAllListeners("update-downloaded");
    autoUpdater.removeAllListeners("error");

    autoUpdater.on("download-progress", (info) => {
      _updateState.downloadPercent = Math.round(info.percent || 0);
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) {
          win.webContents.send("updates:download-progress", {
            percent: _updateState.downloadPercent,
            bytesPerSecond: info.bytesPerSecond || 0,
            transferred: info.transferred || 0,
            total: info.total || 0,
          });
        }
      });
    });

    autoUpdater.on("update-downloaded", () => {
      _updateState.phase = "downloaded";
      _updateState.downloadPercent = 100;
      broadcastUpdateState();
      void reportUpdateEvent("downloaded", { targetVersion: _updateState.release?.version, fromVersion: app.getVersion() });

      // Notify renderer
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed()) {
          win.webContents.send("updates:downloaded", {
            release: _updateState.release,
            blocked: shouldBlockForUpdate(_updateState.release, "downloaded"),
          });
        }
      });

      // If severity is critical/emergency, block the UI
      if (shouldBlockForUpdate(_updateState.release, "downloaded")) {
        BrowserWindow.getAllWindows().forEach((win) => {
          if (!win.isDestroyed()) {
            win.webContents.send("updates:blocked", { release: _updateState.release });
          }
        });
      }
    });

    autoUpdater.on("error", (err) => {
      _updateState.phase = "error";
      _updateState.error = err?.message || "فشل تحميل التحديث";
      broadcastUpdateState();
      void reportUpdateEvent("failed", {
        targetVersion: _updateState.release?.version,
        fromVersion: app.getVersion(),
        errorCode: "DOWNLOAD",
        errorMessage: String(err?.message || "").slice(0, 500),
      });
    });

    // electron-updater refuses to download until a check has populated its
    // internal updateInfo — calling downloadUpdate() on its own rejects with
    // "Please check update first". autoDownload is false, so this check only
    // resolves the feed; the download below stays under our control.
    await autoUpdater.checkForUpdates();

    // Keep the token so cancelDownload() can actually abort the transfer —
    // autoUpdater has no public cancellationToken of its own.
    const cancellationToken = new CancellationToken();
    _updateCancellationToken = cancellationToken;
    try {
      await autoUpdater.downloadUpdate(cancellationToken);
    } finally {
      _updateCancellationToken = null;
    }
    return true;
  } catch (err) {
    // A user-initiated cancel surfaces here as a rejection; it already
    // reset the phase in cancelDownload(), so don't report it as a failure.
    if (err?.message === "cancelled" || _updateState.phase === "available") {
      return false;
    }
    _updateState.phase = "error";
    _updateState.error = err?.message || "فشل تحميل التحديث";
    broadcastUpdateState();
    void reportUpdateEvent("failed", {
      targetVersion: _updateState.release?.version,
      fromVersion: app.getVersion(),
      errorCode: "DOWNLOAD_EXCEPTION",
      errorMessage: String(err?.message || "").slice(0, 500),
    });
    return false;
  }
}

function installUpdate() {
  if (_updateState.phase !== "downloaded") return false;
  _updateState.phase = "installing";
  broadcastUpdateState();
  void reportUpdateEvent("install_started", { targetVersion: _updateState.release?.version, fromVersion: app.getVersion() });
  try {
    const { autoUpdater } = require("electron-updater");
    autoUpdater.quitAndInstall(false, true);
    return true;
  } catch (err) {
    _updateState.phase = "error";
    _updateState.error = err?.message || "فشل تثبيت التحديث";
    broadcastUpdateState();
    return false;
  }
}

function cancelDownload() {
  // The token created in downloadUpdate() is the only handle that can abort
  // an in-flight transfer — `autoUpdater.cancellationToken` does not exist
  // (it belongs to DownloadUpdateOptions), so reaching for it silently no-ops
  // and leaves the download running behind a UI that claims it stopped.
  try {
    _updateCancellationToken?.cancel();
  } catch {
    // Ignore cancellation error
  }
  _updateCancellationToken = null;
  _updateState.phase = "available";
  _updateState.downloadPercent = 0;
  _updateState.error = null;
  broadcastUpdateState();
  void reportUpdateEvent("deferred", { targetVersion: _updateState.release?.version });
  return true;
}

function getUpdateStatusForRenderer() {
  return {
    phase: _updateState.phase,
    release: _updateState.release,
    downloadPercent: _updateState.downloadPercent,
    error: _updateState.error,
    lastCheckAt: _updateState.lastCheckAt || readJsonKey(UPDATE_LAST_CHECK_KEY, null),
    preferences: getUpdatePreferences(),
    currentVersion: app.getVersion(),
    canSkip: _updateState.release ? canSkipUpdate(_updateState.release) : false,
    blocked: _updateState.release ? shouldBlockForUpdate(_updateState.release, _updateState.phase) : false,
    persistent: _updateState.release ? shouldShowPersistentUpdate(_updateState.release) : false,
  };
}

/**
 * Stock work queued by a phone in the warehouse.
 *
 * The desktop is the source of truth for stock, so a phone never writes a
 * quantity — it queues an intent on the portal and this pulls the queue down.
 * Applying it happens in the renderer, which owns the store and is the only
 * place that writes a stock movement, an audit entry and a branch balance
 * together. Splitting that would produce a quantity the ledger cannot explain.
 *
 * Returns `{ ok: false, error }` for every failure rather than throwing: a
 * warehouse with no signal is the normal case, not an exception.
 */
async function fetchMobileStockOps() {
  // A test harness must not reach the portal at all — see the note on
  // syncCommerceOnline and tests/unit/electron/e2e-network-isolation.
  if (HW_E2E) return { ok: false, error: "not_configured" };
  const status = getLicenseStatus();
  if (status.state !== "active") return { ok: false, error: "license_inactive" };
  if (!REFERRAL_PORTAL_ORIGIN) return { ok: false, error: "online_service_unavailable" };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token) return { ok: false, error: "license_inactive" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `${REFERRAL_PORTAL_ORIGIN}/api/v1/me/commerce/stock-ops?status=pending&limit=100`,
      {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        signal: controller.signal,
      },
    );
    if (response.status === 401) return { ok: false, error: "license_inactive" };
    if (!response.ok) return { ok: false, error: "online_service_unavailable" };
    const data = await response.json();
    const ops = Array.isArray(data?.ops) ? data.ops : [];
    // Re-validated here rather than trusted: this list drives stock changes,
    // and "it came from our own server" is not a reason to skip checking it.
    const clean = [];
    for (const op of ops.slice(0, 100)) {
      const clientOpId = String(op?.clientOpId || "").trim().slice(0, 80);
      const productId = String(op?.productId || "").trim().slice(0, 100);
      const quantityMilli = Number(op?.quantityMilli);
      if (!clientOpId || !productId) continue;
      if (!["add", "remove", "count"].includes(op?.kind)) continue;
      if (!Number.isSafeInteger(quantityMilli) || quantityMilli < 0 || quantityMilli > 100_000_000) continue;
      clean.push({
        clientOpId,
        kind: op.kind,
        productId,
        productName: String(op?.productName || "").slice(0, 240),
        scannedCode: String(op?.scannedCode || "").slice(0, 120),
        quantityMilli,
        note: String(op?.note || "").slice(0, 500),
        deviceLabel: String(op?.deviceLabel || "").slice(0, 120),
        actorName: String(op?.actorName || "").slice(0, 120),
        createdAt: String(op?.createdAt || ""),
      });
    }
    return { ok: true, ops: clean };
  } catch {
    return { ok: false, error: "online_service_unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

/** Tells the portal what actually happened, so the phone can show it. */
async function resolveMobileStockOps(results) {
  if (HW_E2E) return { ok: false, error: "not_configured" };
  if (!Array.isArray(results) || results.length === 0) return { ok: true, applied: 0, rejected: 0 };
  const status = getLicenseStatus();
  if (status.state !== "active") return { ok: false, error: "license_inactive" };
  if (!REFERRAL_PORTAL_ORIGIN) return { ok: false, error: "online_service_unavailable" };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token) return { ok: false, error: "license_inactive" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${REFERRAL_PORTAL_ORIGIN}/api/v1/me/commerce/stock-ops/resolve`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ results: results.slice(0, 500) }),
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, error: "online_service_unavailable" };
    const data = await response.json();
    return { ok: true, applied: Number(data?.applied) || 0, rejected: Number(data?.rejected) || 0 };
  } catch {
    return { ok: false, error: "online_service_unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

async function getReferralInfoOnline() {
  // A test harness must not reach the portal at all — see the note on
  // syncCommerceOnline and tests/unit/electron/e2e-network-isolation.
  if (HW_E2E) return { ok: false, error: "not_configured" };
  const status = getLicenseStatus();
  if (status.state !== "active") return { ok: false, error: "license_inactive" };
  if (!REFERRAL_PORTAL_ORIGIN) return { ok: false, error: "online_service_unavailable" };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token) return { ok: false, error: "license_inactive" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `${REFERRAL_PORTAL_ORIGIN}/api/public/referral-account`,
      {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        signal: controller.signal,
      },
    );
    if (response.status === 401 || response.status === 404) {
      return { ok: false, error: "referral_not_available" };
    }
    if (!response.ok) return { ok: false, error: "online_service_unavailable" };
    const data = await response.json();
    const code = String(data?.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{3,23}$/.test(code)) {
      return { ok: false, error: "invalid_server_response" };
    }
    const nonNegativeMinor = (value) => {
      const amount = Number(value);
      return Number.isSafeInteger(amount) && amount >= 0 ? amount : 0;
    };
    const allowedStatuses = new Set(["invited", "pending", "approved", "paid", "cancelled"]);
    const currency = /^[A-Z]{3}$/.test(String(data?.currency || "")) ? data.currency : "EGP";
    const history = Array.isArray(data?.history)
      ? data.history.slice(0, 100).map((entry) => ({
          id: Number(entry?.id) || 0,
          referredShopName: String(entry?.referred_shop_name || "عميل مدعو").slice(0, 160),
          status: allowedStatuses.has(entry?.status) ? entry.status : "invited",
          commissionAmountMinor: nonNegativeMinor(entry?.commission_amount_minor),
          currency: /^[A-Z]{3}$/.test(String(entry?.currency || "")) ? entry.currency : currency,
          createdAt: entry?.created_at || null,
          convertedAt: entry?.converted_at || null,
          approvedAt: entry?.approved_at || null,
          paidAt: entry?.paid_at || null,
          paymentReference: entry?.payment_reference ? String(entry.payment_reference).slice(0, 160) : null,
        }))
      : [];
    return {
      ok: true,
      code,
      url: new URL(`/r/${encodeURIComponent(code)}`, REFERRAL_PORTAL_ORIGIN).toString(),
      currency,
      summary: {
        totalReferrals: Math.max(0, Number(data?.summary?.totalReferrals) || 0),
        pendingMinor: nonNegativeMinor(data?.summary?.pendingMinor),
        approvedMinor: nonNegativeMinor(data?.summary?.approvedMinor),
        paidMinor: nonNegativeMinor(data?.summary?.paidMinor),
        totalCommissionMinor: nonNegativeMinor(data?.summary?.totalCommissionMinor),
      },
      history,
    };
  } catch {
    return { ok: false, error: "online_service_unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

function canManageMobileCompanion(user) {
  return Boolean(
    user &&
      (user.role === "owner" || user.permissions?.pos?.supervisorOverride),
  );
}

/// Is the portal answering right now?
///
/// Only ever used to decide whether it is worth spending the user's current
/// 2FA code, so it must not report "down" for anything short of a real outage.
/// Deliberately generous: three attempts, and a failure is only believed after
/// all of them.
async function portalIsReachable({
  attempts = 3,
  timeoutMs = 4000,
  gapMs = 400,
} = {}) {
  // Reported unreachable under test, which is what keeps every caller that
  // gates on this from opening a connection to the live portal.
  if (HW_E2E) return false;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${REFERRAL_PORTAL_ORIGIN}/healthz`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (response.ok) return true;
      // A 5xx is the portal telling us it is unwell — worth another try. Any
      // other status means it answered, which is all this check needs to know.
      if (response.status < 500) return true;
    } catch {
      // Timed out or the connection failed; fall through to the next attempt.
    } finally {
      clearTimeout(timer);
    }
    if (attempt < attempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, gapMs));
    }
  }
  return false;
}

async function createMobilePairingOnline(event, payload) {
  // Writes a real row into a real customer's account.
  if (HW_E2E) return { ok: false, error: "online_service_unavailable" };
  const user = getSessionUser(event);
  if (!canManageMobileCompanion(user)) {
    return { ok: false, error: "not_authorized" };
  }
  if (!isMobileCompanionFeatureLicensed()) {
    return { ok: false, error: "mobile_feature_not_licensed" };
  }
  if (!isMfaFeatureLicensed()) {
    return { ok: false, error: "two_factor_not_licensed" };
  }
  if (getLicenseStatus().state !== "active") {
    return { ok: false, error: "license_inactive" };
  }
  if (!REFERRAL_PORTAL_ORIGIN) {
    return { ok: false, error: "online_service_unavailable" };
  }
  if (app.isPackaged && new URL(REFERRAL_PORTAL_ORIGIN).protocol !== "https:") {
    return { ok: false, error: "secure_connection_required" };
  }
  // Check the portal before consuming a time-based MFA code. A transient
  // outage should never force the user to wait for the next Authenticator
  // window just because the network was unavailable.
  //
  // Retried, because a single attempt made this check the very thing it was
  // meant to prevent. Measured against the live portal from a healthy machine:
  // the request normally completes in 56-283ms, but roughly one attempt in
  // eight stalls past three seconds — enough that a one-shot 3.5s check failed
  // outright, told the owner to "check the service address", and sent them
  // chasing a portal that was answering fine. Three tries with a wider window
  // keep the original intent (do not burn a 2FA code when the portal is really
  // down) without turning a network blip into a support call. The worst case is
  // a slow button, which the dialog already shows a spinner for.
  if (!(await portalIsReachable())) {
    return { ok: false, error: "portal_unreachable" };
  }
  const record = getMfaRecord(user.id);
  if (!record?.enabled) return { ok: false, error: "mfa_not_enabled" };
  const password = String(payload?.password || "");
  if (!(await verifyPassword(user.passwordHash, password))) {
    return { ok: false, error: "invalid_password" };
  }
  const code = String(payload?.verificationCode || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return { ok: false, error: "invalid_code" };
  const proof = verifyMfaProofForUser(user, code);
  if (!proof.ok) return proof;

  let totpSecret;
  try {
    totpSecret = decryptMfaSecret(record.secret_encrypted);
  } catch {
    return { ok: false, error: "mfa_secret_unavailable" };
  }
  const salt = crypto.randomBytes(16);
  const passwordVerifier = crypto
    .scryptSync(password.normalize("NFKC"), salt, 32, {
      N: 16384,
      r: 8,
      p: 1,
    })
    .toString("hex");
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token?.startsWith("APLIC.")) {
    return { ok: false, error: "license_inactive" };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(
      `${REFERRAL_PORTAL_ORIGIN}/api/v1/mobile/pairing-code`,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          localUserId: user.id,
          username: user.username,
          displayName: user.name || user.username,
          role: user.role === "owner" ? "owner" : "supervisor",
          passwordSalt: salt.toString("hex"),
          passwordVerifier,
          totpSecret,
          totpLastCounter: proof.counter,
          label: String(payload?.label || "تطبيق الهاتف").trim().slice(0, 80),
        }),
        signal: controller.signal,
      },
    );
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok) {
      return {
        ok: false,
        error: String(data?.error?.code || data?.error || "online_service_unavailable"),
      };
    }
    const activationCode = String(data.activationCode || "").trim();
    if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(activationCode)) {
      return { ok: false, error: "invalid_server_response" };
    }
    return {
      ok: true,
      activationCode,
      expiresAt: data.expiresAt,
      user: { name: user.name, username: user.username, role: user.role },
    };
  } catch {
    return { ok: false, error: "online_service_unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

// --- Full encrypted cloud archive ------------------------------------------
// The commerce snapshot above is a curated, queryable subset for the phone app.
// This is the other half: every renderer storage key, encrypted here with the
// owner's passphrase and stored in the portal as an opaque blob. It is what
// makes the shop's data "local AND cloud" rather than local-only, and it is
// restorable onto a brand-new machine with nothing but the passphrase.
const CLOUD_ARCHIVE_PASSPHRASE_KEY = "__cloud_archive_passphrase";
const CLOUD_ARCHIVE_AT_KEY = "__cloud_archive_at";
const CLOUD_ARCHIVE_HASH_KEY = "__cloud_archive_hash";
const CLOUD_ARCHIVE_ERROR_KEY = "__cloud_archive_error";
// Matches MAX_ENVELOPE_BYTES in the portal's cloudState.js — and like the
// portal, it is measured against the ENVELOPE, not the plaintext that goes
// into it. See uploadCloudArchive for why that distinction stopped being
// cosmetic once the envelope started being compressed.
const CLOUD_ARCHIVE_MAX_BYTES = 48 * 1024 * 1024;

/** Every renderer-owned key, i.e. the whole shop minus internal/protected ones. */
function buildCloudArchivePayload() {
  const rows = openDatabase()
    .prepare("SELECT key, value, updated_at FROM kv_store ORDER BY key")
    .all()
    .filter((row) => isRendererStorageKey(row.key));
  const state = {};
  for (const row of rows) state[row.key] = row.value;
  const plaintext = JSON.stringify({
    archiveVersion: 1,
    capturedAt: new Date().toISOString(),
    appVersion: app.getVersion(),
    state,
  });
  return {
    plaintext,
    keyCount: rows.length,
    sourceHash: crypto.createHash("sha256").update(plaintext).digest("hex"),
  };
}

function getCloudArchivePassphrase() {
  const stored = storageGet(CLOUD_ARCHIVE_PASSPHRASE_KEY);
  if (!stored) return null;
  try {
    return decryptMfaSecret(stored);
  } catch {
    return null;
  }
}

let cloudArchiveInFlight = false;
let cloudArchiveRestoreInFlight = false;

async function syncCloudArchive({ force = false } = {}) {
  if (cloudArchiveRestoreInFlight) return { ok: false, error: "restore_in_progress" };
  // Same rule as syncCommerceOnline: a test harness must never publish the
  // shop it is driving. This one carries the WHOLE encrypted state, so a
  // fixture uploaded here would overwrite the customer's real off-site backup
  // — the one thing they would reach for after losing data.
  if (HW_E2E) return { ok: false, error: "not_configured" };
  if (cloudArchiveInFlight || !REFERRAL_PORTAL_ORIGIN) return { ok: false, error: "not_configured" };
  if (getLicenseStatus().state !== "active") return { ok: false, error: "license_inactive" };
  // Sold standalone like mobileCompanion — a shop without this add-on must
  // never upload the archive even silently in the background.
  if (!isCloudBackupFeatureLicensed()) return { ok: false, error: "cloud_backup_not_licensed" };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token?.startsWith("APLIC.")) return { ok: false, error: "license_inactive" };
  const passphrase = getCloudArchivePassphrase();
  // Not configured is a normal state, not an error: the owner has to choose a
  // passphrase before anything can be uploaded, and we never invent one for
  // them — an archive we could decrypt unaided would defeat the design.
  if (!passphrase) return { ok: false, error: "passphrase_not_set" };

  const payload = buildCloudArchivePayload();
  if (!force && storageGet(CLOUD_ARCHIVE_HASH_KEY) === payload.sourceHash) {
    return { ok: true, skipped: true };
  }
  cloudArchiveInFlight = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const envelope = await encryptBackupWithPassphraseAsync(payload.plaintext, passphrase);
    // Judged on the envelope — the thing that actually crosses the wire and
    // the thing the portal measures. This used to be judged on the plaintext
    // against the same 48 MiB number, which was equivalent only while the
    // envelope was roughly as big as its input. Once the envelope became
    // gzipped it ran several times smaller, and the stale check began
    // rejecting shops whose upload would have fitted many times over: a
    // five-year shop measures 110.8 MiB of plaintext but only 18.6 MiB on the
    // wire, so cloud backup switched itself off at precisely the history size
    // where losing it costs the most. Paying for the encrypt before finding
    // out is the right trade — it only happens when the shop actually changed
    // (see the sourceHash skip above) and it runs on a background timer.
    if (Buffer.byteLength(envelope, "utf8") > CLOUD_ARCHIVE_MAX_BYTES) {
      storageSet(CLOUD_ARCHIVE_ERROR_KEY, JSON.stringify({ message: "archive_too_large", at: new Date().toISOString() }));
      return { ok: false, error: "archive_too_large" };
    }
    const response = await fetch(`${REFERRAL_PORTAL_ORIGIN}/api/v1/sync/state`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        envelope,
        sourceHash: payload.sourceHash,
        keyCount: payload.keyCount,
        appVersion: app.getVersion(),
        machineLabel: os.hostname(),
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const message = `http_${response.status}`;
      storageSet(CLOUD_ARCHIVE_ERROR_KEY, JSON.stringify({ message, at: new Date().toISOString() }));
      return { ok: false, error: message };
    }
    storageSet(CLOUD_ARCHIVE_HASH_KEY, payload.sourceHash);
    storageSet(CLOUD_ARCHIVE_AT_KEY, new Date().toISOString());
    storageRemove(CLOUD_ARCHIVE_ERROR_KEY);
    return { ok: true, keyCount: payload.keyCount };
  } catch (e) {
    // Offline-first, exactly like the commerce sync: a failed upload never
    // blocks local work and the periodic job retries.
    const message = e?.name === "AbortError" ? "timeout" : e?.message || "unknown_error";
    storageSet(CLOUD_ARCHIVE_ERROR_KEY, JSON.stringify({ message, at: new Date().toISOString() }));
    return { ok: false, error: message };
  } finally {
    clearTimeout(timeout);
    cloudArchiveInFlight = false;
  }
}

/** Pulls the archive back down and decrypts it, without writing anything yet. */
async function fetchCloudArchive(passphrase) {
  // Pulls a real customer's encrypted shop down onto the test machine.
  if (HW_E2E) return { ok: false, error: "not_configured" };
  if (!REFERRAL_PORTAL_ORIGIN) return { ok: false, error: "not_configured" };
  if (!isCloudBackupFeatureLicensed()) return { ok: false, error: "cloud_backup_not_licensed" };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token?.startsWith("APLIC.")) return { ok: false, error: "license_inactive" };
  if (typeof passphrase !== "string" || !passphrase) return { ok: false, error: "passphrase_required" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetch(`${REFERRAL_PORTAL_ORIGIN}/api/v1/sync/state`, {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (response.status === 404) return { ok: false, error: "archive_not_found" };
    if (!response.ok) return { ok: false, error: `http_${response.status}` };
    const body = await response.json();
    let parsed;
    try {
      parsed = JSON.parse(decryptBackupWithPassphrase(String(body.envelope || ""), passphrase));
    } catch {
      // AES-GCM cannot tell "wrong passphrase" from "tampered blob", and the
      // honest message for the overwhelmingly likely case is the passphrase.
      return { ok: false, error: "wrong_passphrase" };
    }
    if (parsed?.archiveVersion !== 1 || !parsed?.state || typeof parsed.state !== "object" || Array.isArray(parsed.state)) {
      return { ok: false, error: "invalid_archive" };
    }
    return {
      ok: true,
      state: parsed.state,
      capturedAt: parsed.capturedAt || null,
      appVersion: parsed.appVersion || null,
      keyCount: Object.keys(parsed.state).length,
    };
  } catch (e) {
    return { ok: false, error: e?.name === "AbortError" ? "timeout" : "online_service_unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

// --- Linked mobile devices -------------------------------------------------
// Shares the pairing route's gating exactly: the same role check, the same
// feature checks, the same licence state. Listing or remotely signing out a
// device is as sensitive as creating a pairing code, so it must not be reachable
// on an install where pairing itself is refused.
async function mobileDevicesRequest(event, path, { method = "GET", body } = {}) {
  // Lists and REVOKES real paired phones.
  if (HW_E2E) return { ok: false, error: "online_service_unavailable" };
  const user = getSessionUser(event);
  if (!canManageMobileCompanion(user)) return { ok: false, error: "not_authorized" };
  if (!isMobileCompanionFeatureLicensed()) return { ok: false, error: "mobile_feature_not_licensed" };
  if (!isMfaFeatureLicensed()) return { ok: false, error: "two_factor_not_licensed" };
  if (getLicenseStatus().state !== "active") return { ok: false, error: "license_inactive" };
  if (!REFERRAL_PORTAL_ORIGIN) return { ok: false, error: "online_service_unavailable" };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token?.startsWith("APLIC.")) return { ok: false, error: "license_inactive" };

  // Retried for the same reason the pairing pre-flight is: a measurable share
  // of requests to the portal stall on connection setup, and a single attempt
  // turned that into "check your internet connection" on a machine whose
  // internet was fine. GET is safe to repeat; anything that changes state
  // (revoking a device) is sent once, because a retried revoke that actually
  // succeeded the first time would report a failure the owner cannot explain.
  const attempts = method === "GET" ? 3 : 1;
  let lastError = "online_service_unavailable";
  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${REFERRAL_PORTAL_ORIGIN}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (response.ok) return { ok: true, ...data };
      const code = String(data?.error?.code || "online_service_unavailable");
      // The portal answered and said no. Repeating that gets the same answer
      // and only delays telling the owner what is actually wrong.
      if (response.status < 500) return { ok: false, error: code };
      lastError = code;
    } catch {
      lastError = "online_service_unavailable";
    } finally {
      clearTimeout(timeout);
    }
    if (attempt < attempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return { ok: false, error: lastError };
}

function listMobileDevicesOnline(event) {
  return mobileDevicesRequest(event, "/api/v1/mobile/devices");
}

function revokeMobileDeviceOnline(event, payload) {
  const id = Number(payload?.deviceId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return Promise.resolve({ ok: false, error: "device_not_found" });
  }
  return mobileDevicesRequest(event, `/api/v1/mobile/devices/${id}/revoke`, {
    method: "POST",
    // keepTrust ends the session but lets the phone sign back in with account
    // + 2FA; without it the device also has to be paired again.
    body: { keepTrust: payload?.keepTrust === true },
  });
}

// --- Push notifications to the shop's phones -------------------------------
// Same licence and feature gate as the linked-devices screen, minus the session
// -user check: this runs from the background sync job, where there is no signed
// -in renderer to attribute it to. Nothing here is user-triggered, so there is
// no privilege to escalate — but an unlicensed or expired install must still be
// unable to send.
async function notifyMobileDevices(notification) {
  // Sends push notifications to the owner's actual phone.
  if (HW_E2E) return;
  if (!REFERRAL_PORTAL_ORIGIN) return { ok: false, error: "online_service_unavailable" };
  if (!isMobileCompanionFeatureLicensed() || !isMfaFeatureLicensed()) {
    return { ok: false, error: "mobile_feature_not_licensed" };
  }
  if (getLicenseStatus().state !== "active") return { ok: false, error: "license_inactive" };
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token?.startsWith("APLIC.")) return { ok: false, error: "license_inactive" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${REFERRAL_PORTAL_ORIGIN}/api/v1/notify/devices`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(notification),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, error: String(data?.error?.code || "online_service_unavailable") };
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: "online_service_unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

/// Sends at most one notification per genuine change — see
/// electron/mobile-notifications.cjs for why the suppression matters.
async function maybeNotifyMobileDevices(snapshot) {
  const summary = shopAlertSummary(snapshot);
  const body = formatNotificationBody(summary);
  if (!body) return;
  const signature = alertSignature(summary);
  let previous = null;
  try {
    previous = JSON.parse(storageGet(MOBILE_NOTIFY_STATE_KEY) || "null");
  } catch {
    previous = null;
  }
  if (!shouldNotify(previous, signature)) return;

  const result = await notifyMobileDevices({
    title: "تنبيهات متجرك",
    body,
    data: { kind: "shop_alerts", lowStock: summary.lowStockCount, unpaid: summary.unpaidCount },
  });
  // Only remember it as delivered when it actually was. Recording a failed
  // attempt would let a transient outage suppress the alert for six hours.
  if (result.ok) {
    storageSet(MOBILE_NOTIFY_STATE_KEY, JSON.stringify({ signature, at: new Date().toISOString() }));
  }
}

function commerceMinor(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 0;
  return Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(amount * 100)));
}

function commerceMilli(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 0;
  return Math.max(-Number.MAX_SAFE_INTEGER, Math.min(Number.MAX_SAFE_INTEGER, Math.round(amount * 1000)));
}

function buildCommerceSnapshot() {
  const products = readJsonKey(`${STORE_PREFIX}products`, []);
  const customers = readJsonKey(`${STORE_PREFIX}customers`, []);
  const invoices = readJsonKey(`${STORE_PREFIX}salesInvoices`, []);
  const customerStats = new Map();
  for (const invoice of invoices) {
    if (!invoice || invoice.cancelled) continue;
    const id = String(invoice.customerId || "");
    const current = customerStats.get(id) || { balanceMinor: 0, orderCount: 0, totalSpentMinor: 0 };
    current.balanceMinor += commerceMinor(invoice.remaining);
    current.orderCount += 1;
    current.totalSpentMinor += commerceMinor(invoice.total);
    customerStats.set(id, current);
  }
  const payload = {
    snapshotVersion: 1,
    products: Array.isArray(products) ? products.map((product) => ({
      id: String(product.id || ""), code: product.code, name: product.name,
      partNumber: product.partNumber, brand: product.partBrand, category: product.category,
      quantityMilli: commerceMilli(product.quantity), minStockMilli: commerceMilli(product.minStock),
      retailPriceMinor: commerceMinor(product.retailPrice), costMinor: commerceMinor(product.avgCost ?? product.purchasePrice),
      archived: Boolean(product.archived),
      // What a phone in the warehouse scans and what a storeman reads off the
      // shelf. Without the barcode the mirror cannot answer the only question
      // the scanner asks: "what is this thing I just scanned?"
      barcode: product.barcode,
      oemNumbers: Array.isArray(product.oemNumbers) ? product.oemNumbers.join(", ") : product.oemNumbers,
      rackLocation: product.rackLocation,
      unit: product.unit,
    })) : [],
    customers: Array.isArray(customers) ? customers.map((customer) => {
      const stats = customerStats.get(String(customer.id || "")) || { balanceMinor: 0, orderCount: 0, totalSpentMinor: 0 };
      return { id: String(customer.id || ""), code: customer.code, name: customer.name, phone: customer.phone,
        archived: Boolean(customer.archived), createdAt: customer.createdAt, ...stats };
    }) : [],
    orders: Array.isArray(invoices) ? invoices.map((invoice) => {
      const lines = Array.isArray(invoice.lines) ? invoice.lines.map((line) => ({
        productId: String(line.productId || ""), productName: line.productName,
        quantityMilli: commerceMilli(line.quantity), priceMinor: commerceMinor(line.price), costMinor: commerceMinor(line.costPrice),
      })) : [];
      const costMinor = lines.reduce((sum, line) => sum + Math.round(line.costMinor * line.quantityMilli / 1000), 0);
      return { id: String(invoice.id || ""), invoiceNumber: invoice.invoiceNumber, date: invoice.date,
        customerId: String(invoice.customerId || ""), customerName: invoice.customerName || "عميل نقدي",
        branchName: invoice.branchName, status: invoice.status || "unknown", paymentType: invoice.paymentType,
        totalMinor: commerceMinor(invoice.total), receivedMinor: commerceMinor(invoice.amountReceived),
        remainingMinor: commerceMinor(invoice.remaining), discountMinor: commerceMinor(invoice.discount), costMinor,
        itemCount: lines.reduce((sum, line) => sum + Math.max(0, Math.round(line.quantityMilli / 1000)), 0),
        cancelled: Boolean(invoice.cancelled), lines, createdAt: invoice.createdAt };
    }) : [],
  };
  const serialized = JSON.stringify(payload);
  return { ...payload, datasetHash: crypto.createHash("sha256").update(serialized).digest("hex") };
}

let commerceSyncInFlight = false;
function getCommercePublisher() {
  const stored = readJsonKey(COMMERCE_PUBLISHER_KEY, null);
  if (stored?.publisherId) return stored;
  const state = { publisherId: crypto.randomUUID(), revision: 0, datasetHash: null };
  if (!storageSet(COMMERCE_PUBLISHER_KEY, JSON.stringify(state))) throw new Error("publisher_state_unavailable");
  return state;
}

function reserveCommercePublication(datasetHash) {
  const prior = getCommercePublisher();
  if (prior.datasetHash === datasetHash) return prior;
  const revision = prior.revision + 1;
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("publisher_revision_exhausted");
  const state = { ...prior, revision, datasetHash };
  if (!storageSet(COMMERCE_PUBLISHER_KEY, JSON.stringify(state))) throw new Error("publisher_state_unavailable");
  return state;
}

function commerceSourceRevision() {
  // Matches the base row AND its chunk rows. Watching only the base row was
  // correct while each collection was one blob, but a chunked collection's
  // base row is a tombstone that is written once and never touched again — so
  // this hash would have frozen on the day of the upgrade and the phone would
  // have stopped receiving new sales, with the 24-hour forced sync as the only
  // thing still moving data.
  const patterns = ["products", "customers", "salesInvoices"].flatMap((name) => [
    `${STORE_PREFIX}${name}`,
    `${STORE_PREFIX}${name}#%`,
  ]);
  const rows = openDatabase()
    .prepare(
      "SELECT key, updated_at FROM kv_store WHERE key = ? OR key LIKE ? OR key = ? OR key LIKE ? OR key = ? OR key LIKE ? ORDER BY key",
    )
    .all(...patterns);
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

async function syncCommerceOnline({ force = false } = {}) {
  // HW_E2E means this process is a test harness driving a synthetic shop, so
  // nothing it holds may leave the machine. The licence heartbeat and the
  // update check already refused under it; the two calls that actually
  // PUBLISH the shop's contents — this one and syncCloudArchive — did not.
  // An E2E run against a seeded fixture therefore uploaded a five-year fake
  // shop (48,483 orders, 25,000 customers) into the live portal under the
  // real licence the fixture was seeded with, replacing that customer's
  // snapshot. Test data must never reach a customer's account.
  if (HW_E2E) return;
  if (commerceSyncInFlight || !REFERRAL_PORTAL_ORIGIN) return;
  if (getLicenseStatus().state !== "active") return;
  const token = storageGet(LICENSE_TOKEN_KEY);
  if (!token?.startsWith("APLIC.")) return;
  const lastAt = Date.parse(storageGet(COMMERCE_SYNC_AT_KEY) || "");
  const sourceRevision = commerceSourceRevision();
  if (!force && storageGet(COMMERCE_SYNC_SOURCE_REVISION_KEY) === sourceRevision &&
      Number.isFinite(lastAt) && Date.now() - lastAt < 24 * 60 * 60 * 1000) return;
  const snapshot = buildCommerceSnapshot();
  commerceSyncInFlight = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    // Gzipped, because the snapshot outgrew the portal's request-body limit:
    // a five-year shop serialises to ~41 MB against a 25 MB cap, so sync
    // failed with HTTP 413 on every attempt and the owner's phone quietly
    // stopped updating with nothing on screen to explain it. Compressed it is
    // ~7 MB. The portal keeps the full order history by design, so the answer
    // is to carry the data, not to trim it to fit the pipe.
    //
    // The plain-JSON retry covers the rollout window: a desktop that updates
    // before its portal does would otherwise break sync outright, which is
    // worse than the bug being fixed.
    const publication = reserveCommercePublication(snapshot.datasetHash);
    const body = JSON.stringify({ ...snapshot, publisherId: publication.publisherId, publicationRevision: publication.revision });
    const post = (payload, gzip) =>
      fetch(`${REFERRAL_PORTAL_ORIGIN}/api/v1/sync/snapshot`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(gzip ? { "Content-Encoding": "gzip" } : {}),
          Authorization: `Bearer ${token}`,
        },
        body: payload,
        signal: controller.signal,
      });

    let response = await post(zlib.gzipSync(Buffer.from(body, "utf8")), true);
    if (!response.ok && (response.status === 415 || response.status === 400)) {
      response = await post(body, false);
    }
    if (response.ok) {
      storageSet(COMMERCE_SYNC_HASH_KEY, snapshot.datasetHash);
      storageSet(COMMERCE_SYNC_SOURCE_REVISION_KEY, sourceRevision);
      storageSet(COMMERCE_SYNC_AT_KEY, new Date().toISOString());
      storageRemove(COMMERCE_SYNC_ERROR_KEY);
      // Only after the phones can actually see the new numbers — notifying
      // about stock the app has not received yet sends the owner to a screen
      // that still shows the old figure.
      await maybeNotifyMobileDevices(snapshot).catch((e) => {
        console.error(`[electron] mobile notification failed: ${e?.message || e}`);
      });
    } else {
      const error = await response.json().catch(() => null);
      const message = response.status === 409 && typeof error?.error?.code === "string" ? error.error.code : `http_${response.status}`;
      console.error(`[electron] commerce sync rejected by portal: ${message}`);
      storageSet(COMMERCE_SYNC_ERROR_KEY, JSON.stringify({ message, at: new Date().toISOString() }));
    }
  } catch (e) {
    // Offline-first: failure never blocks local sales; the periodic job retries.
    const message = e?.name === "AbortError" ? "timeout" : e?.message || "unknown_error";
    console.error(`[electron] commerce sync failed: ${message}`);
    storageSet(COMMERCE_SYNC_ERROR_KEY, JSON.stringify({ message, at: new Date().toISOString() }));
  } finally {
    clearTimeout(timeout);
    commerceSyncInFlight = false;
  }
}

async function hashPassword(password) {
  const cleanPassword = normalizePassword(password);
  if (!isPasswordLengthAllowed(cleanPassword)) {
    throw new Error("invalid_password_length");
  }
  return argon2.hash(cleanPassword, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });
}

async function verifyPassword(storedHash, password) {
  const cleanPassword = normalizePassword(password);
  if (!isPasswordLengthAllowed(cleanPassword)) return false;
  if (!storedHash) return false;
  if (String(storedHash).startsWith("$argon2")) {
    return argon2.verify(storedHash, cleanPassword);
  }
  // SECURITY: Legacy base64 fallback — auto-upgrade on next successful login.
  // Constant-time compare so the legacy path can't be probed via timing.
  const expected = Buffer.from(cleanPassword, "utf8").toString("base64");
  const storedBuf = Buffer.from(String(storedHash));
  const expectedBuf = Buffer.from(expected);
  return (
    storedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(storedBuf, expectedBuf)
  );
}

async function createOwner(username, password, prepareMigration = false) {
  const cleanUsername = normalizeUsername(username);
  if (!cleanUsername || !isPasswordLengthAllowed(password, 6)) {
    return { ok: false, error: "invalid_input" };
  }

  const users = getUsers();
  if (users.some((user) => user.role === "owner")) {
    return { ok: false, error: "owner_exists" };
  }
  if (users.some((user) => user.username === cleanUsername)) {
    return { ok: false, error: "username_exists" };
  }

  const user = {
    id: `usr_${crypto.randomUUID()}`,
    name: cleanUsername,
    username: cleanUsername,
    passwordHash: await hashPassword(password),
    role: "owner",
    permissions: permissionTemplate,
    createdAt: new Date().toISOString(),
  };

  return openDatabase().transaction(() => {
    const current = getUsers();
    if (current.some(row => row.role === "owner" || row.username === cleanUsername)) return { ok: false, error: "owner_exists" };
    if (prepareMigration) {
      const names = ["products", "suppliers", "salesInvoices", "purchaseInvoices", "stockMovements", "cashEntries", "branchStocks"];
      if (names.some(name => readEffectiveCollection(name).length)) return { ok: false, error: "import_destination_has_activity" };
      writeJsonKey(`${STORE_PREFIX}products`, []);
      writeJsonKey(`${STORE_PREFIX}suppliers`, []);
      writeJsonKey(`${STORE_PREFIX}autoPartsStarterCatalogVersion`, Number.MAX_SAFE_INTEGER);
      writeJsonKey(BRANCHES_STORAGE_KEY, getStoredBranchesForLicense());
    }
    setUsers([user, ...current]);
    return { ok: true, user };
  }).immediate();
}

function readLoginLocks() {
  const locks = readJsonKey(LOGIN_LOCKS_KEY, {});
  return locks && typeof locks === "object" ? locks : {};
}

// Prunes lock entries whose lock expired more than the retention window ago,
// so the persisted object can't grow without bound. Recent (still-escalating)
// entries are kept so the level survives across expiries and restarts.
function pruneLoginLocks(locks, now) {
  for (const [key, entry] of Object.entries(locks)) {
    const lastTs = Math.max(entry?.lockedUntil || 0, entry?.updatedAt || 0);
    if (!entry || lastTs + LOGIN_LOCK_RETENTION_MS < now) {
      delete locks[key];
    }
  }
  return locks;
}

// Returns a rate_limited result if `key` is under a persisted lock, else null.
function checkPersistedLock(key, now) {
  const entry = readLoginLocks()[key];
  if (entry && (entry.lockedUntil || 0) > now) {
    return {
      ok: false,
      error: "rate_limited",
      remainSeconds: Math.ceil((entry.lockedUntil - now) / 1000),
      attemptsRemaining: 0,
    };
  }
  return null;
}

// Persists an escalating lock for `key` (steps up each consecutive lockout).
function persistEscalatingLock(key, now) {
  const locks = pruneLoginLocks(readLoginLocks(), now);
  const prevLevel = locks[key]?.level || 0;
  const level = Math.min(prevLevel + 1, LOGIN_LOCKOUT_STEPS_MS.length);
  const lockoutMs = LOGIN_LOCKOUT_STEPS_MS[level - 1];
  locks[key] = { lockedUntil: now + lockoutMs, level, count: 0, updatedAt: now };
  writeJsonKey(LOGIN_LOCKS_KEY, locks);
  return { lockoutMs, level };
}

function recordPersistedFailure(key, now) {
  const locks = pruneLoginLocks(readLoginLocks(), now);
  const existing = locks[key] || { lockedUntil: 0, level: 0, count: 0 };
  const nextCount = (existing.count || 0) + 1;
  if (nextCount >= LOGIN_MAX_ATTEMPTS) {
    const level = Math.min((existing.level || 0) + 1, LOGIN_LOCKOUT_STEPS_MS.length);
    const lockoutMs = LOGIN_LOCKOUT_STEPS_MS[level - 1];
    locks[key] = { lockedUntil: now + lockoutMs, level, count: 0, updatedAt: now };
    writeJsonKey(LOGIN_LOCKS_KEY, locks);
    return {
      ok: false,
      error: "rate_limited",
      remainSeconds: Math.ceil(lockoutMs / 1000),
      attemptsRemaining: 0,
    };
  }
  locks[key] = { ...existing, count: nextCount, updatedAt: now };
  writeJsonKey(LOGIN_LOCKS_KEY, locks);
  return {
    ok: false,
    error: "invalid_credentials",
    attemptsRemaining: LOGIN_MAX_ATTEMPTS - nextCount,
  };
}

function clearPersistedLock(key, now) {
  const locks = readLoginLocks();
  if (locks[key] === undefined) return;
  delete locks[key];
  writeJsonKey(LOGIN_LOCKS_KEY, pruneLoginLocks(locks, now));
}

async function login(username, password) {
  const cleanUsername = normalizeUsername(username);
  const attemptKey = cleanUsername.toLowerCase();

  // Serialize attempts per username to prevent concurrent TOCTOU rate-limit bypass.
  const prev = loginInFlight.get(attemptKey) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  const queued = prev.then(() => current);
  loginInFlight.set(attemptKey, queued);
  await prev;

  try {
    // ── SECURITY: Rate-limiting ──────────────────────────────────────
    const now = Date.now();
    // Persisted lock first (survives app restarts), then the in-memory fast path.
    const persistedLimited = checkPersistedLock(attemptKey, now);
    if (persistedLimited) return persistedLimited;
    const rateLimited = checkRateLimit(loginAttempts, attemptKey, now);
    if (rateLimited) return rateLimited;
    // ────────────────────────────────────────────────────────────────

    const users = getUsers();
    const user = users.find((item) => item.username === cleanUsername);

    // SECURITY: constant-time-ish — always run verifyPassword to prevent
    // timing attacks that reveal whether a username exists.
    const dummyHash = "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$dummyhashvalue";
    const ok = await verifyPassword(user?.passwordHash || dummyHash, password);

    if (!user || !ok) {
      const failNow = Date.now();
      recordFailedAttempt(
        loginAttempts,
        attemptKey,
        failNow,
        LOGIN_MAX_ATTEMPTS,
        LOGIN_LOCKOUT_MS,
      );
      return recordPersistedFailure(attemptKey, failNow);
    }

    // ── Success — clear in-memory and persisted lock state ──
    clearAttempts(loginAttempts, attemptKey);
    clearPersistedLock(attemptKey, Date.now());

    // Auto-upgrade legacy password hashes to argon2id
    if (!String(user.passwordHash || "").startsWith("$argon2")) {
      user.passwordHash = await hashPassword(password);
      setUsers(users);
    }

    return { ok: true, user };
  } finally {
    release();
    if (loginInFlight.get(attemptKey) === queued) {
      loginInFlight.delete(attemptKey);
    }
  }
}

async function changePassword({ userId, currentPassword, newPassword }) {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId || !isPasswordLengthAllowed(newPassword, 6)) {
    return { ok: false, error: "invalid_input" };
  }

  const users = getUsers();
  const user = users.find((item) => item.id === cleanUserId);
  if (!user) {
    return { ok: false, error: "user_missing" };
  }

  const ok = await verifyPassword(user.passwordHash, currentPassword);
  if (!ok) {
    return { ok: false, error: "invalid_current_password" };
  }

  user.passwordHash = await hashPassword(newPassword);
  setUsers(users);
  return { ok: true, user };
}

async function updateOwnProfile({
  userId,
  name,
  currentPassword,
  newPassword,
}) {
  const cleanUserId = String(userId || "").trim();
  const cleanName = String(name || "")
    .trim()
    .slice(0, MAX_USERNAME_LENGTH);
  const wantsPasswordChange = Boolean(newPassword);
  if (!cleanUserId || !cleanName) {
    return { ok: false, error: "invalid_input" };
  }
  if (wantsPasswordChange && !isPasswordLengthAllowed(newPassword, 6)) {
    return { ok: false, error: "invalid_input" };
  }

  const users = getUsers();
  const user = users.find((item) => item.id === cleanUserId);
  if (!user) {
    return { ok: false, error: "user_missing" };
  }

  if (wantsPasswordChange) {
    const ok = await verifyPassword(user.passwordHash, currentPassword);
    if (!ok) {
      return { ok: false, error: "invalid_current_password" };
    }
    user.passwordHash = await hashPassword(newPassword);
  }

  user.name = cleanName;
  setUsers(users);
  return { ok: true, user };
}

async function beginOwnMfaEnrollment(event, password) {
  const user = getSessionUser(event);
  if (!user) return { ok: false, error: "not_authorized" };
  if (!isMfaFeatureLicensed())
    return { ok: false, error: "feature_not_licensed" };
  if (getMfaPolicyMode() === "disabled")
    return { ok: false, error: "feature_disabled" };
  if (getMfaRecord(user.id)?.enabled)
    return { ok: false, error: "already_enabled" };
  if (
    !isPasswordLengthAllowed(password) ||
    !(await verifyPassword(user.passwordHash, password))
  ) {
    return { ok: false, error: "invalid_password" };
  }
  return {
    ok: true,
    ...createEnrollmentChallenge(event, user, "self_enrollment"),
  };
}

function confirmMfaEnrollment(event, challengeId, code) {
  const resolved = getMfaChallenge(event, challengeId, [
    "self_enrollment",
    "login_enrollment",
  ]);
  if (!resolved.challenge) return { ok: false, error: resolved.error };
  const challenge = resolved.challenge;
  if (!isMfaFeatureLicensed()) {
    mfaChallenges.delete(challenge.id);
    return { ok: false, error: "feature_not_licensed" };
  }
  const user = getUsers().find((item) => item.id === challenge.userId);
  if (!user) {
    mfaChallenges.delete(challenge.id);
    return { ok: false, error: "user_missing" };
  }
  if (
    challenge.type === "self_enrollment" &&
    getSession(event)?.userId !== user.id
  ) {
    mfaChallenges.delete(challenge.id);
    return { ok: false, error: "not_authorized" };
  }
  const limited = checkMfaVerificationLock(user.id);
  if (limited) return limited;

  let accepted = null;
  try {
    accepted = verifyTotp(String(code || "").trim(), challenge.secret, {
      window: 1,
    });
  } catch {
    accepted = null;
  }
  if (!accepted) {
    const failed = recordFailedMfaVerification(user.id);
    const challengeFailure = recordFailedMfaChallenge(challenge);
    return failed.error === "rate_limited" ? failed : challengeFailure;
  }

  const recoveryCodes = storeMfaEnrollment(
    user.id,
    challenge.secret,
    accepted.counter,
  );
  clearMfaVerificationAttempts(user.id);
  mfaChallenges.delete(challenge.id);
  if (challenge.type === "login_enrollment") setSession(event, user);
  return {
    ok: true,
    recoveryCodes,
    recoveryCodesRemaining: recoveryCodes.length,
    user:
      challenge.type === "login_enrollment"
        ? safeUserForRenderer(user)
        : undefined,
    loginCompleted: challenge.type === "login_enrollment",
  };
}

async function disableOwnMfa(event, password, verificationCode) {
  const user = getSessionUser(event);
  if (!user) return { ok: false, error: "not_authorized" };
  if (!getMfaRecord(user.id)?.enabled)
    return { ok: false, error: "not_enabled" };
  if (isMfaRequiredForUser(user))
    return { ok: false, error: "required_by_policy" };
  if (
    !isPasswordLengthAllowed(password) ||
    !(await verifyPassword(user.passwordHash, password))
  ) {
    return { ok: false, error: "invalid_password" };
  }
  const proof = verifyMfaProofForUser(user, verificationCode);
  if (!proof.ok) return proof;
  deleteMfaForUser(user.id);
  return { ok: true };
}

async function regenerateOwnRecoveryCodes(event, password, verificationCode) {
  const user = getSessionUser(event);
  if (!user) return { ok: false, error: "not_authorized" };
  if (!getMfaRecord(user.id)?.enabled)
    return { ok: false, error: "not_enabled" };
  if (
    !isPasswordLengthAllowed(password) ||
    !(await verifyPassword(user.passwordHash, password))
  ) {
    return { ok: false, error: "invalid_password" };
  }
  const proof = verifyMfaProofForUser(user, verificationCode);
  if (!proof.ok) return proof;
  const recoveryCodes = replaceRecoveryCodes(user.id);
  return {
    ok: true,
    recoveryCodes,
    recoveryCodesRemaining: recoveryCodes.length,
  };
}

function verifyLoginSecondFactor(event, challengeId, code) {
  const resolved = getMfaChallenge(event, challengeId, ["login_factor"]);
  if (!resolved.challenge) return { ok: false, error: resolved.error };
  const challenge = resolved.challenge;
  if (!isMfaFeatureLicensed()) {
    mfaChallenges.delete(challenge.id);
    return { ok: false, error: "challenge_expired" };
  }
  const user = getUsers().find((item) => item.id === challenge.userId);
  if (!user || !getMfaRecord(user.id)?.enabled) {
    mfaChallenges.delete(challenge.id);
    return { ok: false, error: "challenge_expired" };
  }
  const proof = verifyMfaProofForUser(user, code);
  if (!proof.ok) {
    if (proof.error === "rate_limited") return proof;
    if (proof.error === "code_reused") {
      return { ...recordFailedMfaChallenge(challenge), error: "code_reused" };
    }
    return recordFailedMfaChallenge(challenge);
  }
  mfaChallenges.delete(challenge.id);
  setSession(event, user);
  return {
    ok: true,
    user: safeUserForRenderer(user),
    usedMethod: proof.method,
    recoveryCodesRemaining: countRecoveryCodes(user.id),
  };
}

function getAccountRecoveryRateLimit(event) {
  return checkRateLimit(recoveryAttempts, String(event.sender.id), Date.now());
}

function recordFailedAccountRecovery(event) {
  const key = String(event.sender.id);
  const limited = recordFailedSupportAttempt(
    recoveryAttempts,
    key,
    Date.now(),
    MFA_MAX_ATTEMPTS,
    MFA_RECOVERY_LOCKOUT_MS,
  );
  return limited || { ok: false, error: "invalid_recovery_code" };
}

function beginAccountRecovery(event, recoveryCode) {
  const limited = getAccountRecoveryRateLimit(event);
  if (limited) return limited;
  const userId = findAndConsumeRecoveryCode(recoveryCode);
  const user = userId ? getUsers().find((item) => item.id === userId) : null;
  if (!user) return recordFailedAccountRecovery(event);
  clearAttempts(recoveryAttempts, String(event.sender.id));
  const challenge = createMfaChallenge(event, user, "account_recovery");
  return {
    ok: true,
    challengeId: challenge.id,
    expiresAt: new Date(challenge.expiresAt).toISOString(),
    username: user.username,
  };
}

function beginAccountRecoveryWithTotp(event, username, code) {
  const limited = getAccountRecoveryRateLimit(event);
  if (limited) return limited;

  const cleanUsername = normalizeUsername(username);
  const cleanCode = String(code || "")
    .replace(/\s+/g, "")
    .trim();
  const user = getUsers().find(
    (item) =>
      String(item.username || "").toLowerCase() === cleanUsername.toLowerCase(),
  );

  // A TOTP is not globally unique, so the account name is required. Keep the
  // failure response generic to avoid exposing whether a username has 2FA.
  if (!user || !/^\d{6}$/.test(cleanCode) || !getMfaRecord(user.id)?.enabled) {
    return recordFailedAccountRecovery(event);
  }

  const proof = verifyMfaProofForUser(user, cleanCode);
  if (!proof.ok) {
    const senderLimit = recordFailedAccountRecovery(event);
    if (senderLimit.error === "rate_limited") return senderLimit;
    return {
      ok: false,
      error: proof.error === "code_reused" ? "code_reused" : proof.error,
      remainSeconds: proof.remainSeconds,
      attemptsRemaining: proof.attemptsRemaining,
    };
  }

  clearAttempts(recoveryAttempts, String(event.sender.id));
  const challenge = createMfaChallenge(event, user, "account_recovery");
  return {
    ok: true,
    challengeId: challenge.id,
    expiresAt: new Date(challenge.expiresAt).toISOString(),
    username: user.username,
  };
}

async function completeAccountRecovery(
  event,
  challengeId,
  newPassword,
  resetMfa = true,
) {
  const resolved = getMfaChallenge(event, challengeId, ["account_recovery"]);
  if (!resolved.challenge) return { ok: false, error: resolved.error };
  if (!isPasswordLengthAllowed(newPassword, 6))
    return { ok: false, error: "invalid_input" };
  const challenge = resolved.challenge;
  const users = getUsers();
  const user = users.find((item) => item.id === challenge.userId);
  if (!user) {
    mfaChallenges.delete(challenge.id);
    return { ok: false, error: "user_missing" };
  }

  const passwordHash = await hashPassword(newPassword);
  user.passwordHash = passwordHash;
  const tx = openDatabase().transaction(() => {
    setUsers(users);
    if (resetMfa) {
      openDatabase()
        .prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ?")
        .run(user.id);
      openDatabase()
        .prepare("DELETE FROM user_mfa WHERE user_id = ?")
        .run(user.id);
      openDatabase()
        .prepare("DELETE FROM mfa_attempt_locks WHERE user_id = ?")
        .run(user.id);
    }
  });
  tx();

  clearAttempts(loginAttempts, String(user.username || "").toLowerCase());
  clearPersistedLock(String(user.username || "").toLowerCase(), Date.now());
  clearMfaVerificationAttempts(user.id);
  revokeUserSessions(user.id);
  revokeUserChallenges(user.id);
  return {
    ok: true,
    username: user.username,
    mfaReset: Boolean(resetMfa),
    requiresMfaEnrollment: Boolean(resetMfa && isMfaRequiredForUser(user)),
  };
}

async function resetUserMfaByOwner(
  event,
  targetUserId,
  ownerPassword,
  verificationCode,
) {
  const owner = getSessionUser(event);
  if (!owner || owner.role !== "owner")
    return { ok: false, error: "not_authorized" };
  const target = getUsers().find(
    (user) => user.id === String(targetUserId || ""),
  );
  if (!target) return { ok: false, error: "user_missing" };
  if (target.role === "owner")
    return { ok: false, error: "cannot_reset_owner" };
  if (
    !isPasswordLengthAllowed(ownerPassword) ||
    !(await verifyPassword(owner.passwordHash, ownerPassword))
  ) {
    return { ok: false, error: "invalid_password" };
  }
  if (getMfaRecord(owner.id)?.enabled) {
    const proof = verifyMfaProofForUser(owner, verificationCode);
    if (!proof.ok) return proof;
  }
  deleteMfaForUser(target.id);
  revokeUserSessions(target.id);
  return { ok: true };
}

function getSupportRateLimitResult(key) {
  return checkRateLimit(supportAttempts, key, Date.now());
}

function registerFailedSupportAttempt(key) {
  return recordFailedSupportAttempt(
    supportAttempts,
    key,
    Date.now(),
    SUPPORT_MAX_ATTEMPTS,
    SUPPORT_LOCKOUT_MS,
  );
}

async function resetOwnerPassword({ supportCode, username, password }) {
  let support;
  try {
    support = parseSignedPayload(supportCode, "APSUP.", supportSchema);
  } catch {
    return { ok: false, error: "invalid_support_code" };
  }

  if (!isMachineHashAccepted(support.machineHash)) {
    return { ok: false, error: "machine_mismatch" };
  }
  const supportExpiresMs = parseDateMs(support.expiresAt);
  if (supportExpiresMs === null || new Date().getTime() > supportExpiresMs) {
    return { ok: false, error: "support_code_expired" };
  }
  const alreadyConsumed = openDatabase()
    .prepare("SELECT 1 FROM consumed_support_codes WHERE support_id = ?")
    .get(support.supportId);
  if (alreadyConsumed) return { ok: false, error: "support_code_already_used" };

  const users = getUsers();
  const owner = users.find((user) => user.role === "owner");
  if (!owner) return { ok: false, error: "owner_missing" };

  const cleanUsername = normalizeUsername(username || owner.username);
  if (!cleanUsername || !isPasswordLengthAllowed(password, 6)) {
    return { ok: false, error: "invalid_input" };
  }
  if (
    users.some(
      (user) =>
        user.id !== owner.id &&
        user.username.toLowerCase() === cleanUsername.toLowerCase(),
    )
  ) {
    return { ok: false, error: "username_taken" };
  }

  const previousAttemptKey = String(owner.username || "").toLowerCase();
  const passwordHash = await hashPassword(password);
  owner.username = cleanUsername;
  owner.passwordHash = passwordHash;
  try {
    const tx = openDatabase().transaction(() => {
      openDatabase()
        .prepare(
          "INSERT INTO consumed_support_codes (support_id, consumed_at) VALUES (?, ?)",
        )
        .run(support.supportId, new Date().toISOString());
      setUsers(users);
      openDatabase()
        .prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ?")
        .run(owner.id);
      openDatabase()
        .prepare("DELETE FROM user_mfa WHERE user_id = ?")
        .run(owner.id);
      openDatabase()
        .prepare("DELETE FROM mfa_attempt_locks WHERE user_id = ?")
        .run(owner.id);
    });
    tx();
  } catch {
    return { ok: false, error: "support_code_already_used" };
  }
  clearAttempts(loginAttempts, previousAttemptKey);
  clearAttempts(loginAttempts, cleanUsername.toLowerCase());
  clearPersistedLock(previousAttemptKey, Date.now());
  clearPersistedLock(cleanUsername.toLowerCase(), Date.now());
  revokeUserSessions(owner.id);
  revokeUserChallenges(owner.id);
  return { ok: true, user: owner };
}

function createWindow() {
  const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
  const devRendererOrigin = (() => {
    if (!isDev) return null;
    try {
      return new URL(process.env.ELECTRON_RENDERER_URL).origin;
    } catch {
      return null;
    }
  })();
  const iconPath = getAppIconPath();
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1100,
    minHeight: 720,
    title: "PartFlow — By Dar Tech",
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev,
      // SECURITY: Prevent navigation to external content
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  const _wcId = win.webContents.id; // capture before destruction
  win.webContents.on("render-process-gone", (_event, details) => {
    phase14bCrashRecord("render-process-gone", {
      webContentsId: _wcId,
      reason: details?.reason || "unknown",
      exitCode: Number(details?.exitCode) || 0,
    });
  });
  win.webContents.on("unresponsive", () => {
    phase14bCrashRecord("renderer-unresponsive", { webContentsId: _wcId });
  });
  win.webContents.on("destroyed", () => {
    rendererSessions.delete(_wcId);
    rendererFinancialRevisions.delete(_wcId);
    revokeSenderChallenges(_wcId);
    recoveryAttempts.delete(String(_wcId));
  });

  // Backup-on-close: give the renderer a chance to write a backup to the
  // configured folder before the window goes away. A timeout guarantees the
  // app never hangs on quit even if the renderer is unresponsive.
  let closeBackupStarted = false;
  let upgradeCloseApproved = false;
  win.on("close", (e) => {
    if (projectionUpgradeWorker && !upgradeCloseApproved) {
      e.preventDefault();
      void dialog.showMessageBox(win, {
        type: "warning",
        title: "إيقاف تجهيز قاعدة البيانات؟",
        message: "PartFlow ما زال يجهز بيانات هذا الإصدار.",
        detail: "يمكن الإغلاق بأمان. سيتم التحقق من الجزء غير المكتمل وإعادة المحاولة عند التشغيل القادم، ولن تُحذف بيانات المبيعات أو المخزون.",
        buttons: ["متابعة التجهيز", "إغلاق بأمان"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      }).then(async ({ response }) => {
        if (response !== 1) return;
        await interruptProjectionUpgrade();
        upgradeCloseApproved = true;
        if (!win.isDestroyed()) win.close();
      });
      return;
    }
    if (closeBackupStarted) return; // second close → let it through
    e.preventDefault();
    closeBackupStarted = true;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      ipcMain.removeListener("app:close-backup-done", finish);
      if (!win.isDestroyed()) win.destroy();
    };
    ipcMain.once("app:close-backup-done", finish);
    try {
      if (win.webContents.isDestroyed()) {
        finish();
        return;
      }
      win.webContents.send("app:run-close-backup");
    } catch {
      finish();
      return;
    }
    setTimeout(finish, 6000);
  });

  // SECURITY: Block all navigation away from the app
  win.webContents.on("will-navigate", (event, navigationUrl) => {
    let parsed;
    try {
      parsed = new URL(navigationUrl);
    } catch {
      event.preventDefault();
      return;
    }
    if (isDev && devRendererOrigin && parsed.origin === devRendererOrigin)
      return;
    if (!isDev && parsed.protocol === "file:") return;
    event.preventDefault();
  });

  const allowedExternalHosts = new Set([
    "wa.me",
    "helpers-tech.com",
    "www.helpers-tech.com",
    "bosta.co",
    "www.bosta.co",
    "app.bosta.co",
    "business.bosta.co",
    "docs.bosta.co",
  ]);
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (
        parsed.protocol === "https:" &&
        allowedExternalHosts.has(parsed.hostname.toLowerCase())
      ) {
        shell.openExternal(parsed.toString());
      }
    } catch {
      // Deny malformed popups.
    }
    return { action: "deny" };
  });

  if (!isDev) {
    // SECURITY: Comprehensive DevTools blocking
    win.webContents.on("before-input-event", (event, input) => {
      const key = input.key.toUpperCase();
      // Block F12, Ctrl+Shift+I/J/C, Ctrl+U (view source), Ctrl+Shift+D
      if (
        input.key === "F12" ||
        (input.control && input.shift && ["I", "J", "C", "D"].includes(key)) ||
        (input.control && key === "U")
      ) {
        event.preventDefault();
      }
    });

    // SECURITY: Force-close DevTools if somehow opened
    win.webContents.on("devtools-opened", () => {
      win.webContents.closeDevTools();
    });
  }

  // Explicit shortcuts work even when the app menu is hidden. Keep Linux's
  // readable baseline and retain the chosen scale across renderer reloads.
  require("./window-zoom.cjs").installWindowZoom(
    win.webContents,
    process.platform === "linux" ? 1.3 : 1,
  );

  if (isDev) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

function normalizePrintRoute(route) {
  const cleanRoute = String(route || "").trim();
  if (!cleanRoute.startsWith("/")) {
    throw new Error("Invalid print route");
  }
  if (!/^\/(sales|purchases|quotations)\/[^/?#]+\/print$/.test(cleanRoute) && !/^\/sales\/[^/?#]+\/receipt$/.test(cleanRoute)) {
    throw new Error("Unsupported print route");
  }
  return cleanRoute;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return escapeHtml(value);
  return new Intl.DateTimeFormat("ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function formatCurrency(value, currency) {
  const amount = Number(value || 0);
  return `${new Intl.NumberFormat("ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} ${currency || ""}`.trim();
}

function sanitizeFileName(value) {
  return (
    String(value || "invoice")
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
      .replace(/\s+/g, " ")
      .replace(/-+/g, "-")
      .trim()
      .slice(0, 140) || "invoice"
  );
}

// Automatic backups had no retention policy and accumulated in the backup
// folder forever. Keep only the newest N — the filename embeds a sortable
// timestamp (helpers-backup-YYYY-MM-DD-HHMM-SS.hwbak), so a plain string sort
// orders them chronologically without needing to stat every file.
const BACKUP_RETENTION_COUNT = 30;
function pruneOldBackups(dir) {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((name) => /^helpers-backup-.*\.hwbak$/i.test(name))
      .sort()
      .reverse();
    for (const name of files.slice(BACKUP_RETENTION_COUNT)) {
      try {
        fs.unlinkSync(path.join(dir, name));
      } catch {
        // best-effort — a locked/in-use file just survives to the next prune
      }
    }
  } catch {
    // directory listing failed — never let cleanup break the backup itself
  }
}

function sanitizeImageSrc(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(raw)) {
    return raw;
  }
  if (/^\.\/[a-z0-9._/%-]+$/i.test(raw) && !raw.includes("..")) {
    return raw;
  }
  return "";
}

function ensurePdfExtension(filePath) {
  return filePath.toLowerCase().endsWith(".pdf") ? filePath : `${filePath}.pdf`;
}

function getInvoicePrintMeta(route) {
  const { kind, invoice } = getInvoiceForPrint(route);
  const title =
    kind === "sales"
      ? route.endsWith("/receipt") ? "إيصال مبيعات" : "فاتورة مبيعات"
      : kind === "quotation"
        ? "عرض سعر"
        : "فاتورة مشتريات";
  const docNumber =
    invoice.invoiceNumber || invoice.quotationNumber || invoice.id || "doc";
  const partyName =
    kind === "purchase"
      ? invoice.supplierName
      : invoice.customerName || invoice.partyName || "";
  const datePart = invoice.date ? ` - ${invoice.date}` : "";
  const partyPart = partyName ? ` - ${partyName}` : "";
  return {
    windowTitle: `${title} ${docNumber}${partyName ? ` - ${partyName}` : ""}`,
    fileBaseName: sanitizeFileName(`${docNumber}${partyPart}${datePart}`),
  };
}

function getPdfDefaultDirectory(settings) {
  const configured = String(settings?.invoicesSavePath || "").trim();
  if (configured && fs.existsSync(configured)) return configured;
  return app.getPath("downloads");
}

async function askForPdfPath(ownerWindow, defaultPath) {
  if (HW_E2E) return defaultPath;
  const options = {
    title: "حدد مكان حفظ الفاتورة PDF",
    buttonLabel: "حفظ PDF",
    defaultPath,
    filters: [{ name: "PDF Document", extensions: ["pdf"] }],
  };
  const result = ownerWindow
    ? await dialog.showSaveDialog(ownerWindow, options)
    : await dialog.showSaveDialog(options);

  if (result.canceled || !result.filePath) return null;
  return ensurePdfExtension(result.filePath);
}

async function getInvoicePrintOptions(webContents) {
  const layout = await webContents.executeJavaScript(`(() => {
    const dataset = document.querySelector("[data-print-template]")?.dataset;
    return dataset ? [Number(dataset.printWidthMm), Number(dataset.printHeightMm)] : null;
  })()`).catch(() => null);
  const width = layout?.[0], height = layout?.[1];
  const measuredSize = Number.isFinite(width) && Number.isFinite(height) && width >= 57 && width <= 210 && height >= 50 && height <= 2000
    ? { width: Math.round(width * 1000), height: Math.round(height * 1000) } : null;
  return {
    silent: false,
    printBackground: true,
    landscape: false,
    pageSize: measuredSize ?? "A4",
    margins: { marginType: measuredSize ? "none" : "default" },
  };
}

function getInvoicePdfOptions() {
  return {
    printBackground: true,
    landscape: false,
    pageSize: "A4",
    margins: { marginType: "default" },
    preferCSSPageSize: true,
  };
}

function getRendererRouteUrl(route) {
  const cleanRoute = normalizePrintRoute(route);
  if (process.env.ELECTRON_RENDERER_URL) {
    return `${process.env.ELECTRON_RENDERER_URL}#${cleanRoute}`;
  }
  const indexUrl = pathToFileURL(
    path.join(__dirname, "..", "dist", "index.html"),
  ).toString();
  return `${indexUrl}#${cleanRoute}`;
}

async function waitForInvoicePrintLayout(webContents) {
  const startedAt = Date.now();
  let lastState = "";
  while (Date.now() - startedAt < 12000) {
    const state = await webContents.executeJavaScript(`
      (() => {
        const invoice = document.querySelector(".invoice-page, .receipt-print-root");
        if (invoice) return "ready";
        const bodyText = document.body ? document.body.innerText : "";
        if (bodyText.includes("الفاتورة غير موجودة")) return "invoice_not_found";
        if (bodyText.includes("ليس لديك صلاحية")) return "not_authorized";
        if (bodyText.includes("فعّل التطبيق")) return "activation_required";
        return bodyText.slice(0, 120);
      })()
    `);
    lastState = String(state || "");
    if (state === "ready") {
      await webContents.executeJavaScript(`
        (async () => {
          if (document.fonts && document.fonts.ready) await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return true;
        })()
      `);
      return;
    }
    if (
      ["invoice_not_found", "not_authorized", "activation_required"].includes(
        state,
      )
    ) {
      throw new Error(state);
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error(`print_layout_timeout:${lastState}`);
}

function getPrintSettings() {
  return readJsonKey(`${STORE_PREFIX}settings`, {
    companyName: "AutoParts Store",
    companyNameAr: "محل قطع غيار السيارات",
    invoiceFooter: "",
    currency: "ج.م",
    arabicLabels: true,
    logoText: "AP",
    logoImage: "",
    invoicesSavePath: "",
  });
}

function isPaidPrintFeatureEnabled(key, settings) {
  if (key === "quotations") {
    return licensedModuleEnabled(getLicenseStatus(), key, settings?.features?.[key], false);
  }
  return licensedModuleEnabled(getLicenseStatus(), key, settings?.features?.[key], true);
}

function getInvoiceForPrint(route) {
  const cleanRoute = normalizePrintRoute(route);
  const match = cleanRoute.match(
    /^\/(sales|purchases|quotations)\/([^/?#]+)\/(?:print|receipt)$/,
  );
  if (!match) {
    throw new Error("Unsupported print route");
  }

  const section = match[1];
  const id = decodeURIComponent(match[2]);
  if (
    section === "quotations" &&
    !isPaidPrintFeatureEnabled("quotations", getPrintSettings())
  ) {
    throw new Error("quotation_feature_not_enabled");
  }
  if (section === "sales") {
    const invoice = queryProjection.recordDetail(openDatabase(), "salesInvoices", id);
    if (!invoice) throw new Error("sales_invoice_not_found");
    return { kind: "sales", invoice };
  }
  if (section === "quotations") {
    const invoice = queryProjection.recordDetail(openDatabase(), "quotations", id);
    if (!invoice) throw new Error("quotation_not_found");
    return { kind: "quotation", invoice };
  }

  const invoice = queryProjection.recordDetail(openDatabase(), "purchaseInvoices", id);
  if (!invoice) throw new Error("purchase_invoice_not_found");
  return { kind: "purchase", invoice };
}

function buildQuotationPrintHtml(quot, settings) {
  const companyName = settings.arabicLabels
    ? settings.companyNameAr
    : settings.companyName;
  const logoImage = sanitizeImageSrc(settings.logoImage);
  const logo = logoImage
    ? `<img src="${escapeHtml(logoImage)}" alt="Logo" />`
    : escapeHtml(settings.logoText || "AP");
  const discount = Number(quot.discount) || 0;
  const subtotal = (quot.lines || []).reduce(
    (a, l) => a + (l.subtotal || 0),
    0,
  );

  const rows = (quot.lines || [])
    .map(
      (l, idx) => `
    <tr>
      <td class="center">${idx + 1}</td>
      <td>${escapeHtml(l.productName)}</td>
      <td class="center">${escapeHtml(l.unit)}</td>
      <td class="center mono">${escapeHtml(String(l.quantity))}</td>
      <td class="center mono">${escapeHtml(formatCurrency(l.price, settings.currency))}</td>
      <td class="center mono bold">${escapeHtml(formatCurrency(l.subtotal, settings.currency))}</td>
    </tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: file:; style-src 'unsafe-inline'; script-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none';" />
  <title>عرض سعر ${escapeHtml(quot.quotationNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin:0; background:white; color:#172033; font-family:Tahoma,Arial,sans-serif; font-size:12px; direction:rtl; }
    .print-toolbar { position:sticky; top:0; z-index:10; display:flex; align-items:center; justify-content:flex-start; gap:8px; padding:10px 14px; background:#241f62; color:white; box-shadow:0 2px 10px rgba(15,23,42,.18); }
    .print-toolbar button { border:0; border-radius:6px; padding:8px 14px; background:white; color:#241f62; font-family:inherit; font-weight:700; cursor:pointer; }
    .print-toolbar .secondary { background:rgba(255,255,255,.14); color:white; border:1px solid rgba(255,255,255,.32); }
    .print-status { min-width:150px; color:rgba(255,255,255,.82); font-size:11px; }
    .page { width:210mm; min-height:297mm; margin:0 auto; padding:12mm; }
    .header { display:flex; align-items:flex-start; justify-content:space-between; gap:24px; border-bottom:1px solid #d6dee8; padding-bottom:16px; margin-bottom:16px; }
    .brand { display:flex; align-items:center; gap:10px; }
    .logo { width:56px; height:56px; border-radius:12px; background:#241f62; color:white; display:grid; place-items:center; font-weight:700; font-size:18px; overflow:hidden; }
    .logo img { width:100%; height:100%; object-fit:cover; }
    .company { font-size:19px; font-weight:700; }
    .title { text-align:left; }
    .title h1 { margin:0 0 8px; font-size:25px; color:#241f62; }
    .muted { color:#667085; }
    .mono { font-family:Consolas,"Courier New",monospace; direction:ltr; }
    .bold { font-weight:700; }
    .cards { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px; }
    .card { border:1px solid #e2e8f0; background:#f8fafc; border-radius:8px; padding:10px; }
    .label { color:#667085; font-size:11px; margin-bottom:5px; }
    .value { font-weight:700; font-size:14px; }
    table { width:100%; border-collapse:collapse; margin-bottom:16px; }
    th { background:#eef2f7; color:#334155; font-weight:700; }
    th, td { border:1px solid #d6dee8; padding:7px; vertical-align:top; }
    .center { text-align:center; }
    .totals { display:flex; justify-content:flex-start; margin-bottom:16px; }
    .totals-box { width:280px; }
    .total-row { display:flex; align-items:center; justify-content:space-between; padding:5px 0; border-bottom:1px solid #edf2f7; }
    .total-row.final { border-top:1px solid #94a3b8; border-bottom:0; margin-top:4px; padding-top:8px; font-size:16px; font-weight:700; }
    .discount-row { color:#16a34a; }
    .notes { border-top:1px solid #e2e8f0; padding-top:9px; margin-bottom:18px; color:#475569; }
    .footer { border-top:1px solid #e2e8f0; padding-top:12px; text-align:center; color:#667085; white-space:pre-line; margin-bottom:26px; }
    .developer-info { margin-top:30px; padding-top:10px; border-top:1px solid #e2e8f0; text-align:center; color:#94a3b8; font-size:10px; }
    @media print { .print-toolbar { display:none; } .page { width:100%; min-height:auto; padding:0; } }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <button type="button" id="print-now-button">طباعة</button>
    <button type="button" id="save-pdf-button">حفظ PDF</button>
    <button type="button" class="secondary" id="close-window-button">إغلاق</button>
    <span id="print-status" class="print-status"></span>
  </div>
  <div class="page">
    <div class="header">
      <div class="brand">
        <div class="logo">${logo}</div>
        <div>
          <div class="company">${escapeHtml(companyName)}</div>
          <div class="muted" style="margin-top:3px">${escapeHtml(settings.companyName || "")}</div>
        </div>
      </div>
      <div class="title">
        <h1>عرض سعر</h1>
        <div class="muted">رقم: <span class="mono bold">${escapeHtml(quot.quotationNumber)}</span></div>
        <div class="muted">التاريخ: ${formatDate(quot.date)}</div>
        ${quot.validUntil ? `<div class="muted">صالح حتى: ${formatDate(quot.validUntil)}</div>` : ""}
      </div>
    </div>

    <div class="cards">
      <div class="card">
        <div class="label">العميل</div>
        <div class="value">${escapeHtml(quot.customerName)}</div>
      </div>
      <div class="card">
        <div class="label">الحالة</div>
        <div class="value">${quot.status === "converted" ? "محولة لفاتورة" : "مفتوحة"}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="center" style="width:42px">#</th>
          <th>الصنف</th>
          <th class="center" style="width:80px">الوحدة</th>
          <th class="center" style="width:80px">الكمية</th>
          <th class="center" style="width:130px">السعر</th>
          <th class="center" style="width:130px">الإجمالي</th>
        </tr>
      </thead>
      <tbody>
        ${rows || `<tr><td colspan="6" class="center muted">لا توجد بنود</td></tr>`}
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-box">
        ${
          discount > 0
            ? `
        <div class="total-row"><span>الإجمالي قبل الخصم</span><span class="mono">${escapeHtml(formatCurrency(subtotal, settings.currency))}</span></div>
        <div class="total-row discount-row"><span>خصم</span><span class="mono">- ${escapeHtml(formatCurrency(discount, settings.currency))}</span></div>
        <div class="total-row final"><span>الإجمالي</span><span class="mono">${escapeHtml(formatCurrency(quot.total, settings.currency))}</span></div>
        `
            : `<div class="total-row final"><span>الإجمالي</span><span class="mono">${escapeHtml(formatCurrency(quot.total, settings.currency))}</span></div>`
        }
      </div>
    </div>

    ${quot.notes ? `<div class="notes"><strong>ملاحظات: </strong>${escapeHtml(quot.notes)}</div>` : ""}
    ${settings.invoiceFooter ? `<div class="footer">${escapeHtml(settings.invoiceFooter)}</div>` : ""}
    <div class="developer-info">هيلبيرز تكنولوجي</div>
  </div>
</body>
</html>`;
}

function buildInvoicePrintHtml(route, user) {
  const { kind, invoice } = getInvoiceForPrint(route);
  const settings = getPrintSettings();
  const expiryTrackingEnabled = isPaidPrintFeatureEnabled(
    "expiryTracking",
    settings,
  );
  if (kind === "quotation") return buildQuotationPrintHtml(invoice, settings);
  const isSales = kind === "sales";
  const title = isSales ? "فاتورة مبيعات" : "فاتورة مشتريات";
  const partyLabel = isSales ? "العميل" : "المورد";
  const partyName = isSales ? invoice.customerName : invoice.supplierName;
  const amountPaid = isSales ? invoice.amountReceived : invoice.amountPaid;
  const overpayment = isSales ? Number(invoice.overpayment) || 0 : 0;
  const totalCollected = amountPaid + overpayment;

  // Use the same branch scope and balance as the customer's statement.
  let customerBalanceTotal = null;
  if (isSales && invoice.customerId) {
    customerBalanceTotal = queryProjection.statement(openDatabase(), "customer", invoice.customerId, {
      branchId: assignedBranchId(user),
      pageSize: 1,
    }).balance;
  }

  const returnsKey = isSales
    ? `${STORE_PREFIX}salesReturns`
    : `${STORE_PREFIX}purchaseReturns`;
  const allReturns = readJsonKey(returnsKey, []);
  const invoiceReturns = Array.isArray(allReturns)
    ? allReturns.filter((r) => r.originalInvoiceId === invoice.id)
    : [];
  const allReturnLines = invoiceReturns.flatMap((r) => r.lines || []);
  const returnsTotal = invoiceReturns.reduce((a, r) => a + (r.total || 0), 0);

  // Kept in step with PAYMENT_METHOD_LABELS in src/lib/format.ts. This copy
  // had drifted: it still said "فودافون كاش" after the renderer renamed that
  // bucket to "محفظة إلكترونية", had NO "card" key at all — so a Visa sale
  // printed the raw English word on the invoice — and said "رصيد دائن" where
  // the screen said "رصيد". A printed document is what the customer keeps, so
  // it cannot disagree with the screen it was printed from.
  const paymentMethodLabels = {
    cash: "كاش",
    bank: "تحويل بنكي",
    card: "فيزا / ماكينة",
    vodafone: "محفظة إلكترونية",
    instapay: "إنستاباي",
    other: "أخرى",
    credit: "رصيد",
  };
  const getPaymentLabel = (entry) => {
    if (entry.paymentMethod === "credit") return "رصيد";
    if (entry.paymentMethod === "other" && entry.notes === "رصيد دائن مستخدم")
      return "رصيد";
    return paymentMethodLabels[entry.paymentMethod] || entry.paymentMethod;
  };
  const paymentLog = Array.isArray(invoice.paymentLog)
    ? invoice.paymentLog
    : [];
  const discount = Number(invoice.discount) || 0;
  const shippingFee = isSales ? Number(invoice.shippingFee) || 0 : 0;
  const vat = isSales ? invoice.vat : undefined;
  const itemsGross = invoice.total - shippingFee + discount - (vat?.mode === "exclusive" ? vat.amount : 0);
  const paymentLabel = isSales
    ? invoice.paymentType === "cash"
      ? "نقدي"
      : "آجل (حساب)"
    : invoice.status === "paid"
      ? "مسدد"
      : invoice.status === "partial"
        ? "جزئي"
        : "آجل";
  const companyName = settings.arabicLabels
    ? settings.companyNameAr
    : settings.companyName;
  const logoImage = sanitizeImageSrc(settings.logoImage);
  const logo = logoImage
    ? `<img src="${escapeHtml(logoImage)}" alt="Logo" />`
    : escapeHtml(settings.logoText || "AP");

  const rows = (invoice.lines || [])
    .map(
      (line, idx) => `
        <tr>
          <td class="center">${idx + 1}</td>
          <td>
            ${escapeHtml(line.productName)}
            ${expiryTrackingEnabled && line.expiryDate ? `<div class="muted small">صلاحية: ${formatDate(line.expiryDate)}</div>` : ""}
          </td>
          <td class="center">${escapeHtml(line.unit)}</td>
          <td class="center mono">${escapeHtml(line.quantity)}</td>
          <td class="center mono">${escapeHtml(formatCurrency(line.price, settings.currency))}</td>
          <td class="center mono bold">${escapeHtml(formatCurrency(line.subtotal, settings.currency))}</td>
        </tr>`,
    )
    .join("");

  const returnRows = allReturnLines
    .map(
      (line, idx) => `
        <tr style="background:${idx % 2 === 1 ? "#fff5f5" : "#ffffff"}">
          <td class="center">${idx + 1}</td>
          <td>${escapeHtml(line.productName)}</td>
          <td class="center">${escapeHtml(line.unit)}</td>
          <td class="center mono">${escapeHtml(String(line.quantity))}</td>
          <td class="center mono">${escapeHtml(formatCurrency(line.price, settings.currency))}</td>
          <td class="center mono bold">${escapeHtml(formatCurrency(line.subtotal, settings.currency))}</td>
        </tr>`,
    )
    .join("");

  const accentColor = isSales ? "#1a3c6e" : "#1a4d3a";
  const accentLight = isSales ? "#dbeafe" : "#dcfce7";
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: file:; style-src 'unsafe-inline'; script-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none';" />
  <title>${escapeHtml(title)} ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #f1f5f9;
      color: #1e293b;
      font-family: Tahoma, Arial, sans-serif;
      font-size: 12px;
      direction: rtl;
    }

    /* ── Toolbar ── */
    .print-toolbar {
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; gap: 8px;
      padding: 10px 16px;
      background: ${accentColor};
      box-shadow: 0 2px 8px rgba(0,0,0,.25);
    }
    .print-toolbar button {
      border: 0; border-radius: 6px; padding: 7px 16px;
      font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
      background: white; color: ${accentColor};
    }
    .print-toolbar .secondary {
      background: rgba(255,255,255,.15); color: white;
      border: 1px solid rgba(255,255,255,.35);
    }
    .print-status { color: rgba(255,255,255,.75); font-size: 11px; min-width: 140px; }

    /* ── Page ── */
    .page {
      width: 210mm; min-height: 297mm;
      margin: 12px auto;
      background: white;
      border-radius: 10px;
      overflow: hidden;
      box-shadow: 0 4px 24px rgba(0,0,0,.12);
    }

    /* ── Header band ── */
    .header-band {
      background: ${accentColor};
      padding: 14px 18px 12px;
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo {
      width: 54px; height: 54px; border-radius: 10px;
      background: rgba(255,255,255,.15);
      display: grid; place-items: center;
      font-weight: 700; font-size: 18px; color: white;
      overflow: hidden; border: 2px solid rgba(255,255,255,.3);
    }
    .logo img { width: 100%; height: 100%; object-fit: cover; }
    .company-name { font-size: 18px; font-weight: 700; color: white; }
    .company-sub  { font-size: 11px; color: rgba(255,255,255,.65); margin-top: 2px; }

    .inv-meta { text-align: left; }
    .inv-type {
      display: inline-block;
      background: rgba(255,255,255,.18);
      color: white; border: 1px solid rgba(255,255,255,.35);
      border-radius: 6px; padding: 3px 12px;
      font-size: 13px; font-weight: 700; margin-bottom: 6px;
    }
    .inv-number { font-size: 22px; font-weight: 700; color: white; font-family: Consolas,"Courier New",monospace; letter-spacing: 1px; }
    .inv-date   { font-size: 11px; color: rgba(255,255,255,.7); margin-top: 3px; }
    .header-date { font-size: 11px; color: rgba(255,255,255,.78); margin-top: 4px; }
    .invoice-number-pill {
      display: inline-block;
      background: rgba(255,255,255,.16);
      color: white;
      border: 1px solid rgba(255,255,255,.32);
      border-radius: 6px;
      padding: 3px 10px;
      font-family: Consolas,"Courier New",monospace;
      font-size: 15px;
      font-weight: 700;
    }

    /* ── Info strip ── */
    .info-strip {
      display: grid; grid-template-columns: 1.2fr .85fr .85fr .9fr;
      border-bottom: 2px solid ${accentLight};
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .info-cell {
      padding: 5px 9px;
      border-left: 1px solid #e2e8f0;
      min-height: 44px;
    }
    .info-cell:last-child { border-left: 0; }
    .info-label { font-size: 8.5px; color: #94a3b8; text-transform: uppercase; letter-spacing: .2px; margin-bottom: 1px; }
    .info-value { font-size: 11.5px; font-weight: 700; color: #1e293b; line-height:1.2; }
    .info-sub   { font-size: 8.5px; color: #64748b; margin-top: 1px; }

    /* ── Body padding ── */
    .body { padding: 14px 18px 10px; }

    /* ── Section heading ── */
    .section-heading {
      display: flex; align-items: center; gap: 8px;
      font-size: 11px; font-weight: 700; color: ${accentColor};
      text-transform: uppercase; letter-spacing: .6px;
      margin-bottom: 8px; margin-top: 14px;
    }
    .section-heading::before {
      content: ""; display: block;
      width: 3px; height: 14px; border-radius: 2px;
      background: ${accentColor};
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .section-heading::after {
      content: ""; flex: 1;
      height: 1px; background: #e2e8f0;
    }

    /* ── Tables ── */
    table { width: 100%; border-collapse: collapse; margin-bottom: 4px; }
    thead tr {
      background: ${accentColor};
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    thead th {
      color: white; font-weight: 600; font-size: 11px;
      padding: 8px 10px; border: 0;
    }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tbody td {
      padding: 7px 10px; color: #334155; font-size: 12px;
      border-bottom: 1px solid #f1f5f9;
    }
    .center { text-align: center; }
    .end    { text-align: left; }
    .mono   { font-family: Consolas,"Courier New",monospace; direction: ltr; white-space: nowrap; }
    .bold   { font-weight: 700; }
    .muted  { color: #94a3b8; }
    .small  { font-size: 10px; margin-top: 2px; }

    /* returns table */
    .ret-head { background: #fef2f2 !important; }
    .ret-head th { color: #b91c1c !important; }
    .return-deduction { color: #b91c1c; }
    .returns-total-line { text-align: left; margin-top: 6px; color: #b91c1c; font-weight: 700; font-size: 11px; }

    /* paylog table */
    .pay-head { background: #eff6ff !important; }
    .pay-head th { color: #1e40af !important; }
    .paid-highlight { color: #15803d; font-weight: 700; }

    /* ── Totals ── */
    .totals-wrap {
      display: flex; justify-content: flex-start; margin-top: 10px;
    }
    .totals-box {
      width: 440px;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      overflow: hidden;
    }
    .total-row {
      display: flex; justify-content: space-between; align-items: center;
      gap: 10px;
      padding: 6px 12px;
      border-bottom: 1px solid #f1f5f9;
      font-size: 12px;
    }
    .total-row span:last-child { white-space: nowrap; }
    .total-row:last-child { border-bottom: 0; }
    .discount-row { color: #16a34a; }
    .credit-row { background:#eff6ff; color:#1d4ed8; }
    .deduction-row { color:#b91c1c; }
    .bold-row { font-weight:700; }
    .total-row.final {
      background: ${accentColor};
      color: white; font-size: 15px; font-weight: 700;
      padding: 10px 12px;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }

    /* ── Customer balance ── */
    .balance-bar {
      display: flex; justify-content: space-between; align-items: center;
      padding: 9px 14px; border-radius: 8px;
      font-weight: 700; font-size: 12px; margin-top: 12px;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .balance-bar.credit { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; }
    .balance-bar.debit  { background: #fef2f2; border: 1px solid #fecaca; color: #dc2626; }
    .balance-bar.settled{ background: #f0fdf4; border: 1px solid #bbf7d0; color: #15803d; }

    /* ── Notes & Footer ── */
    .notes-box {
      margin-top: 12px; padding: 10px 12px;
      background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px;
      color: #92400e; font-size: 11px;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .footer-bar {
      margin-top: 10px; padding: 7px 18px 5px;
      background: #f8fafc; border-top: 1px solid #e2e8f0;
      text-align: center; color: #64748b; font-size: 10px;
      white-space: pre-line;
    }
    .dev-line {
      padding: 5px 6px; text-align: center;
      color: #64748b; font-size: 9.5px;
      border-top: 1px solid #f1f5f9;
    }

    @media print {
      body { background: white; }
      .print-toolbar { display: none; }
      .page { margin: 0; border-radius: 0; box-shadow: none; width: 100%; min-height: auto; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <button type="button" id="print-now-button">طباعة</button>
    <button type="button" id="save-pdf-button">حفظ PDF</button>
    <button type="button" class="secondary" id="close-window-button">إغلاق</button>
    <span id="print-status" class="print-status"></span>
  </div>

  <div class="page">
    <!-- ══ Header Band ══ -->
    <div class="header-band">
      <div class="brand">
        <div class="logo">${logo}</div>
        <div>
          <div class="company-name">${escapeHtml(companyName)}</div>
          <div class="company-sub">${escapeHtml(settings.companyName || "")}</div>
          <div class="header-date">التاريخ: ${formatDate(invoice.date)}</div>
        </div>
      </div>
      <div class="inv-meta">
        <div class="inv-type">${escapeHtml(title)}</div>
        <div><span class="invoice-number-pill">${escapeHtml(invoice.invoiceNumber)}</span></div>
      </div>
    </div>

    <!-- ══ Info Strip ══ -->
    <div class="info-strip">
      <div class="info-cell">
        <div class="info-label">${escapeHtml(partyLabel)}</div>
        <div class="info-value">${escapeHtml(partyName)}</div>
      </div>
      <div class="info-cell">
        <div class="info-label">طريقة الدفع</div>
        <div class="info-value">${escapeHtml(paymentLabel)}</div>
      </div>
      <div class="info-cell">
        <div class="info-label">نوع السعر</div>
        <div class="info-value">${escapeHtml(isSales && invoice.priceType ? (invoice.priceType === "retail" ? "تجزئة" : "جملة") : "—")}</div>
      </div>
      <div class="info-cell">
        <div class="info-label">السائق</div>
        <div class="info-value">${escapeHtml(invoice.driverName || "—")}</div>
      </div>
    </div>

    ${
      isSales && invoice.deliveryMethod && invoice.deliveryMethod !== "pickup"
        ? `
    <div class="info-strip" style="grid-template-columns:1fr 2fr">
      <div class="info-cell"><div class="info-label">طريقة التوصيل</div><div class="info-value">${escapeHtml(invoice.deliveryMethod === "branch_driver" ? `سائق الفرع${invoice.driverName ? ` — ${invoice.driverName}` : ""}` : `شركة شحن${invoice.shippingProviderName ? ` — ${invoice.shippingProviderName}` : ""}`)}</div></div>
      <div class="info-cell"><div class="info-label">عنوان التوصيل</div><div class="info-value">${invoice.deliveryAddress ? escapeHtml(`${invoice.deliveryAddress.governorate}، ${invoice.deliveryAddress.city}${invoice.deliveryAddress.district ? `، ${invoice.deliveryAddress.district}` : ""} — ${invoice.deliveryAddress.addressLine}`) : "—"}</div></div>
    </div>`
        : ""
    }

    <!-- ══ Body ══ -->
    <div class="body">

      <!-- بنود الفاتورة -->
      <div class="section-heading">بنود الفاتورة</div>
      <table>
        <thead class="items-head">
          <tr>
            <th class="center" style="width:36px">#</th>
            <th>الصنف</th>
            <th class="center" style="width:72px">الوحدة</th>
            <th class="center" style="width:72px">الكمية</th>
            <th class="center" style="width:138px">السعر</th>
            <th class="center" style="width:150px">الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          ${rows || `<tr><td colspan="6" class="center muted" style="padding:16px">لا توجد بنود</td></tr>`}
        </tbody>
      </table>

      <!-- مرتجعات -->
      ${
        allReturnLines.length > 0
          ? `
      <div class="section-heading" style="color:#b91c1c">المرتجعات</div>
      <table>
        <thead class="ret-head">
          <tr>
            <th class="center" style="width:36px">#</th>
            <th>الصنف</th>
            <th class="center" style="width:72px">الوحدة</th>
            <th class="center" style="width:72px">الكمية</th>
            <th class="center" style="width:138px">السعر</th>
            <th class="center" style="width:150px">الإجمالي</th>
          </tr>
        </thead>
        <tbody>${returnRows}</tbody>
      </table>
      <div class="returns-total-line">إجمالي المرتجع: ${escapeHtml(formatCurrency(returnsTotal, settings.currency))}</div>
      `
          : ""
      }

      <!-- الإجماليات -->
      <div class="totals-wrap">
        <div class="totals-box">
          <div class="total-row"><span>إجمالي البنود</span><span class="mono">${escapeHtml(formatCurrency(itemsGross, settings.currency))}</span></div>
          ${discount > 0 ? `<div class="total-row discount-row"><span>خصم</span><span class="mono">- ${escapeHtml(formatCurrency(discount, settings.currency))}</span></div>` : ""}
          ${shippingFee > 0 ? `<div class="total-row"><span>رسوم التوصيل</span><span class="mono">+ ${escapeHtml(formatCurrency(shippingFee, settings.currency))}</span></div>` : ""}
          ${vat ? `<div class="total-row"><span>${vat.mode === "inclusive" ? "ضريبة القيمة المضافة المشمولة" : "ضريبة القيمة المضافة"} (${escapeHtml(String(vat.rate))}٪)</span><span class="mono">${escapeHtml(formatCurrency(vat.amount, settings.currency))}</span></div>` : ""}
          <div class="total-row bold-row"><span>إجمالي الفاتورة</span><span class="mono bold">${escapeHtml(formatCurrency(invoice.total, settings.currency))}</span></div>
          ${
            returnsTotal > 0
              ? `
          <div class="total-row return-deduction"><span>خصم المرتجع</span><span class="mono">- ${escapeHtml(formatCurrency(returnsTotal, settings.currency))}</span></div>
          <div class="total-row bold-row"><span>صافي بعد المرتجع</span><span class="mono bold">${escapeHtml(formatCurrency(Math.max(0, invoice.total - returnsTotal), settings.currency))}</span></div>
          `
              : ""
          }
          ${
            paymentLog.length > 0
              ? paymentLog
                  .map(
                    (e, i) =>
                      `<div class="total-row"><span>دفعة ${i + 1} — ${formatDate(e.date)} — ${escapeHtml(getPaymentLabel(e))}</span><span class="mono paid-highlight">${escapeHtml(formatCurrency(e.amount, settings.currency))}</span></div>`,
                  )
                  .join("")
              : `<div class="total-row"><span>${isSales ? "تم استلام" : "تم سداد"}</span><span class="mono paid-highlight">${escapeHtml(formatCurrency(amountPaid, settings.currency))}</span></div>`
          }
          ${isSales && overpayment > 0 ? `<div class="total-row credit-row"><span>مبلغ دائن مستحق للرد من هذه الفاتورة</span><span class="mono">له ${escapeHtml(formatCurrency(overpayment, settings.currency))}</span></div>` : ""}
          ${paymentLog.length > 0 || overpayment > 0 ? `<div class="total-row bold-row"><span>${isSales ? "إجمالي المسدّد" : "إجمالي ما تم سداده"}</span><span class="mono paid-highlight">${escapeHtml(formatCurrency(totalCollected, settings.currency))}</span></div>` : ""}
          ${
            isSales && customerBalanceTotal !== null && partyName
              ? `<div class="total-row ${
                  customerBalanceTotal < 0
                    ? "credit-row"
                    : customerBalanceTotal > 0
                      ? "deduction-row"
                      : ""
                }"><span>${
                  customerBalanceTotal < 0
                    ? `مبلغ دائن مستحق للرد للعميل (${escapeHtml(partyName)})`
                    : customerBalanceTotal > 0
                      ? `مديونية العميل (${escapeHtml(partyName)})`
                      : `صافي حساب العميل (${escapeHtml(partyName)})`
                }</span><span class="mono">${
                  customerBalanceTotal < 0
                    ? `له ${escapeHtml(formatCurrency(-customerBalanceTotal, settings.currency))}`
                    : customerBalanceTotal > 0
                      ? `عليه ${escapeHtml(formatCurrency(customerBalanceTotal, settings.currency))}`
                      : "الحساب مسوّى"
                }</span></div>`
              : ""
          }
          <div class="total-row final"><span>${isSales ? "المتبقي على العميل" : "المتبقي للمورد"}</span><span class="mono">${escapeHtml(formatCurrency(invoice.remaining, settings.currency))}</span></div>
        </div>
      </div>

      <!-- ملاحظات -->
      ${invoice.notes ? `<div class="notes-box"><strong>ملاحظات: </strong>${escapeHtml(invoice.notes)}</div>` : ""}
    </div>

    <div class="footer-bar">${escapeHtml(settings.invoiceFooter || "شكراً لتعاملكم معنا — يرجى مراجعة الفاتورة قبل الاستلام.")}</div>
    <div class="dev-line">تم التطوير بواسطة شركة هيلبيرز تيكنولوجي | 01118445625 - 01080001249</div>
  </div>
</body>
</html>`;
}

async function openRendererPrintDocument(route, meta, user) {
  const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
  const window = new BrowserWindow({
    show: false, width: 900, height: 1200, title: meta.windowTitle, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false,
      sandbox: true, devTools: isDev, webSecurity: true, allowRunningInsecureContent: false,
      additionalArguments: ["--hw-internal-print"],
    },
  });
  const contents = window.webContents;
  const id = contents.id;
  const target = getRendererRouteUrl(route);
  internalPrintWebContents.set(id, user);
  printDocumentNames.set(id, meta.fileBaseName);
  window.once("closed", () => {
    internalPrintWebContents.delete(id);
    printDocumentNames.delete(id);
    rendererFinancialRevisions.delete(id);
  });
  contents.on("will-navigate", (event, url) => {
    if (url !== target) event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  try {
    await window.loadURL(target);
    await waitForInvoicePrintLayout(contents);
    return window;
  } catch (error) {
    if (!window.isDestroyed()) window.close();
    throw error;
  }
}

async function printRoute(route, user) {
  try {
    const { kind, invoice } = getInvoiceForPrint(route);
    const snap = invoice.printTemplate?.invoice;
    const isNonDefaultSnapshot = Boolean(
      snap && (
        snap.paper !== "A4" ||
        (Array.isArray(snap.fields) && snap.fields.length !== 4) ||
        (Array.isArray(snap.columns) && snap.columns.join(",") !== "product,quantity,price,total")
      ),
    );
    if (kind !== "quotation" && (route.endsWith("/receipt") || isNonDefaultSnapshot || getPrintSettings().printTemplates)) {
      const printWindow = await openRendererPrintDocument(route, getInvoicePrintMeta(route), user);
      printWindow.show();
      printWindow.focus();
      return { ok: true };
    }
  } catch (error) {
    return { ok: false, error: error.message || "print_failed" };
  }
  return new Promise((resolve) => {
    let printWindow = null;
    let resolved = false;
    const finish = (result) => {
      if (!resolved) {
        resolved = true;
        resolve(result);
      }
    };
    try {
      const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
      const meta = getInvoicePrintMeta(route);
      const html = buildInvoicePrintHtml(route, user);
      printWindow = new BrowserWindow({
        width: 900,
        height: 1100,
        show: true,
        autoHideMenuBar: true,
        title: meta.windowTitle,
        icon: getAppIconPath(),
        webPreferences: {
          preload: path.join(__dirname, "print-preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          devTools: isDev,
          webSecurity: true,
          allowRunningInsecureContent: false,
        },
      });
      const webContentsId = printWindow.webContents.id;
      printDocumentNames.set(webContentsId, meta.fileBaseName);
      printWindow.webContents.on("will-navigate", (event) => {
        event.preventDefault();
      });
      printWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      printWindow.on("closed", () => {
        printDocumentNames.delete(webContentsId);
        printWindow = null;
        finish({ ok: false, error: "print_window_closed" });
      });

      printWindow.webContents.once("did-finish-load", () => {
        if (!printWindow || printWindow.isDestroyed()) {
          finish({ ok: false, error: "print_window_closed" });
          return;
        }
        printWindow.show();
        printWindow.focus();
        finish({ ok: true });
      });

      printWindow.webContents.once(
        "did-fail-load",
        (_event, _code, description) => {
          if (printWindow && !printWindow.isDestroyed()) {
            printWindow.close();
          }
          finish({ ok: false, error: description || "did_fail_load" });
        },
      );

      printWindow.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
      );
    } catch (error) {
      if (printWindow && !printWindow.isDestroyed()) {
        printWindow.close();
      }
      finish({
        ok: false,
        error: error instanceof Error ? error.message : "print_failed",
      });
    }
  });
}

function registerIpc() {
  // ── LAN Multi-Terminal IPC Registry & Client-Mode Proxy (ADR 001) ───
  const rawIpcHandle = ipcMain.handle.bind(ipcMain);
  let _lanRevisionGetter = () => 0;
  ipcMain.handle = (channel, handler) => {
    ipcHandlerRegistry.set(channel, handler);
    return rawIpcHandle(channel, async (event, ...args) => {
      if (lanMode === "client" && lanClient && LAN_ALLOWED_CHANNELS.has(channel)) {
        const client = lanClient;
        const result = await client.invoke(channel, args);
        if (client !== lanClient) throw new Error("lan_client_changed");
        if (channel === "storage:get-batch" && result && typeof result === "object") {
          clientStorageCache = { ...result };
        } else if (channel === "storage:set" && result && typeof args[0] === "string") {
          clientStorageCache[args[0]] = String(args[1] ?? "");
        } else if (channel === "storage:set-batch" && result && args[0] && typeof args[0] === "object") {
          if (result.ok !== false) {
            for (const [k, v] of Object.entries(args[0])) {
              clientStorageCache[k] = String(v ?? "");
            }
          }
        } else if (channel === "storage:remove" && result && typeof args[0] === "string") {
          delete clientStorageCache[args[0]];
        } else if (channel === "auth:logout") {
          clientStorageCache = {};
        }
        return result;
      }

      const revBefore = _lanRevisionGetter();
      const result = await handler(event, ...args);
      if (
        lanMode === "host" &&
        lanHostController &&
        (LAN_MUTATING_CHANNELS.has(channel) || _lanRevisionGetter() !== revBefore)
      ) {
        lanHostController.broadcastRevision({ channel, sourceTerminalId: "host" });
      }
      return result;
    });
  };

  // ── SECURITY: Validate storage keys exposed to the renderer ─────────
  const {
    isRendererStorageKey,
    redactStorageRowForExport,
    storageValueForRenderer,
  } = require("./storage-security.cjs");
  const importArchiveNames = new Set(["openingBalances", "openingSettlements", "importReceipts", "installmentSchedules", "cheques"]);

  function ownerExistsInStore() {
    return getUsers().some((user) => user.role === "owner");
  }

  function canReadRendererStorage(event) {
    return (
      !ownerExistsInStore() ||
      Boolean(getSessionUser(event)) ||
      internalPrintWebContents.has(event.sender.id)
    );
  }

  function rendererStorageReader(event) {
    return getSessionUser(event) ?? internalPrintWebContents.get(event.sender.id);
  }

  function canMutateRendererStorage(event, key) {
    if (!ownerExistsInStore()) return false;
    if (!getSession(event)) return false;
    // Operation receipts belong to the inventory transaction. A routine raw
    // renderer write must never remove or replace the evidence of processing.
    if (String(key).startsWith(`${STORE_PREFIX}mobileStockOpReceipts`)) return false;
    return Boolean(describeRendererMutationKey(String(key)));
  }

  let financialRevision = 0;
  _lanRevisionGetter = () => financialRevision;
  ipcMain.handle("storage:adopt-financial-revision", (event, revision) => {
    if (!getSessionUser(event) || revision !== financialRevision) return false;
    rendererFinancialRevisions.set(event.sender.id, revision);
    return true;
  });
  function authorizedRendererRows(event, entries, { canonical = false } = {}) {
    const financialNames = ["products", "customers", "suppliers", "purchaseInvoices", "salesInvoices", "branchStocks", "stockMovements", "cashEntries", "stockTransfers", "stocktakes", "deliveryOrders", "quotations", "auditLogs"];
    if ((rendererFinancialRevisions.get(event.sender.id) ?? 0) !== financialRevision && Object.keys(entries).some(key => financialNames.some(name => key === `${STORE_PREFIX}${name}` || key.startsWith(`${STORE_PREFIX}${name}#`)))) {
      throw new Error("stale_financial_snapshot");
    }
    const user = getSessionUser(event);
    const canonicalEntries = canonical ? entries : rebaseBranchStorage(entries, user, storageGet, writeWholeChunkedRows);
    const deliveryKey = `${STORE_PREFIX}deliveryOrders`;
    if (!canonical && Object.hasOwn(canonicalEntries, deliveryKey) && mayWriteRendererStorageKey(user, deliveryKey)) {
      const { preserveBostaOrders } = require("./bosta-order.cjs");
      canonicalEntries[deliveryKey] = JSON.stringify(preserveBostaOrders(readEffectiveCollection("deliveryOrders"), JSON.parse(canonicalEntries[deliveryKey])));
    }
    const allowed = authorizeStorageBatch(canonicalEntries, {
      user,
      read: storageGet,
      normalize: normalizeRendererStorageValue,
      isFiscallyLocked: (invoiceId) => typeof einvoicingController !== "undefined" && Boolean(einvoicingController?.isFiscallyLocked(invoiceId, "salesInvoice")),
      mayUseSahlPriceTiers: () => isAccountingModuleEnabled("multiSalePrices"),
    });
    require("./financial-payments.cjs").assertPaymentHistory(openDatabase(), allowed, readEffectiveCollection, STORE_PREFIX);
    return allowed;
  }

  function rendererStorageValue(key, value, branchView) {
    const raw = storageValueForRenderer(key, value);
    if (!branchView || key !== `${STORE_PREFIX}settings`) return raw;
    return JSON.stringify({ ...JSON.parse(raw), openingBalance: 0 });
  }

  function committedRowsForRenderer(user, rows) {
    return projectCommittedRows(user, rows, storageGet);
  }

  function productPatchesForRenderer(user, products, branchStockPatches) {
    const branchId = assignedBranchId(user);
    if (!branchId) return products;
    const stocks = new Map(branchStockPatches.filter(row => row.branchId === branchId).map(row => [row.productId, row]));
    return products.map(product => projectProductStock(product, stocks.get(product.id)));
  }

  // isRendererStorageKey, redactStorageRowForExport, storageValueForRenderer
  // imported above from ./storage-security.cjs

  function mergeRendererUsersValue(value) {
    const incoming = JSON.parse(String(value));
    if (!Array.isArray(incoming)) throw new Error("invalid_users_payload");
    const existing = getUsers();
    const existingById = new Map(existing.map((user) => [user.id, user]));
    const existingByUsername = new Map(
      existing.map((user) => [String(user.username).toLowerCase(), user]),
    );
    const normalized = incoming.map((user) => {
      const cleanUsername = normalizeUsername(user?.username);
      if (!cleanUsername) {
        throw new Error("invalid_username");
      }
      const existingUser =
        existingById.get(user?.id) ||
        existingByUsername.get(cleanUsername.toLowerCase());
      const incomingHash = user?.passwordHash;
      const passwordHash =
        incomingHash === REDACTED_PASSWORD_HASH
          ? existingUser?.passwordHash
          : incomingHash;
      if (!isArgonPasswordHash(passwordHash)) {
        throw new Error("invalid_password_hash");
      }
      const userId = existingUser?.id || String(user?.id || "").trim();
      if (!userId || userId.length > 120) throw new Error("invalid_user_id");
      return {
        ...user,
        id: userId,
        name: String(user?.name || cleanUsername).trim(),
        username: cleanUsername,
        passwordHash,
        // Account identity and privilege are main-process invariants. Existing
        // users cannot be re-keyed (which would detach MFA) or promoted by a
        // forged renderer storage write. Only first-run setup creates an owner.
        role: existingUser?.role || "employee",
        createdAt:
          existingUser?.createdAt ||
          user?.createdAt ||
          new Date().toISOString(),
      };
    });

    const ids = new Set();
    const usernames = new Set();
    for (const user of normalized) {
      const usernameKey = user.username.toLowerCase();
      if (ids.has(user.id) || usernames.has(usernameKey))
        throw new Error("duplicate_user_identity");
      ids.add(user.id);
      usernames.add(usernameKey);
    }
    for (const owner of existing.filter((user) => user.role === "owner")) {
      if (!ids.has(owner.id)) throw new Error("owner_cannot_be_removed");
    }
    return JSON.stringify(normalized);
  }

  function normalizeRendererStorageValue(key, value) {
    if (String(key) === `${STORE_PREFIX}users`)
      return mergeRendererUsersValue(value);
    if (String(key) === BRANCHES_STORAGE_KEY)
      return validateBranchStorageValue(value);
    return String(value);
  }

  ipcMain.on("storage:get", (event, key) => {
    // During shutdown the DB is closed; a late synchronous read (fired while the
    // renderer unloads) must not reopen or touch it — answer null instead of
    // throwing an uncaught exception in the main process.
    if (isQuitting) {
      event.returnValue = null;
      return;
    }
    if (lanMode === "client" && lanClient) {
      event.returnValue =
        typeof key === "string" && Object.hasOwn(clientStorageCache, key)
          ? clientStorageCache[key]
          : null;
      return;
    }
    if (!db) {
      event.returnValue = null;
      return;
    }
    if (typeof key !== "string" || !isRendererStorageKey(key) || !describeRendererMutationKey(key) || !canReadRendererStorage(event)) {
      event.returnValue = null;
      return;
    }
    const view = branchStorageView(rendererStorageReader(event), storageGet);
    const name = describeRendererMutationKey(key).name;
    if (importArchiveNames.has(name)) {
      event.returnValue = null;
      return;
    }
    if (view && scopedStorageCollections.has(name)) {
      event.returnValue = view.rows(name)[key] ?? null;
      return;
    }
    const raw = storageGet(String(key));
    event.returnValue = raw === null ? null : rendererStorageValue(key, raw, view);
  });
  ipcMain.handle("storage:set", (event, key, value) => {
    if (!isRendererStorageKey(key) || !canMutateRendererStorage(event, key)) {
      return false;
    }
    try {
      const db = openDatabase();
      const saved = db.transaction(() => {
        const allowed = authorizedRendererRows(event, { [String(key)]: value });
        if (Object.keys(allowed).length === 0) return false;
        assertPendingAccountingIntegrity(allowed);
        const previous = queryProjection.captureChangedEntities(db, allowed);
        for (const [rowKey, normalized] of Object.entries(allowed)) {
          if (!storageSet(rowKey, normalized)) throw new Error("storage_write_failed");
        }
        queryProjection.syncChangedEntities(db, allowed, previous);
        return true;
      }).immediate();
      if (saved && String(key) === `${STORE_PREFIX}users`) cleanupMfaForMissingUsers();
      return saved;
    } catch (error) {
      if (HW_E2E) console.error("[storage:set] rejected:", error?.message || error);
      return false;
    }
  });
  const REMOVABLE_PREF_KEYS = new Set(["sidebarCollapsed", "sidebarOpenGroup", "dashboardCards", "dashboardSections", "whatsNew_lastSeenVersion"]);
  ipcMain.handle("storage:remove", (event, key) => {
    // Only UI preference keys may be removed via storage:remove. Business
    // collections, users, audit logs, and chunks are never removable here.
    const user = getSessionUser(event);
    const info = typeof key === "string" ? describeRendererMutationKey(key) : null;
    if (
      !hasOwnerSession(event) ||
      !user ||
      assignedBranchId(user) ||
      !isRendererStorageKey(key) ||
      !info ||
      info.suffix !== undefined ||
      !REMOVABLE_PREF_KEYS.has(info.name)
    ) {
      return false;
    }
    try {
      return openDatabase().transaction(() => {
        const removed = storageRemove(String(key));
        queryProjection.invalidateChangedEntities(openDatabase(), { [String(key)]: null });
        return removed;
      }).immediate();
    } catch {
      return false;
    }
  });
  ipcMain.handle("storage:clear-prefix", (event, prefix) => {
    if (String(prefix) !== STORE_PREFIX || !hasOwnerSession(event)) {
      return false;
    }
    const cleared = openDatabase().transaction(() => {
      const result = storageClearPrefix(String(prefix));
      // Explicit owner reset/restore replaces canonical business history.
      // Canonical payment logs carry their IDs for replay after restoration.
      openDatabase().exec("DROP TABLE IF EXISTS financial_payment_operations");
      openDatabase().exec("DROP TABLE IF EXISTS financial_payment_intents");
      return result;
    })();
    cleanupMfaForMissingUsers();
    return cleared;
  });

  // ── Batch operations — eliminates per-key sync IPC bottleneck ────────
  // Collections excluded from the startup payload because the renderer does
  // not hold them: the stock ledger is 316,000 records on a five-year shop —
  // more than half of everything crossing this boundary — and is read by two
  // screens, which fetch its chunks individually when they open.
  //
  // Excluding it here is what actually saves the time. Not parsing it in the
  // renderer helps, but the rows still had to be read out of SQLCipher and
  // structure-cloned across IPC before anything could paint.
  const STARTUP_DEFERRED_COLLECTIONS = [
    "customers",
    "salesInvoices",
    "purchaseInvoices",
    "cashEntries",
    "salesReturns",
    "purchaseReturns",
    "quotations",
    "stockMovements",
    "mobileStockOpReceipts",
  ];

  function isDeferredStartupValue(key) {
    return STARTUP_DEFERRED_COLLECTIONS.some((name) => {
      const base = `${STORE_PREFIX}${name}`;
      if (key === base) return true;
      return key.startsWith(`${base}#`) && !key.endsWith("#meta") && !key.endsWith("#order");
    });
  }

  ipcMain.handle("storage:get-batch", (event) => {
    if (!canReadRendererStorage(event)) return {};
    projectionQueriesAvailable();
    rendererFinancialRevisions.set(event.sender.id, financialRevision);
    const handlerStarted = performance.now();
    const queryStarted = performance.now();
    const exclusions = STARTUP_DEFERRED_COLLECTIONS.flatMap((name) => [
      `${STORE_PREFIX}${name}`,
      `${STORE_PREFIX}${name}#%`,
    ]);
    const exclusionSql = STARTUP_DEFERRED_COLLECTIONS.map(
      () => "AND key != ? AND (key NOT LIKE ? OR key LIKE '%#meta' OR key LIKE '%#order')",
    ).join(" ");
    const rows = openDatabase()
      .prepare(`SELECT key, value FROM kv_store WHERE key LIKE ? ${exclusionSql}`)
      .all(`${STORE_PREFIX}%`, ...exclusions);
    phase9Record("storage-batch-sql", queryStarted, { rows: rows.length });
    const buildStarted = performance.now();
    const result = {};
    const view = branchStorageView(rendererStorageReader(event), storageGet);
    let valueBytes = 0;
    for (const row of rows) {
      const info = describeRendererMutationKey(row.key);
      if (!isRendererStorageKey(row.key) || !info || importArchiveNames.has(info.name)) continue;
      if (view && scopedStorageCollections.has(info.name)) continue;
      // The manifest and the tombstone still travel — they are two small rows
      // and the renderer needs them to know the ledger exists and how big it
      // is. Only the chunks holding the records are held back.
      if (isDeferredStartupValue(row.key)) {
        continue;
      }
      result[row.key] = rendererStorageValue(row.key, row.value, view);
      valueBytes += result[row.key].length;
    }
    if (view) {
      for (const name of scopedStorageCollections) {
        if (!STARTUP_DEFERRED_COLLECTIONS.includes(name)) Object.assign(result, view.rows(name));
      }
    }
    phase9Record("storage-batch-build", buildStarted, { rows: Object.keys(result).length, valueBytes });
    phase9Record("storage-batch-handler-total", handlerStarted, { valueBytes });
    return result;
  });

  // Fetches every row of one collection in a single call. Without this the
  // renderer would pull a chunked ledger back one synchronous IPC round-trip
  // per chunk — 633 of them on a five-year shop — which is slower than the
  // startup cost this whole arrangement removes.
  ipcMain.handle("storage:get-collection", (event, name) => {
    if (typeof name !== "string" || !canReadRendererStorage(event)) return {};
    const base = `${STORE_PREFIX}${name}`;
    const info = describeRendererMutationKey(base);
    if (!isRendererStorageKey(base) || !info || info.suffix !== undefined || importArchiveNames.has(info.name)) return {};
    const view = branchStorageView(rendererStorageReader(event), storageGet);
    if (view && scopedStorageCollections.has(name)) return view.rows(name);
    const rows = openDatabase()
      .prepare("SELECT key, value FROM kv_store WHERE key = ? OR key LIKE ?")
      .all(base, `${base}#%`);
    const result = {};
    for (const row of rows) {
      if (!isRendererStorageKey(row.key) || !describeRendererMutationKey(row.key)) continue;
      result[row.key] = rendererStorageValue(row.key, row.value, view);
    }
    return result;
  });

  // Dashboard history is aggregated from the narrow Phase 12 read projection.
  // Unlike the Phase 11 worker, this does not reconstruct multi-hundred-MiB
  // JSON arrays in either Electron process.
  ipcMain.handle("storage:get-dashboard-summary", (event) => {
    const user = getSessionUser(event);
    if (!user) return null;
    if (!projectionQueriesAvailable()) return null;
    const started = performance.now();
    const permissions = {
      branchId: assignedBranchId(user),
      sales: sessionCanViewModule(event, "salesInvoices"),
      purchases: sessionCanViewModule(event, "purchaseInvoices"),
      cash: sessionCanViewModule(event, "cashbox"),
      customers: sessionCanViewModule(event, "customers"),
      suppliers: sessionCanViewModule(event, "suppliers"),
      inventory: sessionCanViewModule(event, "inventory"),
    };
    try {
      const result = queryProjection.dashboard(openDatabase(), permissions);
      phase9Record("dashboard-summary-query", started, {
        ok: true,
        payloadBytes: Buffer.byteLength(JSON.stringify(result)),
        mainRssBytes: process.memoryUsage().rss,
      });
      return result;
    } catch (error) {
      if (HW_E2E) console.error("[dashboard-summary-query]", error);
      return null;
    }
  });

  const QUERY_ENTITY_PERMISSIONS = {
    salesInvoices: "salesInvoices",
    purchaseInvoices: "purchaseInvoices",
    customers: "customers",
    suppliers: "suppliers",
    products: "products",
    salesReturns: "returns",
    purchaseReturns: "returns",
    quotations: "salesInvoices",
    stockMovements: "inventory",
  };
  const canQueryEntity = (event, entity) => {
    const moduleName = QUERY_ENTITY_PERMISSIONS[entity];
    return Boolean(moduleName && sessionCanViewModule(event, moduleName));
  };
  const branchQueryEntities = new Set(["salesInvoices", "purchaseInvoices", "quotations", "salesReturns", "purchaseReturns", "stockMovements"]);
  const cleanQueryInput = (payload) => ({
    page: Number(payload?.page) || 0,
    pageSize: Number(payload?.pageSize) || 30,
    q: String(payload?.q || "").slice(0, 200),
    partyId: String(payload?.partyId || "").slice(0, 160),
    status: String(payload?.status || "").slice(0, 40),
    payment: String(payload?.payment || "").slice(0, 40),
    refundMode: String(payload?.refundMode || "").slice(0, 40),
    type: String(payload?.type || "").slice(0, 40),
    branchId: String(payload?.branchId || "").slice(0, 160),
    from: String(payload?.from || "").slice(0, 40),
    to: String(payload?.to || "").slice(0, 40),
    dueFrom: String(payload?.dueFrom || "").slice(0, 40),
    dueTo: String(payload?.dueTo || "").slice(0, 40),
    minAmount: payload?.minAmount,
    maxAmount: payload?.maxAmount,
    sort: String(payload?.sort || "").slice(0, 40),
    outstanding: Boolean(payload?.outstanding),
    salesNet: payload?.salesNet === true,
    salesMetric: ["total", "received", "remaining", "returns"].includes(payload?.salesMetric) ? payload.salesMetric : "",
  });
  ipcMain.handle("query:page", (event, entity, payload) => {
    const cleanEntity = String(entity || "");
    if (!canQueryEntity(event, cleanEntity)) return { ok: false, error: "not_authorized" };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required" };
    const started = performance.now();
    try {
      const filter = cleanQueryInput(payload);
      const branchId = assignedBranchId(getSessionUser(event));
      if (branchId && branchQueryEntities.has(cleanEntity)) {
        if (filter.branchId && filter.branchId !== branchId) return { ok: false, error: "branch_access_denied" };
        filter.branchId = branchId;
      }
      const result = queryProjection.queryPage(openDatabase(), cleanEntity, filter);
      return { ok: true, ...result, queryMs: Number((performance.now() - started).toFixed(3)), payloadBytes: Buffer.byteLength(JSON.stringify(result)) };
    } catch (error) {
      if (HW_E2E) console.error("[query:page]", error);
      return { ok: false, error: "query_failed" };
    }
  });
  ipcMain.handle("query:detail", (event, entity, id) => {
    const cleanEntity = String(entity || "");
    const cleanId = String(id || "").slice(0, 200);
    if (!cleanId || !canQueryEntity(event, cleanEntity)) return { ok: false, error: "not_authorized" };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required" };
    const started = performance.now();
    try {
      const db = openDatabase();
      const row = queryProjection.recordDetail(db, cleanEntity, cleanId);
      const user = getSessionUser(event);
      if (row && assignedBranchId(user) && branchQueryEntities.has(cleanEntity)) {
        if (cleanEntity === "stockMovements") {
          if (!branchStorageView(user, storageGet).visible(cleanEntity, row)) {
            return { ok: false, error: "branch_access_denied" };
          }
        } else {
          const originalEntity = cleanEntity === "salesReturns" ? "salesInvoices"
            : cleanEntity === "purchaseReturns" ? "purchaseInvoices" : undefined;
          const original = originalEntity ? queryProjection.recordDetail(db, originalEntity, row.originalInvoiceId) : row;
          if (!branchAccessAllowed(user, original?.branchId)) return { ok: false, error: "branch_access_denied" };
        }
      }
      const visibleRow = row && cleanEntity === "products" && assignedBranchId(user)
        ? projectProductStock(row, readBranchStockRow(assignedBranchId(user), cleanId)) : row;
      return { ok: true, row: visibleRow, queryMs: Number((performance.now() - started).toFixed(3)), payloadBytes: visibleRow ? Buffer.byteLength(JSON.stringify(visibleRow)) : 0 };
    } catch (error) {
      if (HW_E2E) console.error("[query:detail]", error);
      return { ok: false, error: "query_failed" };
    }
  });
  ipcMain.handle("query:global-search", (event, payload) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required", rows: [] };
    const started = performance.now();
    const permissions = {
      products: sessionCanViewModule(event, "products"),
      customers: sessionCanViewModule(event, "customers"),
      suppliers: sessionCanViewModule(event, "suppliers"),
      salesInvoices: sessionCanViewModule(event, "salesInvoices"),
      purchaseInvoices: sessionCanViewModule(event, "purchaseInvoices"),
      quotations: sessionCanViewModule(event, "salesInvoices") && isPaidPrintFeatureEnabled("quotations", getPrintSettings()),
    };
    try {
      const rows = queryProjection.search(openDatabase(), {
        q: String(payload?.q || "").slice(0, 200), limit: 30, branchId: assignedBranchId(user),
      }, permissions);
      return { ok: true, rows, queryMs: Number((performance.now() - started).toFixed(3)), payloadBytes: Buffer.byteLength(JSON.stringify(rows)) };
    } catch (error) {
      if (HW_E2E) console.error("[query:global-search]", error);
      return { ok: false, error: "query_failed", rows: [] };
    }
  });
  ipcMain.handle("query:statement", (event, kind, partyId, payload) => {
    const cleanKind = kind === "supplier" ? "supplier" : "customer";
    const moduleName = cleanKind === "customer" ? "salesInvoices" : "purchaseInvoices";
    if (!sessionCanViewModule(event, moduleName)) return { ok: false, error: "not_authorized" };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required" };
    const started = performance.now();
    try {
      const filter = cleanQueryInput(payload);
      const branchId = assignedBranchId(getSessionUser(event));
      if (branchId && filter.branchId && filter.branchId !== branchId) return { ok: false, error: "branch_access_denied" };
      const result = queryProjection.statement(openDatabase(), cleanKind, String(partyId || "").slice(0, 160), {
        ...filter, branchId: branchId || filter.branchId,
      });
      return { ok: true, ...result, queryMs: Number((performance.now() - started).toFixed(3)), payloadBytes: Buffer.byteLength(JSON.stringify(result)) };
    } catch (error) {
      if (HW_E2E) console.error("[query:statement]", error);
      return { ok: false, error: "query_failed" };
    }
  });
  ipcMain.handle("query:dues-parties", (event, payload) => {
    const kind=payload?.kind==="all"?"all":payload?.kind==="supplier"?"supplier":"customer";
    const canSales=sessionCanViewModule(event,"salesInvoices");const canPurchases=sessionCanViewModule(event,"purchaseInvoices");
    if((kind==="customer"&&!canSales)||(kind==="supplier"&&!canPurchases)||(kind==="all"&&(!canSales||!canPurchases)))return {ok:false,error:"not_authorized"};
    if(!projectionQueriesAvailable())return {ok:false,error:"projection_upgrade_required"};
    try{return {ok:true,...queryProjection.duesParties(openDatabase(),{kind,q:String(payload?.q||"").slice(0,200),direction:String(payload?.direction||""),page:payload?.page,pageSize:payload?.pageSize,branchId:assignedBranchId(getSessionUser(event))})};}
    catch(error){if(HW_E2E)console.error("[query:dues-parties]",error);return {ok:false,error:"query_failed"};}
  });
  ipcMain.handle("query:catalog-search", (event, entity, payload) => {
    const cleanEntity = String(entity || "");
    if (!canQueryEntity(event, cleanEntity)) return { ok: false, error: "not_authorized", rows: [] };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required", rows: [] };
    const started = performance.now();
    try {
      const rows = queryProjection.catalogSearch(openDatabase(), cleanEntity, {
        q: String(payload?.q || "").slice(0, 200),
        limit: Number(payload?.limit) || 20,
        branchId: assignedBranchId(getSessionUser(event)),
      });
      return { ok: true, rows, queryMs: Number((performance.now() - started).toFixed(3)), payloadBytes: Buffer.byteLength(JSON.stringify(rows)) };
    } catch (error) {
      if (HW_E2E) console.error("[query:catalog-search]", error);
      return { ok: false, error: "query_failed", rows: [] };
    }
  });
  ipcMain.handle("query:catalog-detail", (event, entity, id) => {
    const cleanEntity = String(entity || "");
    const cleanId = String(id || "").slice(0, 200);
    if (!cleanId || !canQueryEntity(event, cleanEntity)) return { ok: false, error: "not_authorized" };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required" };
    const started = performance.now();
    try {
      const branchId = assignedBranchId(getSessionUser(event));
      const detail = queryProjection.catalogDetail(openDatabase(), cleanEntity, cleanId, branchId);
      const row = detail && branchId && cleanEntity === "products" ? projectProductStock(detail, readBranchStockRow(branchId, cleanId)) : detail;
      return { ok: true, row, queryMs: Number((performance.now() - started).toFixed(3)), payloadBytes: row ? Buffer.byteLength(JSON.stringify(row)) : 0 };
    } catch (error) {
      if (HW_E2E) console.error("[query:catalog-detail]", error);
      return { ok: false, error: "query_failed" };
    }
  });
  ipcMain.handle("query:branch-stock-detail", (event, branchId, productId) => {
    if (!sessionCanViewModule(event, "products")) return { ok: false, error: "not_authorized" };
    const cleanBranchId = String(branchId || "").slice(0, 200);
    const cleanProductId = String(productId || "").slice(0, 200);
    if (!cleanBranchId || !cleanProductId) return { ok: false, error: "invalid_query" };
    if (!branchAccessAllowed(getSessionUser(event), cleanBranchId)) return { ok: false, error: "branch_access_denied" };
    try {
      return { ok: true, row: readBranchStockRow(cleanBranchId, cleanProductId) };
    } catch (error) {
      if (HW_E2E) console.error("[query:branch-stock-detail]", error);
      return { ok: false, error: "query_failed" };
    }
  });

  // Kept as a directly comparable profiler during Phase 11; not exposed by
  // preload. Production dashboard traffic uses the worker-backed handler.
  ipcMain.handle("storage:get-dashboard-summary-sync-profile", (event) => {
    if (!canReadRendererStorage(event) || assignedBranchId(getSessionUser(event))) return null;
    const canSales = sessionCanViewModule(event, "salesInvoices");
    const canPurchases = sessionCanViewModule(event, "purchaseInvoices");
    const canCash = sessionCanViewModule(event, "cashbox");
    const canCustomers = sessionCanViewModule(event, "customers");
    const canSuppliers = sessionCanViewModule(event, "suppliers");
    const started = performance.now();
    const sales = canSales || canCustomers
      ? readJsonKey(`${STORE_PREFIX}salesInvoices`, []) : [];
    const purchases = canPurchases || canSuppliers
      ? readJsonKey(`${STORE_PREFIX}purchaseInvoices`, []) : [];
    const returns = canSales ? readJsonKey(`${STORE_PREFIX}salesReturns`, []) : [];
    const cash = canCash ? readJsonKey(`${STORE_PREFIX}cashEntries`, []) : [];
    const products = readJsonKey(`${STORE_PREFIX}products`, []);
    const settings = readJsonKey(`${STORE_PREFIX}settings`, {});
    const now = new Date();
    const dateKey = (date) => String(date || "").slice(0, 10);
    const localDate = (date) => {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };
    const today = localDate(now);
    const monthStart = `${today.slice(0, 7)}-01`;
    const cutoffDate = new Date(now);
    cutoffDate.setDate(cutoffDate.getDate() - 90);
    const cutoff = localDate(cutoffDate);
    const validSales = sales.filter((invoice) => !invoice.cancelled);
    const invoiceById = new Map(sales.map((invoice) => [invoice.id, invoice]));
    const validReturns = returns.filter((item) => !invoiceById.get(item.originalInvoiceId)?.cancelled);
    const todayGross = validSales.filter((invoice) => dateKey(invoice.date) === today)
      .reduce((sum, invoice) => sum + Number(invoice.total || 0), 0);
    const todayReturns = validReturns.filter((item) => dateKey(item.date) === today)
      .reduce((sum, item) => sum + Number(item.total || 0), 0);
    const monthlyInvoices = validSales.filter((invoice) => dateKey(invoice.date) >= monthStart);
    const monthlyReturns = validReturns.filter((item) => dateKey(item.date) >= monthStart);
    const productById = new Map(products.map((product) => [product.id, product]));
    let grossProfitMonth = 0;
    for (const invoice of monthlyInvoices) {
      grossProfitMonth -= Number(invoice.discount || 0);
      for (const line of invoice.lines || []) {
        const product = productById.get(line.productId);
        grossProfitMonth += Number(line.subtotal || 0) - Number(line.costPrice ?? product?.avgCost ?? product?.purchasePrice ?? 0) * Number(line.quantity || 0);
      }
    }
    for (const item of monthlyReturns) {
      const original = invoiceById.get(item.originalInvoiceId);
      for (const line of item.lines || []) {
        const source = original?.lines?.find((entry) => entry.id === line.sourceLineId)
          || original?.lines?.find((entry) => entry.productId === line.productId);
        const product = productById.get(line.productId);
        grossProfitMonth -= Number(line.subtotal || 0) - Number(source?.costPrice ?? product?.avgCost ?? product?.purchasePrice ?? 0) * Number(line.quantity || 0);
      }
    }
    const soldRecently = new Set();
    const top = new Map();
    for (const invoice of validSales) {
      if (dateKey(invoice.date) < cutoff) continue;
      for (const line of invoice.lines || []) {
        soldRecently.add(line.productId);
        const row = top.get(line.productId) || { name: line.productName, revenue: 0, qty: 0 };
        row.revenue += Number(line.subtotal || 0);
        row.qty += Number(line.quantity || 0);
        top.set(line.productId, row);
      }
    }
    for (const item of validReturns) {
      if (dateKey(item.date) < cutoff) continue;
      for (const line of item.lines || []) {
        const row = top.get(line.productId) || { name: line.productName, revenue: 0, qty: 0 };
        row.revenue -= Number(line.subtotal || 0);
        row.qty -= Number(line.quantity || 0);
        top.set(line.productId, row);
      }
    }
    const activeProducts = products.filter((product) => !product.archived);
    const deadStockValue = activeProducts
      .filter((product) => Number(product.quantity || 0) > 0 && !soldRecently.has(product.id))
      .reduce((sum, product) => sum + Number(product.quantity || 0) * Number(product.avgCost ?? product.purchasePrice ?? 0), 0);
    const partyObligations = (invoices, partyKey) => {
      const balances = new Map();
      for (const invoice of invoices) {
        const party = invoice[partyKey];
        balances.set(party, (balances.get(party) || 0) + Number(invoice.remaining || 0) - Number(invoice.overpayment || 0));
      }
      return [...balances.values()].reduce((sum, balance) => sum + Math.max(0, balance), 0);
    };
    const receivables = partyObligations(sales.filter((invoice) => !invoice.cancelled && !invoice.collectOnDelivery), "customerId");
    const payables = partyObligations(purchases, "supplierId");
    const account = validSales.filter((invoice) => Number(invoice.remaining || 0) > 0);
    const overdue = account.filter((invoice) => invoice.paymentDueDate && dateKey(invoice.paymentDueDate) < today)
      .sort((left, right) => String(left.paymentDueDate).localeCompare(String(right.paymentDueDate)));
    const chartData = [];
    for (let offset = 13; offset >= 0; offset -= 1) {
      const day = new Date(now);
      day.setDate(day.getDate() - offset);
      const iso = localDate(day);
      chartData.push({
        date: iso.slice(5),
        sales: canSales ? validSales.filter((row) => dateKey(row.date) === iso).reduce((sum, row) => sum + Number(row.total || 0), 0)
          - validReturns.filter((row) => dateKey(row.date) === iso).reduce((sum, row) => sum + Number(row.total || 0), 0) : 0,
        purchases: canPurchases ? purchases.filter((row) => dateKey(row.date) === iso).reduce((sum, row) => sum + Number(row.total || 0), 0) : 0,
      });
    }
    const recentActivity = [
      ...validSales.slice(0, 6).map((row) => ({ id: row.id, title: `بيع قطع · ${row.invoiceNumber}`, sub: [row.customerName, row.vehicleLabel, row.branchName].filter(Boolean).join(" · "), amount: row.total, date: row.date, tone: "green", to: `/sales/${row.id}` })),
      ...purchases.slice(0, 4).map((row) => ({ id: row.id, title: `توريد قطع · ${row.invoiceNumber}`, sub: `${row.supplierName} · ${(row.lines || []).length} بند`, amount: row.total, date: row.date, tone: "blue", to: `/purchases/${row.id}` })),
    ].sort((left, right) => String(right.date).localeCompare(String(left.date))).slice(0, 8);
    const result = {
      stats: {
        todaySales: canSales ? todayGross - todayReturns : 0,
        monthlySales: canSales ? monthlyInvoices.reduce((sum, row) => sum + Number(row.total || 0), 0) - monthlyReturns.reduce((sum, row) => sum + Number(row.total || 0), 0) : 0,
        grossProfitMonth: canSales ? grossProfitMonth : 0,
        deadStockValue,
        receivables: canCustomers ? receivables : 0,
        payables: canSuppliers ? payables : 0,
        cashBalance: canCash ? moneySum([Number(settings.openingBalance || 0), ...cash.map((row) => Number(row.amount || 0))]) : 0,
      },
      accounts: { total: account.reduce((sum, row) => sum + Number(row.remaining || 0), 0), count: account.length, overdueCount: overdue.length, overdueTotal: overdue.reduce((sum, row) => sum + Number(row.remaining || 0), 0), overdue: overdue.slice(0, 8) },
      chartData,
      topProductsByStock: activeProducts.filter((product) => Number(product.quantity || 0) > 0 && !soldRecently.has(product.id)).sort((left, right) => Number(right.quantity || 0) * Number(right.avgCost ?? right.purchasePrice ?? 0) - Number(left.quantity || 0) * Number(left.avgCost ?? left.purchasePrice ?? 0)).slice(0, 5).map((product) => ({ name: product.name, qty: Number(product.quantity || 0) * Number(product.avgCost ?? product.purchasePrice ?? 0) })),
      topSellingProducts: [...top.values()].filter((row) => row.revenue > 0).sort((left, right) => right.revenue - left.revenue).slice(0, 5).map((row) => ({ name: row.name, revenue: row.revenue })),
      recentActivity,
    };
    phase9Record("dashboard-summary", started, { payloadBytes: Buffer.byteLength(JSON.stringify(result)) });
    return result;
  });

  const FINANCIAL_MUTATION_KIND = "financial-mutation";
  function financialMutationDocument(receipt, user) {
    const document = readEffectiveCollection(receipt.entity).find(row => row.id === receipt.documentId);
    const view = branchStorageView(user, storageGet);
    if (document && view && !view.visible(receipt.entity, document)) throw new Error("branch_access_denied");
    return document;
  }
  ipcMain.handle("storage:set-batch", (event, entries, mutation) => {
    if (!entries || typeof entries !== "object") return false;
    try {
      const db = openDatabase();
      let usersWereUpdated = false;
      let trialGate = null;
      const saved = db.transaction(() => {
        let operation, receipt, mutationUser;
        if (mutation !== undefined) {
          mutationUser = getSessionUser(event);
          const { operationId, entity, documentId } = mutation ?? {};
          if (!mutationUser || typeof operationId !== "string" || typeof documentId !== "string" ||
              !["salesInvoices", "purchaseInvoices", "salesReturns", "purchaseReturns", "cashEntries"].includes(entity)) return false;
          operation = invoiceOperation(db, FINANCIAL_MUTATION_KIND, mutationUser.id, {
            operationId, invoice: { entity, documentId, entries },
          });
          const recovered = operation.read();
          if (recovered) {
            financialMutationDocument(recovered, mutationUser);
            return true;
          }
        }
        const allowed = authorizedRendererRows(event, entries);
        trialGate = getTrialRuntime().enforceBatchQuotas(allowed, readEffectiveCollection, STORE_PREFIX);
        if (!trialGate.allowed) {
          throw new Error(trialGate.code || "TRIAL_QUOTA_EXCEEDED");
        }
        assertPendingAccountingIntegrity(allowed);
        const batchActor = mutationUser || getSessionUser(event);
        const prevCashEntries = readEffectiveCollection("cashEntries");
        const nextCashEntries = readEffectiveCollection("cashEntries", allowed);
        const prevCashIds = new Set(prevCashEntries.map((row) => row.id));
        const addedCashEntries = nextCashEntries.filter((row) => !prevCashIds.has(row.id));
        const prevAudits = readEffectiveCollection("auditLogs");
        const nextAudits = readEffectiveCollection("auditLogs", allowed);
        for (const doc of addedCashEntries) {
          const isManualCash = doc.type === "manual-add" || doc.type === "manual-remove" || (doc.type === "adjustment" && !doc.referenceId);
          if (!isManualCash) continue;
          const action = doc.type === "manual-add" && doc.amount > 0 ? "cash_manual_add"
            : doc.type === "manual-remove" && doc.amount < 0 ? "cash_manual_remove"
            : doc.type === "adjustment" && !doc.referenceId
              ? doc.amount >= 0 ? "cash_manual_add" : "cash_manual_remove"
              : undefined;
          const alreadyAudited = prevAudits.some((row) => row.cashEntryId === doc.id);
          const matchingAudits = nextAudits.filter((row) => row.cashEntryId === doc.id);
          if (!batchActor || alreadyAudited || !action || matchingAudits.length !== 1 ||
              matchingAudits[0].action !== action || matchingAudits[0].entityLabel !== doc.description ||
              matchingAudits[0].details !== `المبلغ ${Math.abs(doc.amount)}` ||
              matchingAudits[0].userId !== batchActor.id || doc.createdByUserId !== batchActor.id) {
            throw new Error("invalid_manual_cash_audit");
          }
          requireBranchAccess(batchActor, doc.branchId);
        }

        const prevSalesReturns = readEffectiveCollection("salesReturns");
        const nextSalesReturns = readEffectiveCollection("salesReturns", allowed);
        const prevReturnIds = new Set(prevSalesReturns.map((row) => row.id));
        const addedSalesReturns = nextSalesReturns.filter((row) => !prevReturnIds.has(row.id));
        const prevSalesInvoices = readEffectiveCollection("salesInvoices");
        const nextSalesInvoices = readEffectiveCollection("salesInvoices", allowed);
        let schedulesForSync = null;
        let schedulesModified = false;
        const loadSchedulesForSync = () => {
          if (!schedulesForSync) schedulesForSync = readEffectiveCollection("installmentSchedules");
          return schedulesForSync;
        };
        for (const retDoc of addedSalesReturns) {
          const original = prevSalesInvoices.find((row) => row.id === retDoc.originalInvoiceId);
          const settled = nextSalesInvoices.find((row) => row.id === retDoc.originalInvoiceId);
          if (batchActor && assignedBranchId(batchActor)) {
            requireBranchAccess(batchActor, original?.branchId);
          }
          require("./sales-return-settlement.cjs").validateSalesReturnSettlement({
            original, settled, returned: retDoc, previousReturns: prevSalesReturns,
            cashEntries: prevCashEntries,
            postedEntries: nextCashEntries,
          });
          // ADR 002: keep linked installment schedule synchronized with settled remaining debt
          const schedules = loadSchedulesForSync();
          const schedIdx = schedules.findIndex((item) => item.invoiceId === retDoc.originalInvoiceId);
          if (schedIdx !== -1 && settled) {
            const { applyReturnToSchedule } = require("./installments-cheques.cjs");
            const { schedule: nextSchedule, reduced } = applyReturnToSchedule(schedules[schedIdx], {
              returnId: retDoc.id,
              newInvoiceRemaining: settled.remaining,
              actorId: batchActor?.id || "",
              at: new Date().toISOString(),
            });
            if (reduced > 0) {
              schedulesForSync = schedules.map((item, idx) => (idx === schedIdx ? nextSchedule : item));
              schedulesModified = true;
            }
          }
        }

        // ADR 002: synchronize installment schedules & guard cleared cheques when salesInvoices are cancelled
        const prevSalesById = new Map(prevSalesInvoices.map((row) => [row.id, row]));
        const newlyCancelledSales = nextSalesInvoices.filter((row) => {
          const prev = prevSalesById.get(row.id);
          return prev && !prev.cancelled && row.cancelled;
        });
        if (newlyCancelledSales.length > 0) {
          const allCheques = readEffectiveCollection("cheques");
          const schedules = loadSchedulesForSync();
          for (const cancelledInv of newlyCancelledSales) {
            if (allCheques.some((c) => c.invoiceId === cancelledInv.id && c.status === "cleared")) {
              throw new Error("invoice_has_cleared_cheque");
            }
            const schedIdx = schedules.findIndex((item) => item.invoiceId === cancelledInv.id);
            if (schedIdx !== -1) {
              const { applyReturnToSchedule } = require("./installments-cheques.cjs");
              const { schedule: nextSchedule, reduced } = applyReturnToSchedule(schedules[schedIdx], {
                returnId: `cancel:${cancelledInv.id}`,
                newInvoiceRemaining: 0,
                actorId: batchActor?.id || "",
                at: new Date().toISOString(),
              });
              if (reduced > 0) {
                schedulesForSync = schedules.map((item, idx) => (idx === schedIdx ? nextSchedule : item));
                schedulesModified = true;
              }
            }
          }
        }
        if (schedulesModified && schedulesForSync) {
          getStmtSet().run(`${STORE_PREFIX}installmentSchedules`, JSON.stringify(schedulesForSync), new Date().toISOString());
        }

        if (operation) {
          const { entity, documentId } = mutation;
          const document = readEffectiveCollection(entity, allowed).find(row => row.id === documentId);
          if (!document) return false;
          if (entity === "cashEntries") {
            if (prevCashIds.has(documentId)) throw new Error("invalid_manual_cash_audit");
          } else if (assignedBranchId(mutationUser)) {
            const invoiceEntity = entity.startsWith("sales") ? "salesInvoices" : "purchaseInvoices";
            const original = readEffectiveCollection(invoiceEntity).find(row => row.id === (document.originalInvoiceId || documentId));
            requireBranchAccess(mutationUser, original?.branchId);
            if (entity === invoiceEntity) requireBranchAccess(mutationUser, document.branchId);
          }
          if (entity === "salesReturns" && prevReturnIds.has(documentId)) {
            throw new Error("sales_return_already_recorded");
          }
          receipt = { entity, documentId };
        }
        const previousProjectionRows = queryProjection.captureChangedEntities(db, allowed);
        for (const [key, value] of Object.entries(allowed)) {
          getStmtSet().run(String(key), value, new Date().toISOString());
          if (String(key) === `${STORE_PREFIX}users`) usersWereUpdated = true;
        }
        queryProjection.syncChangedEntities(db, allowed, previousProjectionRows);
        operation?.record(receipt);
        return true;
      }).immediate();
      if (saved) trialGate?.onCommitted?.();
      if (usersWereUpdated) cleanupMfaForMissingUsers();
      return saved;
    } catch (error) {
      if (HW_E2E) console.error("[storage:set-batch] rejected:", error?.message || error);
      return false;
    }
  });

  ipcMain.handle("storage:financial-mutation-receipt", (event, operationId) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false };
    try {
      const db = openDatabase();
      const receipt = recoverInvoiceOperation(db, FINANCIAL_MUTATION_KIND, user.id, operationId);
      if (!receipt) return { ok: true };
      const document = financialMutationDocument(receipt, user);
      return { ok: true, document: document ?? null };
    } catch (error) {
      if (HW_E2E) console.error("[storage:financial-mutation-receipt]", error.message);
      return { ok: false };
    }
  });

  // A completed sale is one durable business operation. The renderer prepares
  // the physical rows for the invoice, stock, cash, audit, branch/shipping and
  // stock-ledger collections; this handler validates that narrow write set and
  // commits every row in one SQLCipher transaction before the UI reports
  // success. Throwing anywhere inside better-sqlite3's transaction rolls the
  // whole operation back.
  const SALE_COMMIT_PREFIXES = [
    `${STORE_PREFIX}salesInvoices`,
    `${STORE_PREFIX}products`,
    `${STORE_PREFIX}cashEntries`,
    `${STORE_PREFIX}auditLogs`,
    `${STORE_PREFIX}stockMovements`,
    `${STORE_PREFIX}branchStocks`,
    `${STORE_PREFIX}deliveryOrders`,
    `${STORE_PREFIX}quotations`,
  ];

  const { invoiceOperation, recoverInvoiceOperation, durableOperation } = require("./invoice-operations.cjs");
  function replayInvoiceCreate(kind, db, invoice, user) {
    const entity = kind === "sale" ? "salesInvoices" : "purchaseInvoices";
    queryProjection.ensureEntity(db, entity);
    const current = queryProjection.recordDetail(db, entity, invoice.id);
    if (!current) {
      return { ok: false, error: "invoice_receipt_unavailable" };
    }
    requireBranchAccess(user, current.branchId);
    requireBranchAccess(user, invoice.branchId);
    return { ok: true, invoice, replayed: true, revision: financialRevision };
  }
  function recoverInvoiceCreate(event, kind, operationId) {
    const db = openDatabase();
    const user = getSessionUser(event);
    const invoice = recoverInvoiceOperation(db, kind, user.id, operationId);
    return invoice ? replayInvoiceCreate(kind, db, invoice, user) : { ok: false, error: "invoice_operation_not_found" };
  }
  function postingShift(user, branchId, requestedId) {
    return selectPostingShift(readEffectiveCollection("shifts"), user, branchId, requestedId);
  }

  ipcMain.handle("purchases:create", (event, command) => {
    if (!sessionCanMutateModule(event, "purchaseInvoices", "add")) return { ok: false, error: "not_authorized" };
    try {
      if (command?.recoverOperationId !== undefined) return recoverInvoiceCreate(event, "purchase", command.recoverOperationId);
      const input = command?.invoice;
      if (!input || !Array.isArray(input.lines) || !input.lines.length || input.lines.length > 500) throw new Error("invalid_purchase");
      assertMoney(command);
      if (!Number.isFinite(input.total) || input.total < 0 || !Number.isFinite(input.amountPaid) || input.amountPaid < 0) throw new Error("invalid_purchase_money");
      const db = openDatabase(), user = getSessionUser(event);
      const operation = invoiceOperation(db, "purchase", user.id, command);
      const previousReceipt = operation?.read();
      if (previousReceipt) return replayInvoiceCreate("purchase", db, previousReceipt, user);
      const createdAt = new Date().toISOString(), rows = {};
      let invoice, productPatches, branchStockPatches, movements, cashEntries, auditEntries;
      // Test hooks are disabled outside the isolated hardening runtime.
      const checkpoint = (stage) => {
        if (!HW_E2E) return;
        if (command.failureStage === stage || process.env.PARTFLOW_FIN02_FAIL_STAGE === stage) throw new Error(`Injected purchase failure: ${stage}`);
        if (process.env.PARTFLOW_FIN02_KILL_STAGE === stage) {
          if (process.env.PARTFLOW_FIN02_MARKER) fs.writeFileSync(process.env.PARTFLOW_FIN02_MARKER, stage);
          // Parent harness terminates this Electron process at the exact boundary.
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
          throw new Error("termination_hook_timeout");
        }
      };
      db.transaction(() => {
        checkpoint("before_purchase_persistence");
        try { queryProjection.ensureEntity(db, "products"); } catch { queryProjection.rebuildEntity(db, "products"); }
        const supplier = readJsonKey(`${STORE_PREFIX}suppliers`, []).find(row => row.id === input.supplierId && !row.archived);
        if (!supplier) throw new Error("supplier_not_found");
        const existing = readJsonKey(`${STORE_PREFIX}purchaseInvoices`, []);
        const id = String(command.invoiceId || `pur_${crypto.randomUUID()}`);
        if (existing.some(row => row.id === id)) throw new Error("duplicate_purchase");
        const products = new Map();
        const units = require("./inventory-units.cjs");
        const lines = input.lines.map(raw => {
          if (!Number.isFinite(raw.quantity) || raw.quantity <= 0 || !Number.isFinite(raw.price) || raw.price < 0) throw new Error("invalid_purchase_line");
          const product = products.get(raw.productId) || queryProjection.catalogDetail(db, "products", raw.productId);
          if (!product || product.archived) throw new Error("product_not_found");
          products.set(product.id, product);
          return { ...raw, ...units.captureLineUnit(product, raw), productName: product.name, subtotal: moneyMultiply(raw.quantity, raw.price) };
        });
        const total = moneySum(lines.map((line) => line.subtotal));
        if (!Number.isFinite(total) || Math.abs(total - input.total) > 0.01) throw new Error("invalid_total");
        const paid = Math.min(input.amountPaid, total), remaining = Math.max(0, moneySubtract(total, paid));
        const branches = readJsonKey(`${STORE_PREFIX}branches`, []).filter(row => row.active !== false);
        const branchId = input.branchId || user.branchId || branches.find(row => row.isMain)?.id || branches[0]?.id;
        if (branchId && !branches.some(row => row.id === branchId)) throw new Error("branch_not_found");
        requireBranchAccess(user, branchId);
        const printSettings = readJsonKey(`${STORE_PREFIX}settings`, {});
        const printTemplate = require("./print-template.cjs").snapshotPrintTemplates(printSettings);
        invoice = { ...input, printTemplate, branchId, id, lines, total, supplierName: supplier.name, amountPaid: paid, remaining,
          overpayment: Math.max(0, moneySubtract(input.amountPaid, total)) || undefined,
          status: total <= 0 ? "paid" : paid <= 0 ? "unpaid" : paid >= total ? "paid" : "partial", createdAt };
        assertMoney(invoice);
        appendChunkedRows("purchaseInvoices", [invoice], rows);
        const write = names => {
          for (const [key, value] of Object.entries(rows)) if (names.some(name => key === `${STORE_PREFIX}${name}` || key.startsWith(`${STORE_PREFIX}${name}#`))) getStmtSet().run(key, value, createdAt);
        };
        const previous = queryProjection.captureChangedEntities(db, rows);
        write(["purchaseInvoices"]);
        checkpoint("after_purchase_invoice");
        // Lines are embedded canonical invoice records and share that SQL write.
        checkpoint("after_purchase_lines");
        const added = new Map();
        for (const [id, product] of products) {
          const matching = lines.filter(line => line.productId === id);
          const { product: received, receiptUnits } = units.receivePurchaseLines(product, matching);
          const expiry = matching.findLast(line => line.expiryDate)?.expiryDate;
          products.set(id, { ...received, ...(expiry && product.hasExpiry ? { expiryDate: expiry } : {}) });
          added.set(id, receiptUnits);
        }
        assertMoney([...products.values()]);
        updateCatalogProducts(products, rows);
        branchStockPatches = [];
        if (branchId) {
          const stock = readJsonKey(`${STORE_PREFIX}branchStocks`, []);
          for (const [productId, receiptUnits] of added) {
            const index = stock.findIndex(row => row.branchId === branchId && row.productId === productId);
            const before = index >= 0 ? stock[index] : { id: `bst_${crypto.randomUUID()}`, branchId, productId, quantity: 0 };
            const patch = { ...units.changeStockBaseUnits(products.get(productId), before, receiptUnits), updatedAt: createdAt };
            if (index >= 0) stock[index] = patch; else stock.push(patch);
            branchStockPatches.push(patch);
          }
          writeWholeChunkedRows("branchStocks", stock, rows);
        }
        movements = lines.map(line => ({ id: `mov_p_${crypto.randomUUID()}`, productId: line.productId, productName: line.productName, type: "purchase", quantity: line.quantity, unit: line.unitConversion ? line.unit : undefined, unitConversion: line.unitConversion, isRetailUnit: line.isRetailUnit, piecesPerUnit: products.get(line.productId)?.piecesPerUnit, reason: `Purchase ${input.invoiceNumber}`, referenceId: id, referenceType: "purchase", branchId, date: input.date }));
        appendChunkedRows("stockMovements", movements, rows);
        Object.assign(previous, queryProjection.captureChangedEntities(db, Object.fromEntries(Object.entries(rows).filter(([key]) => !key.includes("purchaseInvoices")))));
        write(["products"]);
        checkpoint("during_stock");
        write(["branchStocks", "stockMovements"]);
        checkpoint("after_stock");
        checkpoint("before_cash");
        const shiftId = postingShift(user, branchId);
        cashEntries = input.amountPaid > 0 ? [{ id: `cash_p_${crypto.randomUUID()}`, type: "purchase-payment", amount: -input.amountPaid, description: `Purchase ${input.invoiceNumber} ? ${supplier.name}`, referenceId: id, date: input.date, createdByUserId: user.id, shiftId, createdAt }] : [];
        if (cashEntries.length) appendChunkedRows("cashEntries", cashEntries, rows);
        const cashPrevious = queryProjection.captureChangedEntities(db, Object.fromEntries(Object.entries(rows).filter(([key]) => key.includes("cashEntries"))));
        Object.assign(previous, cashPrevious);
        assertPendingAccountingIntegrity(rows);
        write(["cashEntries"]);
        checkpoint("after_cash");
        checkpoint("before_supplier_balance");
        // Supplier balance and dues derive from invoice remaining minus credit.
        auditEntries = [{ id: `audit_${crypto.randomUUID()}`, action: "invoice_purchase_created", entityLabel: invoice.invoiceNumber, userId: user.id, userName: user.name, timestamp: createdAt }];
        writeWholeChunkedRows("auditLogs", [...auditEntries, ...readJsonKey(`${STORE_PREFIX}auditLogs`, [])].slice(0, 1000), rows);
        write(["auditLogs"]);
        queryProjection.syncChangedEntities(db, rows, previous);
        // Legacy/empty manifests may have invalidated owned projections before
        // this command. Rebuild only this purchase's entities within its commit.
        for (const entity of ["products", "purchaseInvoices", "stockMovements", "cashEntries"]) {
          try { queryProjection.ensureEntity(db, entity); } catch { queryProjection.rebuildEntity(db, entity); }
        }
        for (const entity of queryProjection.PROJECTION_ENTITIES) {
          const source = queryProjection.canonicalState(db, entity);
          if (source.count !== 0) continue;
          try { queryProjection.ensureEntity(db, entity); } catch { queryProjection.rebuildEntity(db, entity); }
        }
        queryProjection.adoptCurrentProjection(db);
        operation?.record(invoice);
        checkpoint("before_commit");
        productPatches = [...products.values()].map(({ id, quantity, looseQuantity, avgCost, purchasePrice, expiryDate }) => ({
          id, quantity, ...(looseQuantity === undefined ? {} : { looseQuantity }), avgCost, purchasePrice, expiryDate,
        }));
      }).immediate();
      financialRevision += 1;
      if (HW_E2E && (command.failureStage === "after_commit_before_response" || process.env.PARTFLOW_FIN02_FAIL_STAGE === "after_commit_before_response")) {
        return { ok: false, error: "invoice_reply_lost" };
      }
      checkpoint("after_commit_before_response");
      return { ok: true, revision: financialRevision, invoice, productPatches: productPatchesForRenderer(user, productPatches, branchStockPatches), branchStockPatches, movements, cashEntries, auditEntries, committedRows: committedRowsForRenderer(user, rows) };
    } catch (error) {
      if (HW_E2E) console.error("[purchases:create] rejected:", error.message);
      return { ok: false, error: error.message || "purchase_failed" };
    }
  });

  ipcMain.handle("payments:record", (event, command) => {
    let effectiveCommand = command;
    const kind = command?.kind;
    if (!["sale", "purchase"].includes(kind)) return { ok: false, error: "invalid_payment_request" };
    const entity = kind === "sale" ? "salesInvoices" : "purchaseInvoices";
    if (!sessionCanMutateModule(event, entity, kind === "sale" ? "receive" : "pay")) return { ok: false, error: "not_authorized" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    try {
      const db = openDatabase();
      const invoice = readEffectiveCollection(entity).find(row => row.id === command?.invoiceId);
      if (!invoice) throw new Error("invoice_not_found");
      if (!branchAccessAllowed(user, invoice.branchId)) return { ok: false, committed: false, error: "branch_access_denied" };
      effectiveCommand = require("./financial-payments.cjs").reservePayment(db, command, user);
      const timestamp = new Date().toISOString();
      const checkpoint = stage => {
        if (!HW_E2E) return;
        if (command.failureStage === stage) throw new Error(`Injected payment failure: ${stage}`);
        if (process.env.PARTFLOW_PAYMENT_KILL_STAGE === stage) {
          if (process.env.PARTFLOW_PAYMENT_MARKER) fs.writeFileSync(process.env.PARTFLOW_PAYMENT_MARKER, stage);
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
          throw new Error("termination_hook_timeout");
        }
      };
      const paymentResult = require("./financial-payments.cjs").commitPayment(db, effectiveCommand, {
        actor: user, timestamp, shiftId: postingShift(user, invoice.branchId), checkpoint,
        readCash: id => readEffectiveCollection("cashEntries").find(entry => entry.id === id),
        readAudit: id => readEffectiveCollection("auditLogs").find(entry => entry.id === id),
        readInvoice: (paymentKind, id) => {
          const name = paymentKind === "sale" ? "salesInvoices" : "purchaseInvoices";
          try { queryProjection.ensureEntity(db, name); } catch { queryProjection.rebuildEntity(db, name); }
          return readEffectiveCollection(name).find(item => item.id === id);
        },
        validateInvoice: (invoice, request) => {
          if (request.kind === "sale" && invoice.collectOnDelivery && invoice.deliveryMethod === "branch_driver" && request.amount >= invoice.remaining && readEffectiveCollection("deliveryOrders").some(order => order.invoiceId === invoice.id && order.method === "branch_driver" && order.shippingFee > 0 && !order.driverFeePaidAt)) throw new Error("driver_delivery_settlement_required");
        },
        snapshot: paymentKind => {
          const names = [paymentKind === "sale" ? "salesInvoices" : "purchaseInvoices", "cashEntries", "auditLogs"];
          const rawRows = Object.fromEntries(db.prepare("SELECT key,value FROM kv_store").all().filter(row => names.some(name => row.key === STORE_PREFIX + name || row.key.startsWith(STORE_PREFIX + name + "#"))).map(row => [row.key, row.value]));
          return committedRowsForRenderer(user, rawRows);
        },
        write: (paymentKind, invoice, cash, audit, point) => {
          const name = paymentKind === "sale" ? "salesInvoices" : "purchaseInvoices";
          const rows = {};
          updateCanonicalRecords(name, new Map([[invoice.id, invoice]]), rows);
          appendChunkedRows("cashEntries", [cash], rows);
          appendChunkedRows("auditLogs", [audit], rows);
          // These rows were constructed from canonical data inside this command,
          // not supplied by a renderer snapshot or a renderer revision.
          const allowed = authorizeStorageBatch(rows, { user, read: storageGet, normalize: normalizeRendererStorageValue });
          require("./financial-payments.cjs").assertPaymentHistory(db, allowed, readEffectiveCollection, STORE_PREFIX);
          assertPendingAccountingIntegrity(allowed);
          const previous = queryProjection.captureChangedEntities(db, allowed);
          for (const [collection, stage] of [[name, "after_invoice"], ["cashEntries", "after_cash"], ["auditLogs", "after_audit"]]) {
            for (const [key, value] of Object.entries(allowed)) if (key === STORE_PREFIX + collection || key.startsWith(STORE_PREFIX + collection + "#")) getStmtSet().run(key, value, timestamp);
            point(stage);
          }
          // ADR 002: allocate recorded sale payment into linked installment schedule in the same IMMEDIATE transaction
          if (paymentKind === "sale") {
            const schedules = readEffectiveCollection("installmentSchedules");
            const schedIdx = schedules.findIndex(item => item.invoiceId === invoice.id);
            if (schedIdx !== -1) {
              const { allocatePaymentToSchedule } = require("./installments-cheques.cjs");
              const { schedule: nextSchedule, allocated } = allocatePaymentToSchedule(schedules[schedIdx], {
                amount: effectiveCommand.amount,
                paymentOperationId: effectiveCommand.operationId,
                date: timestamp,
              });
              if (allocated > 0) {
                const nextSchedules = schedules.map((item, idx) => (idx === schedIdx ? nextSchedule : item));
                getStmtSet().run(`${STORE_PREFIX}installmentSchedules`, JSON.stringify(nextSchedules), timestamp);
              }
            }
          }
          queryProjection.syncChangedEntities(db, allowed, previous);
          for (const collection of [name, "cashEntries"]) {
            try { queryProjection.ensureEntity(db, collection); } catch { queryProjection.rebuildEntity(db, collection); }
          }
          queryProjection.adoptCurrentProjection(db);
          point("after_projection");
          return committedRowsForRenderer(user, allowed);
        },
      });
      if (paymentResult?.ok && !paymentResult?.replayed) {
        financialRevision += 1;
        if (event?.sender?.id !== undefined) rendererFinancialRevisions.set(event.sender.id, financialRevision);
      }
      return paymentResult;
    } catch (error) {
      if (HW_E2E) console.error("[payments:record] rejected:", error.message);
      let committed;
      try {
        const hasLog = readEffectiveCollection(entity).some(invoice => invoice.paymentLog?.some(log => log.operationId === effectiveCommand.operationId));
        committed = require("./financial-payments.cjs").rejectUncommittedIntent(openDatabase(), effectiveCommand, user, hasLog);
      } catch { /* Unknown outcome must retain the recovery intent. */ }
      return { ok: false, committed, error: error.message || "payment_failed" };
    }
  });

  ipcMain.handle("payments:acknowledge-visible", (event, input) => {
    const user = getSessionUser(event);
    if (!user || typeof input?.operationId !== "string") return { ok: false };
    try { return require("./financial-payments.cjs").acknowledgePayment(openDatabase(), input.operationId, user); }
    catch { return { ok: false }; }
  });

  ipcMain.handle("shipping:settle-cod", (event, command) => {
    if (!sessionCanMutateModule(event, "salesInvoices", "receive")) return { ok: false, error: "not_authorized" };
    if (!isFeatureLicensed("shippingManagement")) return { ok: false, error: "feature_not_licensed" };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required" };
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    const paymentMethod = command?.paymentMethod || "cash";
    if (!["cash", "card", "instapay", "vodafone"].includes(paymentMethod)) return { ok: false, error: "payment_method_unavailable" };
    try {
      const db = openDatabase();
      const settled = db.transaction(() => {
        const orders = readEffectiveCollection("deliveryOrders");
        const order = orders.find((item) => item.id === command?.orderId);
        if (!order) throw new Error("order_not_found");
        const invoice = queryProjection.recordDetail(db, "salesInvoices", order.invoiceId);
        if (invoice) requireBranchAccess(user, invoice.branchId);
        if (order.branchId) requireBranchAccess(user, order.branchId);
        queryProjection.ensureEntity(db, "cashEntries");
        const cashSource = readChunkMeta("cashEntries");
        let payoutEntry;
        if (order.driverFeePaidAt || order.driverFeeCashEntryId) {
          const recordedCash = cashSource.legacy || (Number.isInteger(order.driverFeeCashChunkIndex)
            ? JSON.parse(storageGet(businessChunkKey("cashEntries", order.driverFeeCashChunkIndex)) || "[]")
            : readEffectiveCollection("cashEntries"));
          payoutEntry = recordedCash.find((entry) => entry.referenceId === `driver-delivery:${order.id}` && entry.amount < 0);
          if (!payoutEntry && !cashSource.legacy && Number.isInteger(order.driverFeeCashChunkIndex)) {
            // Legacy renderer rewrites can relocate an older cash row.
            payoutEntry = readEffectiveCollection("cashEntries").find((entry) => entry.referenceId === `driver-delivery:${order.id}` && entry.amount < 0);
          }
        }
        const timestamp = new Date().toISOString();
        const result = calculateDeliverySettlement({ order, invoice, payoutEntry, paymentMethod, timestamp, makeId: (prefix) => `${prefix}_${crypto.randomUUID()}` });
        if (result.driverFeePaid > 0) {
          if (!sessionCanMutateModule(event, "cashbox", "spend")) throw new Error("driver_payout_not_authorized");
          if (!readEffectiveCollection("drivers").some((driver) => driver.id === order.driverId)) throw new Error("driver_not_found");
        }
        const shiftId = postingShift(user, invoice?.branchId || order.branchId);
        const cashEntries = result.cashEntries.map((entry) => ({ ...entry, createdAt: timestamp, createdByUserId: user.id, ...(shiftId ? { shiftId } : {}) }));
        const rows = {};
        if (result.amount > 0) {
          const salesSource = readChunkMeta("salesInvoices");
          if (salesSource.legacy) rows[`${STORE_PREFIX}salesInvoices`] = JSON.stringify(salesSource.legacy.map((item) => item.id === invoice.id ? result.invoice : item));
          else updateCanonicalRecords("salesInvoices", new Map([[invoice.id, result.invoice]]), rows);
        }
        if (cashSource.legacy) rows[`${STORE_PREFIX}cashEntries`] = JSON.stringify([...cashSource.legacy, ...cashEntries]);
        else appendChunkedRows("cashEntries", cashEntries, rows);
        const settledOrder = result.driverFeePaid > 0 ? { ...result.order, driverFeeCashChunkIndex: cashSource.legacy ? 0 : Math.floor((cashSource.total + cashEntries.length - 1) / BUSINESS_CHUNK_SIZE) } : result.order;
        rows[`${STORE_PREFIX}deliveryOrders`] = JSON.stringify(orders.map((item) => item.id === order.id ? settledOrder : item));
        const audit = { id: `audit_${crypto.randomUUID()}`, action: "invoice_sale_updated", entityLabel: invoice.invoiceNumber,
          details: `توريد ${order.orderNumber}: ${result.amount} — صرف أجر السائق: ${result.driverFeePaid}`, timestamp, userId: user.id, userName: user.name || user.username };
        appendChunkedRows("auditLogs", [audit], rows);
        const allowed = authorizedRendererRows(event, rows, { canonical: true });
        assertPendingAccountingIntegrity(allowed);
        const previous = queryProjection.captureChangedEntities(db, allowed);
        for (const [key, value] of Object.entries(allowed)) getStmtSet().run(key, value, timestamp);
        queryProjection.syncChangedEntities(db, allowed, previous);
        return { ok: true, ...result, order: settledOrder, cashEntries, auditEntries: [audit], committedRows: committedRowsForRenderer(user, allowed) };
      }).immediate();
      if (settled?.ok) {
        financialRevision += 1;
        if (event?.sender?.id !== undefined) rendererFinancialRevisions.set(event.sender.id, financialRevision);
      }
      return settled;
    } catch (error) {
      if (HW_E2E) console.error("[shipping:settle-cod] rejected:", error.message);
      return { ok: false, error: error.message || "delivery_settlement_failed" };
    }
  });

  function stockAdjustmentRecovery(db, user) {
    db.exec(`CREATE TABLE IF NOT EXISTS pending_stock_adjustments (
      actor_id TEXT NOT NULL, branch_scope TEXT NOT NULL, operation_id TEXT NOT NULL, intent TEXT NOT NULL,
      PRIMARY KEY (actor_id, branch_scope)
    )`);
    const scope = [user.id, assignedBranchId(user) || ""];
    return {
      read: () => db.prepare("SELECT intent FROM pending_stock_adjustments WHERE actor_id = ? AND branch_scope = ?").get(...scope),
      record: intent => db.prepare("INSERT INTO pending_stock_adjustments VALUES (?, ?, ?, ?)").run(...scope, intent.operationId, JSON.stringify(intent)),
      acknowledge: id => db.prepare("DELETE FROM pending_stock_adjustments WHERE actor_id = ? AND branch_scope = ? AND operation_id = ?").run(...scope, id),
    };
  }

  ipcMain.handle("inventory:pending-adjustment", event => {
    if (!sessionCanMutateModule(event, "inventory", "adjust")) return { ok: false, error: "not_authorized" };
    const row = stockAdjustmentRecovery(openDatabase(), getSessionUser(event)).read();
    return { ok: true, intent: row ? JSON.parse(row.intent) : undefined };
  });

  ipcMain.handle("inventory:acknowledge-adjustment", (event, operationId) => {
    if (!sessionCanMutateModule(event, "inventory", "adjust") || typeof operationId !== "string") return false;
    stockAdjustmentRecovery(openDatabase(), getSessionUser(event)).acknowledge(operationId);
    return true;
  });

  ipcMain.handle("inventory:adjust", (event, command) => {
    if (!sessionCanMutateModule(event, "inventory", "adjust")) return {ok:false,error:"not_authorized"};
    const user = getSessionUser(event);
    if (!user || !command || typeof command.productId !== "string" || typeof command.reason !== "string" || !command.reason.trim()) return {ok:false,error:"invalid_stock_adjustment"};
    if (typeof command.delta !== "number" || !Number.isFinite(command.delta) ||
        (command.looseDelta !== undefined && (typeof command.looseDelta !== "number" || !Number.isFinite(command.looseDelta)))) {
      return { ok: false, error: "invalid_stock_adjustment" };
    }
    try {
      const db = openDatabase();
      const branchId = assignedBranchId(user);
      const result = db.transaction(() => {
        const intent = {
          operationId: command.operationId, productId: command.productId, delta: command.delta,
          looseDelta: command.looseDelta ?? 0, reason: command.reason.trim(),
        };
        const operation = durableOperation(db, "stock-adjustment", user.id, command.operationId, { branchId, ...intent });
        const receipt = operation?.read();
        if (receipt) {
          const movement = readEffectiveCollection("stockMovements").find(row => row.id === receipt.movementId);
          if (!movement || movement.productId !== command.productId) throw new Error("stock_adjustment_receipt_unavailable");
          requireBranchAccess(user, movement.branchId);
          return { ok: true, replayed: true, movement };
        }
        if (command.recoverOnly === true) return { ok: false, error: "stock_adjustment_not_found" };
        const pending = command.retainForRecovery === true && operation ? stockAdjustmentRecovery(db, user) : null;
        if (pending?.read()) return { ok: false, error: "stock_adjustment_pending" };
        const units = require("./inventory-units.cjs");
        const product = readEffectiveCollection("products").find(p => p.id === command.productId);
        if (!product || product.archived) throw new Error("product_not_found");
        const plan = units.stockAdjustment(product, command.delta, command.looseDelta);
        const now = new Date(), timestamp = now.toISOString();
        const branchList = readEffectiveCollection("branches");
        const allocations = readEffectiveCollection("branchStocks");
        let branches, movementPlan = plan;
        if (branchId) {
          if (!branchList.some(row => row.id === branchId && row.active !== false)) throw new Error("branch_not_found");
          const index = allocations.findIndex(row => row.branchId === branchId && row.productId === product.id);
          const prior = allocations[index] ?? { branchId, productId: product.id, quantity: 0 };
          movementPlan = units.stockAdjustment({ ...product, quantity: prior.quantity, looseQuantity: prior.looseQuantity ?? 0 }, command.delta, command.looseDelta);
          const allocation = { ...prior, quantity: movementPlan.product.quantity, looseQuantity: movementPlan.product.looseQuantity, updatedAt: timestamp };
          if (index === -1) allocations.push(allocation);
          else allocations[index] = allocation;
          branches = allocations;
        } else {
          branches = units.adjustmentBranches(allocations, branchList, plan.product, product);
        }
        const date = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
        const movement = {id:`mov_${crypto.randomUUID()}`,productId:product.id,productName:product.name,type:(command.delta*(product.piecesPerUnit||1)+(command.looseDelta||0))>=0?"adjustment-in":"adjustment-out",quantity:movementPlan.quantity,looseDelta:movementPlan.looseDelta,piecesPerUnit:movementPlan.piecesPerUnit,reason:command.reason.trim(),referenceType:"manual",branchId:branchId || undefined,date};
        const audit = {id:`audit_${crypto.randomUUID()}`,action:"stock_adjusted",entityLabel:product.name,details:command.reason.trim(),timestamp,userId:user.id,userName:user.name||user.username};
        queryProjection.ensureEntity(db,"products");
        const rows = {};
        updateCatalogProducts(new Map([[product.id,plan.product]]), rows);
        writeWholeChunkedRows("branchStocks", branches, rows);
        appendChunkedRows("stockMovements", [movement], rows);
        appendChunkedRows("auditLogs", [audit], rows);
        const allowed = authorizeStorageBatch(rows,{user,read:storageGet,normalize:normalizeRendererStorageValue});
        assertPendingAccountingIntegrity(allowed);
        const previous = queryProjection.captureChangedEntities(db,allowed);
        for (const [key,value] of Object.entries(allowed)) {
          getStmtSet().run(key,value,timestamp);
          if (HW_E2E && command.failureStage === "after_write") throw new Error("injected_stock_adjustment_failure");
        }
        queryProjection.syncChangedEntities(db,allowed,previous);
        operation?.record({ movementId: movement.id });
        pending?.record(intent);
        if (HW_E2E && command.failureStage === "after_projection") throw new Error("injected_stock_adjustment_projection_failure");
        return {ok:true,product:branchId ? projectProductStock(plan.product, movementPlan.product) : plan.product,movement,audit,committedRows:committedRowsForRenderer(user,allowed)};
      }).immediate();
      if (!result.ok) return result;
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) { return {ok:false,error:error.message||"stock_adjustment_failed"}; }
  });

  function persistStockOperation(db, rows, timestamp, command) {
    assertPendingAccountingIntegrity(rows);
    const previous = queryProjection.captureChangedEntities(db, rows);
    for (const [key, value] of Object.entries(rows)) {
      getStmtSet().run(key, value, timestamp);
      if (HW_E2E && command?.failureStage === "after_stock" && key.startsWith(`${STORE_PREFIX}branchStocks`)) {
        throw new Error("injected_stock_operation_failure");
      }
      if (HW_E2E && command?.failureStage === "after_document" && /^autoparts_inventory_v1::(?:stocktakes|stockTransfers)$/.test(key)) {
        throw new Error("injected_stock_operation_failure");
      }
    }
    queryProjection.syncChangedEntities(db, rows, previous);
    for (const entity of ["products", "stockMovements"]) {
      try { queryProjection.ensureEntity(db, entity); } catch { queryProjection.rebuildEntity(db, entity); }
    }
  }

  const importInputs = new Map();
  const importReaders = new Set();
  const discoveredSahlExports = new Map();
  const watchedImportSenders = new Set();
  const watchImportSender = (sender) => {
    const senderId = sender.id;
    if (watchedImportSenders.has(senderId)) return;
    watchedImportSenders.add(senderId);
    sender.once("destroyed", () => {
      watchedImportSenders.delete(senderId);
      importInputs.delete(senderId);
      discoveredSahlExports.delete(senderId);
    });
  };
  const importCollections = ["products", "customers", "suppliers", "branches", "branchStocks", "openingBalances",
    "stockMovements", "stocktakes", "stockTransfers", "cashEntries", "salesInvoices", "salesReturns",
    "purchaseInvoices", "purchaseReturns", "shifts", "quotations", "deliveryOrders"];
  const importCanRun = event => hasOwnerSession(event) && isFeatureLicensed("dataImport") &&
    readJsonKey(`${STORE_PREFIX}settings`, {}).features?.dataImport !== false;
  const importState = () => Object.fromEntries(importCollections.map(name => [name, readEffectiveCollection(name)]));
  const importFingerprint = (data, settings) => sha256(JSON.stringify([data, settings.currency, settings.openingBalance]));

  const summarizeImportSheets = sheets => sheets.map(sheet => ({
    id: sheet.id,
    name: sheet.name,
    headers: sheet.rows[0]?.cells ?? [],
    sample: sheet.rows.slice(1, 6),
    count: Math.max(0, sheet.rows.length - 1),
    suggestedKind: sheet.suggestedKind,
  }));

  ipcMain.handle("data-import:read", async (event, files, source, options) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    if ((source !== undefined && source !== "sahl") || !Array.isArray(files) || files.length < 1 || files.length > 20 ||
        files.some(file => !(file?.bytes instanceof Uint8Array) || typeof file.name !== "string") ||
        files.reduce((sum, file) => sum + file.bytes.byteLength, 0) > 25 * 1024 * 1024) {
      return { ok: false, error: "import_invalid_files" };
    }
    const ownerId = getSession(event).userId;
    if (importReaders.has(event.sender.id)) return { ok: false, error: "import_read_in_progress" };
    const senderId = event.sender.id;
    importInputs.delete(event.sender.id);
    const workerPayload = source === "sahl" ? { files, options: { allowCachedFormulaValues: true } } : files;
    const worker = new Worker(path.join(__dirname, "import-file-worker.cjs"), { workerData: workerPayload });
    importReaders.add(senderId);
    const result = await new Promise(resolve => {
      const timer = setTimeout(() => {
        void worker.terminate();
        resolve({ ok: false, error: "import_read_timeout" });
      }, 30_000);
      const finish = result => { clearTimeout(timer); resolve(result); };
      worker.once("message", finish);
      worker.once("error", () => finish({ ok: false, error: "import_invalid_file" }));
      worker.once("exit", () => finish({ ok: false, error: "import_invalid_file" }));
    });
    importReaders.delete(senderId);
    if (!importCanRun(event) || getSession(event).userId !== ownerId) return { ok: false, error: "not_authorized" };
    if (!result.ok) return result;
    const inputId = crypto.randomUUID();
    const activeBranches = readEffectiveCollection("branches").filter(row => row.active !== false);
    const mainBranch = activeBranches.find(b => b.isMain) ?? activeBranches[0];
    const mainBranchName = mainBranch?.name || "المخزن الرئيسي";
    const sahlOptions = source === "sahl"
      ? { extractDues: Boolean(options?.extractDues), defaultBranch: mainBranchName }
      : undefined;
    const prepared = source === "sahl"
      ? require("./sahl-import.cjs").prepareSahlReports(result.sheets, sahlOptions)
      : { sheets: result.sheets };
    importInputs.set(event.sender.id, { inputId, ownerId, sheets: prepared.sheets });
    watchImportSender(event.sender);

    let suggestedBranchMapping;
    let branches;
    if (source === "sahl") {
      branches = activeBranches.map(({ id, name, isMain }) => ({ id, name, isMain: !!isMain }));
      const normName = value => String(value ?? "").trim().normalize("NFKC").toLowerCase();
      suggestedBranchMapping = {};
      for (const sheet of prepared.sheets) {
        const bCol = (sheet.rows[0]?.cells ?? []).indexOf("branch");
        if (bCol < 0) continue;
        for (const row of sheet.rows.slice(1)) {
          const labelVal = String(row.cells[bCol] ?? "").trim();
          if (!labelVal || suggestedBranchMapping[labelVal]) continue;
          const exact = branches.find(b => normName(b.name) === normName(labelVal));
          if (exact) suggestedBranchMapping[labelVal] = exact.id;
          else if (mainBranch) suggestedBranchMapping[labelVal] = mainBranch.id;
        }
      }
    }
    return {
      ok: true,
      inputId,
      reports: prepared.reports,
      sheets: summarizeImportSheets(prepared.sheets),
      ...(suggestedBranchMapping ? { suggestedBranchMapping, branches } : {}),
    };
  });

  ipcMain.handle("data-import:sahl-find-exports", (event) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    try {
      const { findSahlExportFiles } = require("./sahl-import.cjs");
      const roots = ["downloads", "desktop", "documents"]
        .map(name => { try { return app.getPath(name); } catch { return null; } })
        .filter(Boolean);
      const files = findSahlExportFiles(roots, { maxDepth: 2, maxFiles: 10 });
      const senderId = event.sender.id;
      discoveredSahlExports.set(senderId, new Map(files.map(f => [f.path, f])));
      watchImportSender(event.sender);
      return { ok: true, files };
    } catch {
      return { ok: false, error: "sahl_detect_failed" };
    }
  });

  ipcMain.handle("data-import:sahl-load-discovered", async (event, command) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    const senderId = event.sender.id;
    const ownerId = getSession(event).userId;
    const allowedMap = discoveredSahlExports.get(senderId);
    const requestedPaths = Array.isArray(command?.paths) ? command.paths : [];
    if (!allowedMap || requestedPaths.length < 1 || requestedPaths.length > 20) {
      return { ok: false, error: "import_invalid_files" };
    }
    const files = [];
    let totalBytes = 0;
    for (const filePath of requestedPaths) {
      const meta = allowedMap.get(filePath);
      if (!meta) return { ok: false, error: "import_invalid_files" };
      const stat = fs.statSync(meta.path);
      if (totalBytes + stat.size > 25 * 1024 * 1024) return { ok: false, error: "import_files_too_large" };
      const buf = fs.readFileSync(meta.path);
      totalBytes += buf.byteLength;
      if (totalBytes > 25 * 1024 * 1024) return { ok: false, error: "import_files_too_large" };
      files.push({ name: meta.name, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) });
    }
    if (importReaders.has(senderId)) return { ok: false, error: "import_read_in_progress" };
    importInputs.delete(senderId);
    const worker = new Worker(path.join(__dirname, "import-file-worker.cjs"), {
      workerData: { files, options: { allowCachedFormulaValues: true } },
    });
    importReaders.add(senderId);
    const result = await new Promise(resolve => {
      const timer = setTimeout(() => {
        void worker.terminate();
        resolve({ ok: false, error: "import_read_timeout" });
      }, 30_000);
      const finish = res => { clearTimeout(timer); resolve(res); };
      worker.once("message", finish);
      worker.once("error", () => finish({ ok: false, error: "import_invalid_file" }));
      worker.once("exit", () => finish({ ok: false, error: "import_invalid_file" }));
    });
    importReaders.delete(senderId);
    if (!importCanRun(event) || getSession(event).userId !== ownerId) return { ok: false, error: "not_authorized" };
    if (!result.ok) return result;
    const inputId = crypto.randomUUID();
    const activeBranches = readEffectiveCollection("branches").filter(row => row.active !== false);
    const mainBranch = activeBranches.find(b => b.isMain) ?? activeBranches[0];
    const mainBranchName = mainBranch?.name || "المخزن الرئيسي";
    const prepared = require("./sahl-import.cjs").prepareSahlReports(result.sheets, {
      extractDues: command?.extractDues !== false,
      defaultBranch: mainBranchName,
    });
    importInputs.set(senderId, { inputId, ownerId, sheets: prepared.sheets });
    watchImportSender(event.sender);

    const branches = activeBranches.map(({ id, name, isMain }) => ({ id, name, isMain: !!isMain }));
    const normName = value => String(value ?? "").trim().normalize("NFKC").toLowerCase();
    const suggestedBranchMapping = {};
    for (const sheet of prepared.sheets) {
      const bCol = (sheet.rows[0]?.cells ?? []).indexOf("branch");
      if (bCol < 0) continue;
      for (const row of sheet.rows.slice(1)) {
        const labelVal = String(row.cells[bCol] ?? "").trim();
        if (!labelVal || suggestedBranchMapping[labelVal]) continue;
        const exact = branches.find(b => normName(b.name) === normName(labelVal));
        if (exact) suggestedBranchMapping[labelVal] = exact.id;
        else if (mainBranch) suggestedBranchMapping[labelVal] = mainBranch.id;
      }
    }
    return {
      ok: true,
      inputId,
      reports: prepared.reports,
      sheets: summarizeImportSheets(prepared.sheets),
      suggestedBranchMapping,
      branches,
      fileNames: files.map(f => f.name),
    };
  });

  const sahlProfileOptions = () => ({
    file: path.join(app.getPath("userData"), "sahl-read-profile"),
    safeStorage: process.platform === "win32" ? safeStorage : undefined,
    localAppData: process.platform === "win32" ? process.env.LOCALAPPDATA : undefined,
  });
  let provisioningSahlReader = false;

  ipcMain.handle("data-import:sahl-provision-reader", async (event, credentials) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    const options = sahlProfileOptions();
    if (!options.safeStorage?.isEncryptionAvailable()) return { ok: false, error: "sahl_mysql_profile_save_failed" };
    if (provisioningSahlReader) return { ok: false, error: "import_read_in_progress" };
    const ownerId = getSession(event).userId;
    provisioningSahlReader = true;
    try {
      const { readOptionsIniHints, loadSahlReadProfile, provisionSahlReadAccount, saveSahlReadProfile } = require("./sahl-mysql.cjs");
      const target = readOptionsIniHints();
      const result = await provisionSahlReadAccount(credentials, {
        target,
        existing: loadSahlReadProfile({ ...options, target }),
        saveProfile(profile) {
          if (getSession(event)?.userId !== ownerId || !importCanRun(event)) throw new Error("not_authorized");
          saveSahlReadProfile(options.file, options.safeStorage, profile);
        },
      });
      return { ok: true, ...result };
    } catch (error) {
      return { ok: false, error: /^sahl_(?:mysql|read_account)_[a-z_]+$/.test(error?.message ?? "") ? error.message : "sahl_mysql_connection_failed" };
    } finally {
      provisioningSahlReader = false;
    }
  });

  ipcMain.handle("data-import:sahl-detect", async (event) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    try {
      const { detectSahlInstallation, loadSahlReadProfile } = require("./sahl-mysql.cjs");
      const detected = await detectSahlInstallation();
      const options = sahlProfileOptions();
      const branches = readEffectiveCollection("branches")
        .filter(row => row.active !== false)
        .map(({ id, name, isMain }) => ({ id, name, isMain: !!isMain }));
      return {
        ok: true,
        ...detected,
        directConnectionAvailable: !!loadSahlReadProfile({ ...options, target: detected }),
        canSaveDirectConnection: !!options.safeStorage?.isEncryptionAvailable(),
        branches,
      };
    } catch {
      return { ok: false, error: "sahl_detect_failed" };
    }
  });

  ipcMain.handle("data-import:sahl-mysql-read", async (event, command) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    const ownerId = getSession(event).userId;
    if (importReaders.has(event.sender.id)) return { ok: false, error: "import_read_in_progress" };
    const senderId = event.sender.id;
    importInputs.delete(senderId);
    importReaders.add(senderId);
    try {
      const {
        readSahlMysqlDatabase, readOptionsIniHints, loadSahlReadProfile, normalizeSahlReadProfile, saveSahlReadProfile,
      } = require("./sahl-mysql.cjs");
      const automatic = command?.connection === "automatic";
      const catalogReconciliation = command?.purpose === "catalog-reconciliation";
      const remember = !catalogReconciliation && !automatic && command?.rememberConnection === true;
      const profileOptions = sahlProfileOptions();
      const target = automatic || remember ? readOptionsIniHints() : undefined;
      const config = automatic
        ? loadSahlReadProfile({ ...profileOptions, target })
        : remember ? normalizeSahlReadProfile(command, target) : command;
      if (!config && automatic) return { ok: false, error: "sahl_mysql_profile_missing" };
      if (remember && !config) return { ok: false, error: "sahl_mysql_read_account_required" };
      if (remember && !profileOptions.safeStorage?.isEncryptionAvailable()) {
        return { ok: false, error: "sahl_mysql_profile_save_failed" };
      }
      const pulled = await readSahlMysqlDatabase(
        {
          host: config?.host,
          port: config?.port,
          user: config?.user,
          password: config?.password,
          database: config?.database,
        },
        {
          includeInactive: !catalogReconciliation && command?.includeInactive === true,
          includeOpeningBalances: command?.includeOpeningBalances !== false,
          catalogReconciliation,
          requireReadOnlyAccount: automatic || remember,
        },
      );
      if (!importCanRun(event) || getSession(event).userId !== ownerId) return { ok: false, error: "not_authorized" };
      if (!catalogReconciliation && !pulled.sheets.length) return { ok: false, error: "import_empty" };
      if (remember) {
        try {
          saveSahlReadProfile(profileOptions.file, profileOptions.safeStorage, config);
        } catch {
          return { ok: false, error: "sahl_mysql_profile_save_failed" };
        }
      }
      const inputId = crypto.randomUUID();
      if (catalogReconciliation) {
        const { reconcileSahlCatalog } = require("./sahl-catalog-reconciliation.cjs");
        const { review, sheets, mappings, updates } = reconcileSahlCatalog(pulled, {
          products: readEffectiveCollection("products"),
          customers: readEffectiveCollection("customers"),
          suppliers: readEffectiveCollection("suppliers"),
        });
        if (sheets.length || updates.length) {
          importInputs.set(senderId, { inputId, ownerId, sheets, mappings, updates, source: "sahl-catalog" });
          watchImportSender(event.sender);
        }
        return {
          ok: true, inputId, sheets: summarizeImportSheets(sheets), suggestedMappings: mappings,
          suggestedBranchMapping: {}, branches: [], diagnostics: pulled.diagnostics,
          database: pulled.database, serverVersion: pulled.serverVersion, catalogReview: review,
        };
      }
      importInputs.set(senderId, { inputId, ownerId, sheets: pulled.sheets, source: "sahl-mysql" });
      watchImportSender(event.sender);

      const branches = readEffectiveCollection("branches")
        .filter(row => row.active !== false)
        .map(({ id, name, isMain }) => ({ id, name, isMain: !!isMain }));
      const mainBranch = branches.find(b => b.isMain) ?? branches[0];
      const normName = value => String(value ?? "").trim().normalize("NFKC").toLowerCase();
      const suggestedBranchMapping = {};
      for (const storeName of pulled.diagnostics.storeNames) {
        const exact = branches.find(b => normName(b.name) === normName(storeName));
        if (exact) suggestedBranchMapping[storeName] = exact.id;
        else if (mainBranch && pulled.diagnostics.storeNames.length === 1) suggestedBranchMapping[storeName] = mainBranch.id;
      }

      return {
        ok: true,
        inputId,
        sheets: summarizeImportSheets(pulled.sheets),
        suggestedMappings: pulled.suggestedMappings,
        suggestedBranchMapping,
        branches,
        diagnostics: pulled.diagnostics,
        serverVersion: pulled.serverVersion,
        database: pulled.database,
        directConnectionSaved: remember,
      };
    } catch (error) {
      return { ok: false, error: error?.message || "sahl_mysql_connection_failed" };
    } finally {
      importReaders.delete(senderId);
    }
  });

  ipcMain.handle("data-import:sheet-rows", (event, command) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    const input = importInputs.get(event.sender.id);
    if (!input || input.ownerId !== getSession(event).userId || input.inputId !== command?.inputId) {
      return { ok: false, error: "import_preview_expired" };
    }
    try {
      const { getSheetRowsPage } = require("./sahl-staging.cjs");
      const sheet = input.sheets.find(s => s.id === command?.sheetId);
      const previewErrors = input.preview?.plan?.errors ?? [];
      const errorRowNumbers = sheet
        ? previewErrors.filter(e => e.sheet === sheet.name).map(e => e.row)
        : [];
      const page = getSheetRowsPage(input.sheets, {
        sheetId: command?.sheetId,
        offset: command?.offset,
        limit: command?.limit,
        onlyErrorRows: command?.onlyErrorRows === true,
        errorRowNumbers,
      });
      return { ok: true, ...page };
    } catch (error) {
      return { ok: false, error: error?.message || "import_invalid_plan" };
    }
  });

  ipcMain.handle("data-import:edit-rows", (event, command) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    const input = importInputs.get(event.sender.id);
    if (!input || input.ownerId !== getSession(event).userId || input.inputId !== command?.inputId) {
      return { ok: false, error: "import_preview_expired" };
    }
    if (input.source === "sahl-catalog") return { ok: false, error: "import_invalid_plan" };
    try {
      const { applyStagingEdits } = require("./sahl-staging.cjs");
      const previewErrors = input.preview?.plan?.errors ?? [];
      const result = applyStagingEdits(
        input.sheets,
        command?.operations,
        previewErrors,
        Array.isArray(command?.mappings) ? command.mappings : [],
      );
      input.preview = undefined;
      return { ok: true, ...result, sheets: summarizeImportSheets(input.sheets) };
    } catch (error) {
      return { ok: false, error: error?.message || "import_invalid_plan" };
    }
  });

  ipcMain.handle("data-import:preview", (event, command) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    const input = importInputs.get(event.sender.id);
    if (!input || input.ownerId !== getSession(event).userId || input.inputId !== command?.inputId) {
      return { ok: false, error: "import_preview_expired" };
    }
    try {
      const { buildImportPlan } = require("./import-plan.cjs");
      const { buildCatalogUpdatePlan } = require("./sahl-catalog-reconciliation.cjs");
      let selectedUpdateKeys = [];
      if (input.source === "sahl-catalog") {
        if (command.mode !== "daily") return { ok: false, error: "import_invalid_plan" };
        selectedUpdateKeys = Array.isArray(command.selectedUpdateKeys)
          ? [...new Set(command.selectedUpdateKeys.map(k => String(k ?? "").trim()).filter(Boolean))].sort()
          : [];
        command = { inputId: command.inputId, mode: "daily", date: command.date, mappings: input.mappings, branchMapping: {} };
      }
      const state = importState();
      const settings = readJsonKey(`${STORE_PREFIX}settings`, {});
      if (command.mode === "migration" && (Number(settings.openingBalance ?? 0) !== 0 ||
          importCollections.slice(4).some(name => state[name].length))) return { ok: false, error: "import_destination_has_activity" };
      const previewId = crypto.randomUUID(), now = new Date().toISOString();
      const mergeSahlOpeningStock = input.source === "sahl-mysql" && command.mergeSahlOpeningStock === true;
      let plan;
      if (input.source === "sahl-catalog" && !input.sheets.length) {
        if (!selectedUpdateKeys.length) return { ok: false, error: "import_empty" };
        plan = {
          summary: {
            currency: settings.currency || "EGP",
            date: command.date,
            counts: { products: 0, customers: 0, suppliers: 0 },
            cash: 0,
            branches: [],
            stock: [],
          },
          changes: { products: [], customers: [], suppliers: [] },
          errors: [],
        };
      } else {
        plan = buildImportPlan({
          ...command, mergeSahlOpeningStock, sheets: input.sheets, currency: settings.currency, batchId: previewId,
        }, state, now);
      }
      if (input.source === "sahl-catalog" && plan.errors.length) return { ok: false, error: "import_preview_stale" };
      if (input.source === "sahl-catalog" && selectedUpdateKeys.length) {
        const updatePlan = buildCatalogUpdatePlan(input.updates ?? [], selectedUpdateKeys, state, now, plan.changes);
        plan.updates = updatePlan.updatesByKind;
        plan.summary = { ...plan.summary, updatedCounts: updatePlan.updatedCounts };
      }
      const branchLabels = [...new Set(command.mappings.filter(mapping => Number.isInteger(mapping.columns.branch)).flatMap(mapping =>
        input.sheets.find(sheet => sheet.id === mapping.sheetId).rows.slice(1)
          .map(row => String(row.cells[mapping.columns.branch] ?? "").trim()).filter(Boolean)))];
      const fingerprint = sha256(JSON.stringify([command.mode, command.date, command.mappings, command.branchMapping, mergeSahlOpeningStock, input.sheets, selectedUpdateKeys]));
      input.preview = { previewId, fingerprint, mode: command.mode, plan, stateHash: importFingerprint(state, settings) };
      return { ok: true, previewId, fingerprint, summary: plan.summary, errors: plan.errors, branchLabels, branches: state.branches.filter(row => row.active !== false).map(({ id, name }) => ({ id, name })) };
    } catch (error) { return { ok: false, error: error.message || "import_preview_failed" }; }
  });

  ipcMain.handle("data-import:commit", (event, command) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    const session = getSession(event);
    const input = importInputs.get(event.sender.id);
    const preview = input?.ownerId === session.userId ? input.preview : null;
    if (typeof command?.previewId !== "string" || typeof command.fingerprint !== "string") return { ok: false, error: "import_invalid_plan" };
    try {
      const db = openDatabase();
      const recorded = readEffectiveCollection("importReceipts").find(receipt => receipt.id === command.previewId);
      if (recorded) {
        if (recorded.fingerprint !== command.fingerprint || recorded.actorId !== session.userId) return { ok: false, error: "import_operation_conflict" };
        return { ok: true, receipt: recorded, replayed: true };
      }
      if (!preview || preview.previewId !== command.previewId || preview.fingerprint !== command.fingerprint) {
        return { ok: false, error: "import_preview_expired" };
      }
      const hasAdditions = Object.values(preview.plan.changes).some(rows => rows.length);
      const hasUpdates = Object.values(preview.plan.updates ?? {}).some(rows => rows.length);
      if ((!hasAdditions && !hasUpdates) ||
          (preview.plan.errors.length && (preview.mode === "migration" || command.confirmSkipped !== true))) {
        return { ok: false, error: "import_unresolved_rows" };
      }
      const receipt = db.transaction(() => {
        const state = importState();
        const settings = readJsonKey(`${STORE_PREFIX}settings`, {});
        if (preview.stateHash !== importFingerprint(state, settings)) throw new Error("import_preview_stale");
        if (preview.mode === "migration" && readEffectiveCollection("importReceipts").some(row => row.mode === "migration")) {
          throw new Error("import_destination_has_activity");
        }
        const backupDir = path.join(app.getPath("userData"), "migration-backups");
        fs.mkdirSync(backupDir, { recursive: true });
        const backupName = `before-import-${preview.previewId}-${crypto.randomUUID()}.hwbak`;
        const backupState = JSON.parse(buildCloudArchivePayload().plaintext).state;
        const decoded = {};
        for (const [name, raw] of Object.entries(backupState)) {
          const collection = name.slice(STORE_PREFIX.length);
          if (collection.includes("#") || collection === "users") continue;
          decoded[collection] = raw === BUSINESS_CHUNK_TOMBSTONE ? readEffectiveCollection(collection) : JSON.parse(raw);
        }
        const backupPath = path.join(backupDir, backupName);
        const backupContent = JSON.stringify({ version: 2, state: decoded });
        const temporary = `${backupPath}.tmp`;
        try {
          fs.writeFileSync(temporary, encryptBackup(backupContent), { flag: "wx", flush: true });
          fs.renameSync(temporary, backupPath);
        } finally {
          fs.rmSync(temporary, { force: true });
        }
        const timestamp = new Date().toISOString(), rows = {};
        const flat = new Set(["suppliers", "openingBalances"]);
        const planUpdates = preview.plan.updates ?? {};
        const touchedNames = new Set([...Object.keys(preview.plan.changes), ...Object.keys(planUpdates)]);
        for (const name of touchedNames) {
          const additions = preview.plan.changes[name] ?? [];
          const updatesList = planUpdates[name] ?? [];
          if (!additions.length && !updatesList.length) continue;
          if (updatesList.length) {
            const byId = new Map(updatesList.map(item => [item.id, item]));
            const merged = [...state[name].map(item => byId.get(item.id) ?? item), ...additions];
            if (flat.has(name)) rows[`${STORE_PREFIX}${name}`] = JSON.stringify(merged);
            else writeWholeChunkedRows(name, merged, rows);
          } else if (flat.has(name)) {
            rows[`${STORE_PREFIX}${name}`] = JSON.stringify([...state[name], ...additions]);
          } else {
            appendChunkedRows(name, additions, rows);
          }
        }
        const receipt = { id: preview.previewId, fingerprint: preview.fingerprint, mode: preview.mode, actorId: session.userId,
          summary: preview.plan.summary, skipped: preview.plan.errors.length, backupName, committedAt: timestamp };
        rows[`${STORE_PREFIX}importReceipts`] = JSON.stringify([...readEffectiveCollection("importReceipts"), receipt]);
        assertPendingAccountingIntegrity(rows);
        const previous = queryProjection.captureChangedEntities(db, rows);
        for (const [key, value] of Object.entries(rows)) {
          getStmtSet().run(key, value, timestamp);
          if (HW_E2E && command.failureStage === "after_write") throw new Error("injected_import_write");
        }
        queryProjection.syncChangedEntities(db, rows, previous);
        if (HW_E2E && command.failureStage === "before_commit") throw new Error("injected_import_commit");
        return receipt;
      }).immediate();
      financialRevision += 1;
      importInputs.delete(event.sender.id);
      return { ok: true, receipt };
    } catch (error) { return { ok: false, error: error.message || "import_commit_failed" }; }
  });

  ipcMain.handle("data-import:status", (event, id) => {
    if (!importCanRun(event)) return { ok: false, error: "not_authorized" };
    return { ok: true, receipt: readEffectiveCollection("importReceipts").find(row => row.id === id && row.actorId === getSession(event).userId) ?? null };
  });
  ipcMain.handle("data-import:archive", (event) => {
    if (!hasOwnerSession(event)) return {};
    return Object.fromEntries([...importArchiveNames].map(name => [name, readEffectiveCollection(name)]));
  });

  ipcMain.handle("opening-balances:list", (event, filter) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    const scope = assignedBranchId(user);
    const allowed = new Set(["customers", "suppliers"].filter(kind => sessionCanViewModule(event, kind)));
    const labels = new Map();
    for (const kind of allowed) {
      for (const party of readEffectiveCollection(kind)) labels.set(`${kind}:${party.id}`, party.name);
    }
    const branches = new Map(readEffectiveCollection("branches").map(branch => [branch.id, branch.name]));
    const balances = readEffectiveCollection("openingBalances").filter(row =>
      allowed.has(row.partyType) && (!scope || row.branchId === scope) &&
      (!filter?.partyId || row.partyId === filter.partyId) && (!filter?.partyType || row.partyType === filter.partyType))
      .map(row => ({ ...row, partyName: labels.get(`${row.partyType}:${row.partyId}`) ?? "", branchName: branches.get(row.branchId) ?? "" }));
    const ids = new Set(balances.map(row => row.id));
    return { ok: true, balances, settlements: readEffectiveCollection("openingSettlements").filter(row => ids.has(row.balanceId)) };
  });

  ipcMain.handle("opening-balances:settle", (event, command) => {
    const user = getSessionUser(event);
    if (!user || typeof command?.balanceId !== "string" || typeof command.operationId !== "string" ||
        !/^[a-z0-9_-]{1,128}$/i.test(command.operationId) || !Number.isFinite(command.amount) || command.amount <= 0 ||
        !["cash", "card", "vodafone", "instapay"].includes(command.method)) return { ok: false, error: "invalid_opening_settlement" };
    try {
      const db = openDatabase();
      const result = db.transaction(() => {
        const balances = readEffectiveCollection("openingBalances");
        const balance = balances.find(row => row.id === command.balanceId);
        if (!balance) throw new Error("opening_balance_not_found");
        requireBranchAccess(user, balance.branchId);
        const customer = balance.partyType === "customers";
        if (!sessionCanViewModule(event, balance.partyType) ||
            !sessionCanMutateModule(event, customer ? "salesInvoices" : "purchaseInvoices", customer ? "receive" : "pay")) {
          throw new Error("not_authorized");
        }
        const settlements = readEffectiveCollection("openingSettlements");
        const prior = settlements.find(row => row.id === command.operationId);
        if (prior) {
          if (prior.balanceId !== balance.id || prior.method !== command.method || prior.amount !== command.amount || prior.actorId !== user.id) {
            throw new Error("import_operation_conflict");
          }
          return { ok: true, replayed: true, settlement: prior };
        }
        if (command.amount > Math.abs(balance.remaining)) throw new Error("opening_amount_exceeds_balance");
        const timestamp = new Date().toISOString();
        const sign = Math.sign(balance.remaining);
        balance.remaining = moneySubtract(balance.remaining, sign * command.amount);
        const signedAmount = (customer ? sign : -sign) * command.amount;
        const now = new Date(), date = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
        if (date < balance.date) throw new Error("opening_settlement_before_cutoff");
        const settlement = { id: command.operationId, balanceId: balance.id, branchId: balance.branchId,
          amount: command.amount, signedAmount, remaining: balance.remaining, method: command.method, actorId: user.id, date };
        const rows = {
          [`${STORE_PREFIX}openingBalances`]: JSON.stringify(balances),
          [`${STORE_PREFIX}openingSettlements`]: JSON.stringify([...settlements, settlement]),
        };
        appendChunkedRows("cashEntries", [{
          id: crypto.randomUUID(), amount: signedAmount, type: "adjustment", date, createdAt: timestamp,
          description: "تسوية رصيد افتتاحي", branchId: balance.branchId, referenceId: settlement.id,
          createdByUserId: user.id, paymentMethod: command.method,
        }], rows);
        persistStockOperation(db, rows, timestamp);
        return { ok: true, settlement };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) { return { ok: false, error: error.message || "opening_settlement_failed" }; }
  });

  // ── ADR 002: Installment Schedules & Cheques (Atomic + Idempotent) ────────
  ipcMain.handle("installments:list", (event, filter = {}) => {
    const user = getSessionUser(event);
    if (!user || !sessionCanViewModule(event, "salesInvoices")) return { ok: false, error: "not_authorized" };
    const { withComputedOverdueStatus } = require("./installments-cheques.cjs");
    const scope = assignedBranchId(user);
    const todayIso = new Date().toISOString().slice(0, 10);
    const schedules = readEffectiveCollection("installmentSchedules")
      .filter((s) => (!scope || s.branchId === scope) &&
        (!filter?.invoiceId || s.invoiceId === filter.invoiceId) &&
        (!filter?.customerId || s.customerId === filter.customerId))
      .map((s) => withComputedOverdueStatus(s, todayIso));
    return { ok: true, schedules };
  });

  ipcMain.handle("installments:create-schedule", (event, command = {}) => {
    if (!sessionCanMutateModule(event, "salesInvoices", "edit") && !sessionCanMutateModule(event, "salesInvoices", "receive")) {
      return { ok: false, error: "not_authorized" };
    }
    if (!isFeatureLicensed("creditSales")) {
      return { ok: false, error: "feature_not_licensed" };
    }
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    try {
      const {
        assertOperationId,
        createInstallmentSchedule,
        lookupOperation,
        recordOperation,
      } = require("./installments-cheques.cjs");
      const opId = assertOperationId(command?.operationId);
      const invoiceId = String(command?.invoiceId || "").trim();
      if (!invoiceId) throw new Error("invoice_not_found");
      const db = openDatabase();
      const identity = JSON.stringify({
        invoiceId,
        count: command?.count ?? null,
        firstDueDate: command?.firstDueDate ?? null,
        intervalDays: command?.intervalDays ?? 30,
        customItems: command?.customItems ?? null,
        actorId: user.id,
      });
      const result = db.transaction(() => {
        const prior = lookupOperation(db, opId, "installments:create-schedule", identity);
        if (prior) return { ok: true, replayed: true, schedule: prior.schedule };

        const invoice = readEffectiveCollection("salesInvoices").find((inv) => inv.id === invoiceId);
        if (!invoice) throw new Error("invoice_not_found");
        requireBranchAccess(user, invoice.branchId);

        const schedules = readEffectiveCollection("installmentSchedules");
        if (schedules.some((s) => s.invoiceId === invoice.id)) {
          throw new Error("installment_schedule_already_exists");
        }
        const now = new Date().toISOString();
        const schedule = createInstallmentSchedule({
          invoice,
          count: command?.count,
          firstDueDate: command?.firstDueDate,
          intervalDays: command?.intervalDays ?? 30,
          customItems: command?.customItems,
          actor: user,
          now,
        });
        const rows = {
          [`${STORE_PREFIX}installmentSchedules`]: JSON.stringify([schedule, ...schedules]),
        };
        appendChunkedRows("auditLogs", [{
          id: `audit_${crypto.randomUUID()}`,
          action: "invoice_sale_updated",
          entityLabel: invoice.invoiceNumber || invoice.id,
          userId: user.id,
          userName: user.name,
          timestamp: now,
          details: `جدولة ${schedule.items.length} أقساط بإجمالي ${schedule.originalScheduledTotal}`,
        }], rows);
        persistStockOperation(db, rows, now);
        recordOperation(db, opId, "installments:create-schedule", identity, { schedule }, now);
        return { ok: true, replayed: false, schedule };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) {
      return { ok: false, error: error?.message || "installment_schedule_failed" };
    }
  });

  ipcMain.handle("cheques:list", (event, filter = {}) => {
    const user = getSessionUser(event);
    if (!user || (!sessionCanViewModule(event, "salesInvoices") && !sessionCanViewModule(event, "purchaseInvoices") && !sessionCanViewModule(event, "cashbox"))) {
      return { ok: false, error: "not_authorized" };
    }
    const scope = assignedBranchId(user);
    const cheques = readEffectiveCollection("cheques").filter((c) =>
      (!scope || c.branchId === scope) &&
      (!filter?.direction || c.direction === filter.direction) &&
      (!filter?.status || c.status === filter.status) &&
      (!filter?.partyId || c.partyId === filter.partyId),
    );
    return { ok: true, cheques };
  });

  ipcMain.handle("cheques:create", (event, command = {}) => {
    const user = getSessionUser(event);
    const direction = command?.direction;
    if (!user || !["incoming", "outgoing"].includes(direction)) return { ok: false, error: "invalid_cheque_direction" };
    const allowed = direction === "incoming"
      ? sessionCanMutateModule(event, "salesInvoices", "receive")
      : sessionCanMutateModule(event, "purchaseInvoices", "pay");
    if (!allowed) return { ok: false, error: "not_authorized" };
    try {
      const { assertOperationId, createChequeRecord, lookupOperation, recordOperation } = require("./installments-cheques.cjs");
      const opId = assertOperationId(command?.operationId);
      const branchId = String(command?.branchId || assignedBranchId(user) || readEffectiveCollection("branches").find((b) => b.isMain)?.id || "main");
      requireBranchAccess(user, branchId);
      const db = openDatabase();
      const identity = JSON.stringify({
        direction,
        chequeNumber: String(command?.chequeNumber || "").trim(),
        bankName: String(command?.bankName || "").trim(),
        partyId: String(command?.partyId || "").trim(),
        invoiceId: String(command?.invoiceId || "").trim(),
        branchId,
        amount: Number(command?.amount),
        dueDate: command?.dueDate,
        actorId: user.id,
      });
      const result = db.transaction(() => {
        const prior = lookupOperation(db, opId, "cheques:create", identity);
        if (prior) return { ok: true, replayed: true, cheque: prior.cheque };

        let invoiceNumber = "";
        if (command?.invoiceId) {
          const invCollection = direction === "incoming" ? "salesInvoices" : "purchaseInvoices";
          const inv = readEffectiveCollection(invCollection).find((item) => item.id === command.invoiceId);
          if (!inv) throw new Error("invoice_not_found");
          if (inv.cancelled) throw new Error("invoice_cancelled");
          const invPartyId = direction === "incoming" ? inv.customerId : inv.supplierId;
          if (command?.partyId && invPartyId && String(invPartyId) !== String(command.partyId).trim()) {
            throw new Error("cheque_invoice_party_mismatch");
          }
          requireBranchAccess(user, inv.branchId);
          invoiceNumber = inv.invoiceNumber || "";
        }
        const now = new Date().toISOString();
        const cheque = createChequeRecord({
          ...command,
          branchId,
          invoiceNumber,
          actor: user,
          now,
        });
        const cheques = readEffectiveCollection("cheques");
        const rows = { [`${STORE_PREFIX}cheques`]: JSON.stringify([cheque, ...cheques]) };
        appendChunkedRows("auditLogs", [{
          id: `audit_${crypto.randomUUID()}`,
          action: direction === "incoming" ? "invoice_sale_updated" : "invoice_purchase_updated",
          entityLabel: `شيك ${cheque.chequeNumber}`,
          userId: user.id,
          userName: user.name,
          timestamp: now,
          details: `تسجيل شيك ${direction === "incoming" ? "وارد" : "صادر"} بمبلغ ${cheque.amount} استحقاق ${cheque.dueDate}`,
        }], rows);
        persistStockOperation(db, rows, now);
        recordOperation(db, opId, "cheques:create", identity, { cheque }, now);
        return { ok: true, replayed: false, cheque };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) {
      return { ok: false, error: error?.message || "cheque_create_failed" };
    }
  });

  ipcMain.handle("cheques:deposit", (event, command = {}) => {
    const user = getSessionUser(event);
    if (!user || !sessionCanMutateModule(event, "salesInvoices", "receive")) return { ok: false, error: "not_authorized" };
    try {
      const { assertOperationId, transitionChequeRecord, lookupOperation, recordOperation } = require("./installments-cheques.cjs");
      const opId = assertOperationId(command?.operationId);
      const chequeId = String(command?.chequeId || "").trim();
      const db = openDatabase();
      const identity = JSON.stringify({ chequeId, note: String(command?.note || "").trim(), actorId: user.id });
      const result = db.transaction(() => {
        const prior = lookupOperation(db, opId, "cheques:deposit", identity);
        if (prior) return { ok: true, replayed: true, cheque: prior.cheque };
        const cheques = readEffectiveCollection("cheques");
        const idx = cheques.findIndex((c) => c.id === chequeId);
        if (idx === -1) throw new Error("cheque_not_found");
        requireBranchAccess(user, cheques[idx].branchId);
        const now = new Date().toISOString();
        const next = transitionChequeRecord(cheques[idx], "deposited", {
          actor: user,
          at: now,
          note: command?.note || "إيداع الشيك للتحصيل بالبنك",
        });
        const nextList = cheques.map((c, i) => (i === idx ? next : c));
        const rows = { [`${STORE_PREFIX}cheques`]: JSON.stringify(nextList) };
        persistStockOperation(db, rows, now);
        recordOperation(db, opId, "cheques:deposit", identity, { cheque: next }, now);
        return { ok: true, replayed: false, cheque: next };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) {
      return { ok: false, error: error?.message || "cheque_deposit_failed" };
    }
  });

  ipcMain.handle("cheques:clear", (event, command = {}) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    try {
      const {
        assertOperationId,
        transitionChequeRecord,
        allocatePaymentToSchedule,
        lookupOperation,
        recordOperation,
      } = require("./installments-cheques.cjs");
      const opId = assertOperationId(command?.operationId);
      const chequeId = String(command?.chequeId || "").trim();
      const db = openDatabase();
      const identity = JSON.stringify({ chequeId, note: String(command?.note || "").trim(), actorId: user.id });
      const result = db.transaction(() => {
        const prior = lookupOperation(db, opId, "cheques:clear", identity);
        if (prior) return { ok: true, replayed: true, ...prior };

        const cheques = readEffectiveCollection("cheques");
        const idx = cheques.findIndex((c) => c.id === chequeId);
        if (idx === -1) throw new Error("cheque_not_found");
        const cheque = cheques[idx];
        requireBranchAccess(user, cheque.branchId);
        const incoming = cheque.direction === "incoming";
        const allowed = incoming
          ? sessionCanMutateModule(event, "salesInvoices", "receive")
          : sessionCanMutateModule(event, "purchaseInvoices", "pay");
        if (!allowed) throw new Error("not_authorized");

        const now = new Date().toISOString();
        const dateIso = now.slice(0, 10);
        const rows = {};
        let updatedInvoice = null;
        let updatedSchedule = null;

        if (cheque.invoiceId) {
          const invCollection = incoming ? "salesInvoices" : "purchaseInvoices";
          const invoice = readEffectiveCollection(invCollection).find((inv) => inv.id === cheque.invoiceId);
          if (!invoice) throw new Error("invoice_not_found");
          if (invoice.cancelled) throw new Error("invoice_cancelled");
          requireBranchAccess(user, invoice.branchId);
          const applied = Math.min(cheque.amount, invoice.remaining);
          const over = moneySubtract(cheque.amount, applied);
          const nextRemaining = Math.max(0, moneySubtract(invoice.remaining, applied));
          const logEntry = {
            id: `pay_${opId}`,
            date: now,
            amount: cheque.amount,
            paymentMethod: "cheque",
            notes: `تحصيل شيك رقم ${cheque.chequeNumber} (${cheque.bankName})`,
            recordedByUserId: user.id,
            operationId: opId,
            chequeId: cheque.id,
          };
          if (incoming) {
            updatedInvoice = {
              ...invoice,
              amountReceived: moneyAdd(invoice.amountReceived ?? 0, applied),
              remaining: nextRemaining,
              overpayment: moneyAdd(invoice.overpayment ?? 0, over),
              status: nextRemaining === 0 ? "paid" : "partial",
              paymentLog: [...(invoice.paymentLog ?? []), logEntry],
              updatedAt: now,
            };
          } else {
            updatedInvoice = {
              ...invoice,
              amountPaid: moneyAdd(invoice.amountPaid ?? 0, applied),
              remaining: nextRemaining,
              overpayment: moneyAdd(invoice.overpayment ?? 0, over),
              status: nextRemaining === 0 ? "paid" : "partial",
              paymentLog: [...(invoice.paymentLog ?? []), logEntry],
              updatedAt: now,
            };
          }
          updateCanonicalRecords(invCollection, new Map([[updatedInvoice.id, updatedInvoice]]), rows);

          if (incoming) {
            const schedules = readEffectiveCollection("installmentSchedules");
            const sIdx = schedules.findIndex((s) => s.invoiceId === updatedInvoice.id);
            if (sIdx !== -1) {
              const allocRes = allocatePaymentToSchedule(schedules[sIdx], {
                amount: cheque.amount,
                paymentOperationId: opId,
                date: now,
                chequeId: cheque.id,
              });
              updatedSchedule = allocRes.schedule;
              rows[`${STORE_PREFIX}installmentSchedules`] = JSON.stringify(
                schedules.map((s, i) => (i === sIdx ? updatedSchedule : s)),
              );
            }
          }
        }

        const cashEntry = {
          id: `chqcash_${opId}`,
          amount: incoming ? cheque.amount : -cheque.amount,
          type: incoming ? "sales-receipt" : "purchase-payment",
          date: dateIso,
          createdAt: now,
          description: `${incoming ? "تحصيل شيك وارد" : "صرف شيك صادر"} رقم ${cheque.chequeNumber} (${cheque.bankName})`,
          branchId: cheque.branchId,
          shiftId: postingShift(user, cheque.branchId),
          referenceId: cheque.invoiceId || cheque.id,
          createdByUserId: user.id,
          paymentMethod: "cheque",
        };
        appendChunkedRows("cashEntries", [cashEntry], rows);
        appendChunkedRows("auditLogs", [{
          id: `chqaudit_${opId}`,
          action: incoming ? "invoice_sale_updated" : "invoice_purchase_updated",
          entityLabel: `شيك ${cheque.chequeNumber}`,
          userId: user.id,
          userName: user.name,
          timestamp: now,
          details: `تأكيد تسوية الشيك بمبلغ ${cheque.amount}`,
        }], rows);

        const nextCheque = transitionChequeRecord(cheque, "cleared", {
          actor: user,
          at: now,
          note: command?.note || "تم التحصيل والتسوية البنكية",
          extra: {
            clearedAt: now,
            clearingOperationId: opId,
            clearingCashEntryId: cashEntry.id,
          },
        });
        rows[`${STORE_PREFIX}cheques`] = JSON.stringify(cheques.map((c, i) => (i === idx ? nextCheque : c)));
        persistStockOperation(db, rows, now);
        const receipt = { cheque: nextCheque, invoice: updatedInvoice, schedule: updatedSchedule, cashEntry };
        recordOperation(db, opId, "cheques:clear", identity, receipt, now);
        return { ok: true, replayed: false, ...receipt };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) {
      return { ok: false, error: error?.message || "cheque_clear_failed" };
    }
  });

  ipcMain.handle("cheques:bounce", (event, command = {}) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    try {
      const {
        assertOperationId,
        transitionChequeRecord,
        reversePaymentFromSchedule,
        lookupOperation,
        recordOperation,
      } = require("./installments-cheques.cjs");
      const opId = assertOperationId(command?.operationId);
      const chequeId = String(command?.chequeId || "").trim();
      const db = openDatabase();
      const identity = JSON.stringify({ chequeId, note: String(command?.note || "").trim(), actorId: user.id });
      const result = db.transaction(() => {
        const prior = lookupOperation(db, opId, "cheques:bounce", identity);
        if (prior) return { ok: true, replayed: true, ...prior };

        const cheques = readEffectiveCollection("cheques");
        const idx = cheques.findIndex((c) => c.id === chequeId);
        if (idx === -1) throw new Error("cheque_not_found");
        const cheque = cheques[idx];
        requireBranchAccess(user, cheque.branchId);
        const incoming = cheque.direction === "incoming";
        const allowed = incoming
          ? sessionCanMutateModule(event, "salesInvoices", "receive")
          : sessionCanMutateModule(event, "purchaseInvoices", "pay");
        if (!allowed) throw new Error("not_authorized");

        const now = new Date().toISOString();
        const dateIso = now.slice(0, 10);
        const rows = {};
        let updatedInvoice = null;
        let updatedSchedule = null;
        let reversalCashEntry = null;

        if (cheque.status === "cleared") {
          reversalCashEntry = {
            id: `chqrev_${opId}`,
            amount: incoming ? -cheque.amount : cheque.amount,
            type: "adjustment",
            date: dateIso,
            createdAt: now,
            description: `عكس تسوية شيك مرتد رقم ${cheque.chequeNumber} (${cheque.bankName})`,
            branchId: cheque.branchId,
            shiftId: postingShift(user, cheque.branchId),
            referenceId: cheque.invoiceId || cheque.id,
            createdByUserId: user.id,
            paymentMethod: "cheque",
          };
          appendChunkedRows("cashEntries", [reversalCashEntry], rows);

          if (cheque.invoiceId) {
            const invCollection = incoming ? "salesInvoices" : "purchaseInvoices";
            const invoice = readEffectiveCollection(invCollection).find((inv) => inv.id === cheque.invoiceId);
            if (invoice && !invoice.cancelled) {
              const revLog = {
                id: `rev_${opId}`,
                date: now,
                amount: -cheque.amount,
                paymentMethod: "cheque",
                notes: `عكس شيك مرتد رقم ${cheque.chequeNumber}`,
                recordedByUserId: user.id,
                operationId: opId,
                chequeId: cheque.id,
              };
              if (incoming) {
                const overUndo = Math.min(cheque.amount, invoice.overpayment ?? 0);
                const recUndo = moneySubtract(cheque.amount, overUndo);
                const nextReceived = Math.max(0, moneySubtract(invoice.amountReceived ?? 0, recUndo));
                const nextOver = Math.max(0, moneySubtract(invoice.overpayment ?? 0, overUndo));
                const nextRemaining = moneyAdd(invoice.remaining ?? 0, recUndo);
                updatedInvoice = {
                  ...invoice,
                  amountReceived: nextReceived,
                  overpayment: nextOver,
                  remaining: nextRemaining,
                  status: nextRemaining === 0 ? "paid" : nextReceived === 0 ? "unpaid" : "partial",
                  paymentLog: [...(invoice.paymentLog ?? []), revLog],
                  updatedAt: now,
                };
              } else {
                const overUndo = Math.min(cheque.amount, invoice.overpayment ?? 0);
                const paidUndo = moneySubtract(cheque.amount, overUndo);
                const nextPaid = Math.max(0, moneySubtract(invoice.amountPaid ?? 0, paidUndo));
                const nextOver = Math.max(0, moneySubtract(invoice.overpayment ?? 0, overUndo));
                const nextRemaining = moneyAdd(invoice.remaining ?? 0, paidUndo);
                updatedInvoice = {
                  ...invoice,
                  amountPaid: nextPaid,
                  overpayment: nextOver,
                  remaining: nextRemaining,
                  status: nextRemaining === 0 ? "paid" : nextPaid === 0 ? "unpaid" : "partial",
                  paymentLog: [...(invoice.paymentLog ?? []), revLog],
                  updatedAt: now,
                };
              }
              updateCanonicalRecords(invCollection, new Map([[updatedInvoice.id, updatedInvoice]]), rows);

              if (incoming && cheque.clearingOperationId) {
                const schedules = readEffectiveCollection("installmentSchedules");
                const sIdx = schedules.findIndex((s) => s.invoiceId === updatedInvoice.id);
                if (sIdx !== -1) {
                  const revRes = reversePaymentFromSchedule(schedules[sIdx], cheque.clearingOperationId, {
                    reason: "cheque_bounced",
                    chequeId: cheque.id,
                    actorId: user.id,
                    at: now,
                  });
                  updatedSchedule = revRes.schedule;
                  rows[`${STORE_PREFIX}installmentSchedules`] = JSON.stringify(
                    schedules.map((s, i) => (i === sIdx ? updatedSchedule : s)),
                  );
                }
              }
            }
          }
        }

        appendChunkedRows("auditLogs", [{
          id: `chqbounce_${opId}`,
          action: incoming ? "invoice_sale_updated" : "invoice_purchase_updated",
          entityLabel: `شيك ${cheque.chequeNumber}`,
          userId: user.id,
          userName: user.name,
          timestamp: now,
          details: cheque.status === "cleared"
            ? `ارتداد شيك بعد التسوية وعكس مبلغ ${cheque.amount}`
            : `تسجيل ارتداد شيك قبل التسوية (${cheque.amount})`,
        }], rows);

        const nextCheque = transitionChequeRecord(cheque, "bounced", {
          actor: user,
          at: now,
          note: command?.note || "شيك مرتد",
          extra: {
            bouncedAt: now,
            ...(reversalCashEntry ? { reversalOperationId: opId, reversalCashEntryId: reversalCashEntry.id } : {}),
          },
        });
        rows[`${STORE_PREFIX}cheques`] = JSON.stringify(cheques.map((c, i) => (i === idx ? nextCheque : c)));
        persistStockOperation(db, rows, now);
        const receipt = { cheque: nextCheque, invoice: updatedInvoice, schedule: updatedSchedule, reversalCashEntry };
        recordOperation(db, opId, "cheques:bounce", identity, receipt, now);
        return { ok: true, replayed: false, ...receipt };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) {
      return { ok: false, error: error?.message || "cheque_bounce_failed" };
    }
  });

  ipcMain.handle("cheques:cancel", (event, command = {}) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    try {
      const { assertOperationId, transitionChequeRecord, lookupOperation, recordOperation } = require("./installments-cheques.cjs");
      const opId = assertOperationId(command?.operationId);
      const chequeId = String(command?.chequeId || "").trim();
      const db = openDatabase();
      const identity = JSON.stringify({ chequeId, note: String(command?.note || "").trim(), actorId: user.id });
      const result = db.transaction(() => {
        const prior = lookupOperation(db, opId, "cheques:cancel", identity);
        if (prior) return { ok: true, replayed: true, cheque: prior.cheque };
        const cheques = readEffectiveCollection("cheques");
        const idx = cheques.findIndex((c) => c.id === chequeId);
        if (idx === -1) throw new Error("cheque_not_found");
        requireBranchAccess(user, cheques[idx].branchId);
        const incoming = cheques[idx].direction === "incoming";
        const allowed = incoming
          ? sessionCanMutateModule(event, "salesInvoices", "receive")
          : sessionCanMutateModule(event, "purchaseInvoices", "pay");
        if (!allowed) throw new Error("not_authorized");
        const now = new Date().toISOString();
        const next = transitionChequeRecord(cheques[idx], "cancelled", {
          actor: user,
          at: now,
          note: command?.note || "إلغاء شيك قبل التحصيل",
        });
        const rows = { [`${STORE_PREFIX}cheques`]: JSON.stringify(cheques.map((c, i) => (i === idx ? next : c))) };
        persistStockOperation(db, rows, now);
        recordOperation(db, opId, "cheques:cancel", identity, { cheque: next }, now);
        return { ok: true, replayed: false, cheque: next };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) {
      return { ok: false, error: error?.message || "cheque_cancel_failed" };
    }
  });

  function persistedStockRows(db, names) {
    const select = db.prepare("SELECT key, value FROM kv_store WHERE key = ? OR substr(key, 1, ?) = ?");
    return Object.fromEntries(names.flatMap(name => {
      const key = `${STORE_PREFIX}${name}`;
      return select.all(key, key.length + 1, `${key}#`).map(row => [row.key, row.value]);
    }));
  }

  ipcMain.handle("stock:transfer", (event, command) => {
    if (!sessionCanMutateModule(event, "inventory", "transfers")) return { ok: false, error: "not_authorized" };
    if (!isAccountingModuleEnabled("inventory", true)) return { ok: false, error: "feature_not_licensed" };
    try {
      const db = openDatabase();
      const user = getSessionUser(event);
      const { operationId, fromBranchId, toBranchId, productId, quantity, unitConversion, date, notes } = command ?? {};
      if (typeof operationId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(operationId) ||
          typeof productId !== "string" || typeof fromBranchId !== "string" || typeof toBranchId !== "string" ||
          fromBranchId === toBranchId || !Number.isFinite(quantity) || quantity <= 0 ||
          !require("./calendar-date.cjs").isCalendarDate(date) || (notes !== undefined && typeof notes !== "string")) throw new Error("invalid_stock_transfer");
      requireBranchAccess(user, fromBranchId);
      requireBranchAccess(user, toBranchId);
      const result = db.transaction(() => {
        const transfers = readEffectiveCollection("stockTransfers");
        const stock = readEffectiveCollection("branchStocks");
        const previous = transfers.find(row => row.id === operationId);
        if (previous) {
          if (previous.createdByUserId !== user.id || previous.fromBranchId !== fromBranchId || previous.toBranchId !== toBranchId ||
              previous.productId !== productId || previous.quantity !== quantity || previous.date !== date || previous.notes !== notes ||
              previous.unitConversion?.unitId !== unitConversion?.unitId ||
              previous.unitConversion?.baseQuantity !== unitConversion?.baseQuantity) throw new Error("stock_transfer_conflict");
          return { ok: true, transfer: previous, replayed: true,
            committedRows: persistedStockRows(db, ["stockTransfers", "branchStocks", "auditLogs", "stockMovements"]), branchStocks: stock };
        }
        const branches = readEffectiveCollection("branches");
        if (![fromBranchId, toBranchId].every(id => branches.some(branch => branch.id === id && branch.active !== false))) throw new Error("branch_not_found");
        const product = readEffectiveCollection("products").find(row => row.id === productId && !row.archived);
        if (!product) throw new Error("product_not_found");
        const units = require("./inventory-units.cjs");
        const timestamp = new Date().toISOString();
        const unit = units.captureLineUnit(product, { quantity, unitConversion });
        const delta = units.lineBaseUnits(product, { quantity, ...unit });
        for (const [branchId, direction] of [[fromBranchId, -1], [toBranchId, 1]]) {
          const index = stock.findIndex(row => row.productId === productId && row.branchId === branchId);
          const previous = index < 0 ? { branchId, productId, quantity: 0 } : stock[index];
          const next = { ...units.changeStockBaseUnits(product, previous, direction * delta), updatedAt: timestamp };
          if (index < 0) stock.push(next);
          else stock[index] = next;
        }
        const sequence = transfers.reduce((max, row) => Math.max(max, Number(/^TR-(\d+)$/.exec(row.transferNumber)?.[1] || 0)), 0) + 1;
        const transfer = { id: operationId, transferNumber: `TR-${String(sequence).padStart(5, "0")}`, fromBranchId, toBranchId,
          productId, productName: product.name, quantity, ...unit, date, notes, status: "completed", createdAt: timestamp, createdByUserId: user.id };
        const rows = { [`${STORE_PREFIX}stockTransfers`]: JSON.stringify([transfer, ...transfers]) };
        writeWholeChunkedRows("branchStocks", stock, rows);
        appendChunkedRows("stockMovements", [fromBranchId, toBranchId].map((branchId, index) => ({
          id: `mov_${crypto.randomUUID()}`, productId, productName: product.name, branchId,
          referenceId: transfer.id, referenceType: "transfer", quantity: index ? quantity : -quantity, ...unit,
          piecesPerUnit: product.piecesPerUnit, date,
          type: index ? "adjustment-in" : "adjustment-out", reason: transfer.transferNumber,
        })), rows);
        writeWholeChunkedRows("auditLogs", [{ id: `audit_${crypto.randomUUID()}`, action: "stock_transfer_created", entityLabel: transfer.transferNumber,
          timestamp, userId: user.id, userName: user.name }, ...readEffectiveCollection("auditLogs")].slice(0, 1000), rows);
        persistStockOperation(db, rows, timestamp, command);
        return { ok: true, transfer, committedRows: rows, branchStocks: stock };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      return { ...result, revision: financialRevision };
    } catch (error) { return { ok: false, error: error.message || "stock_transfer_failed" }; }
  });

  ipcMain.handle("stock:apply-take", (event, command) => {
    if (!sessionCanMutateModule(event, "inventory", "stocktakes")) return { ok: false, error: "not_authorized" };
    if (!isAccountingModuleEnabled("stocktakes", false)) return { ok: false, error: "feature_not_licensed" };
    try {
      const db = openDatabase();
      const user = getSessionUser(event);
      const { id, counts } = command ?? {};
      if (typeof id !== "string" || !Array.isArray(counts)) throw new Error("invalid_stocktake");
      const result = db.transaction(() => {
        const takes = readEffectiveCollection("stocktakes");
        const take = takes.find(row => row.id === id);
        if (!take) throw new Error("stocktake_not_found");
        const branches = readEffectiveCollection("branches");
        const branchId = take.branchId || branches.find(branch => branch.isMain)?.id;
        if (!branches.some(branch => branch.id === branchId && branch.active !== false)) throw new Error("branch_not_found");
        requireBranchAccess(user, branchId);
        const countsById = new Map(counts.map(item => [item.productId, item]));
        if (countsById.size !== counts.length || counts.length !== take.items.length || take.items.some(item => !countsById.has(item.productId))) throw new Error("invalid_stocktake");
        const items = take.items.map(item => {
          const count = countsById.get(item.productId);
          const { countedQty, countedLoose } = count;
          if (![countedQty, countedLoose].every(value => value == null || (Number.isFinite(value) && value >= 0))) throw new Error("invalid_stocktake");
          return { ...item, countedQty: countedQty ?? null, ...(countedLoose === undefined ? {} : { countedLoose }) };
        });
        const stock = readEffectiveCollection("branchStocks");
        const products = new Map(readEffectiveCollection("products").map(row => [row.id, row]));
        const currentProducts = itemList => itemList.flatMap(item => {
          const product = products.get(item.productId);
          return product ? [{ id: product.id, quantity: product.quantity, looseQuantity: product.looseQuantity }] : [];
        });
        if (take.status === "applied") {
          if (JSON.stringify(take.items) !== JSON.stringify(items)) throw new Error("stocktake_already_applied");
          return { ok: true, stocktakes: takes, branchStocks: stock, productPatches: currentProducts(items),
            committedRows: persistedStockRows(db, ["stocktakes", "products", "branchStocks", "stockMovements"]), replayed: true };
        }
        const units = require("./inventory-units.cjs");
        const timestamp = new Date().toISOString();
        const updates = new Map(), movements = [];
        const stockIndices = new Map(stock.flatMap((row, index) => row.branchId === branchId ? [[row.productId, index]] : []));
        for (const item of items) {
          if (item.countedQty === null && item.countedLoose == null) continue;
          const product = products.get(item.productId);
          if (!product || product.archived) throw new Error("product_not_found");
          const index = stockIndices.get(product.id);
          const before = stock[index] || { branchId, productId: product.id, quantity: 0 };
          const pieces = units.pieceCount(product);
          if (before.quantity !== item.systemQty || (before.looseQuantity ?? 0) !== (item.systemLoose ?? 0) ||
              (product.piecesPerUnit ?? 0) !== (item.piecesPerUnit ?? 0)) throw new Error("stocktake_stock_changed");
          const after = { ...before, quantity: item.countedQty ?? before.quantity, looseQuantity: item.countedLoose ?? before.looseQuantity ?? 0, updatedAt: timestamp };
          if (product.piecesPerUnit && !Number.isSafeInteger(after.quantity)) throw new Error("invalid_piece_quantity");
          const delta = moneySubtract(units.stockBaseUnits(product, after), units.stockBaseUnits(product, before));
          if (delta === 0) continue;
          const patched = units.changeStockBaseUnits(product, product, delta);
          products.set(product.id, patched);
          updates.set(product.id, patched);
          if (index === undefined) stock.push(after);
          else stock[index] = after;
          movements.push({ id: `mov_${crypto.randomUUID()}`, productId: product.id, productName: product.name, branchId,
            type: delta > 0 ? "adjustment-in" : "adjustment-out", quantity: moneySubtract(after.quantity, before.quantity),
            ...(product.piecesPerUnit ? { looseDelta: moneySubtract(after.looseQuantity, before.looseQuantity ?? 0), piecesPerUnit: pieces } : {}),
            referenceType: "stocktake", referenceId: id, date: take.date, reason: "Stocktake",
          });
        }
        const stocktakes = takes.map(row => row.id === id ? { ...take, branchId, items, status: "applied", appliedAt: timestamp } : row);
        const rows = { [`${STORE_PREFIX}stocktakes`]: JSON.stringify(stocktakes) };
        if (updates.size) {
          try { queryProjection.ensureEntity(db, "products"); } catch { queryProjection.rebuildEntity(db, "products"); }
          updateCatalogProducts(updates, rows);
          writeWholeChunkedRows("branchStocks", stock, rows);
          appendChunkedRows("stockMovements", movements, rows);
        }
        persistStockOperation(db, rows, timestamp, command);
        return { ok: true, stocktakes, branchStocks: stock, productPatches: currentProducts([...updates.values()].map(product => ({ productId: product.id }))), movements, committedRows: rows };
      }).immediate();
      if (!result.replayed) financialRevision += 1;
      const view = branchStorageView(user, storageGet);
      if (view) {
        result.stocktakes = result.stocktakes.filter(row => view.visible("stocktakes", row));
        result.branchStocks = result.branchStocks.filter(row => view.visible("branchStocks", row));
        result.productPatches = productPatchesForRenderer(user, result.productPatches, result.branchStocks);
        result.committedRows = committedRowsForRenderer(user, result.committedRows);
      }
      return { ...result, revision: financialRevision };
    } catch (error) { return { ok: false, error: error.message || "stocktake_apply_failed" }; }
  });

  ipcMain.handle("sales:create", (event, command) => {
    const saleTraceStarted = performance.now();
    let saleTraceLast = saleTraceStarted;
    const saleTimings = {};
    const markSaleStage = (name) => {
      const now = performance.now();
      saleTimings[name] = Number((now - saleTraceLast).toFixed(3));
      saleTraceLast = now;
    };
    if (!sessionCanMutateModule(event, "salesInvoices", "add")) return { ok: false, error: "not_authorized" };
    if (!projectionQueriesAvailable()) return { ok: false, error: "projection_upgrade_required" };
    if (command?.recoverOperationId !== undefined) {
      try { return recoverInvoiceCreate(event, "sale", command.recoverOperationId); }
      catch { return { ok: false, error: "invoice_recovery_failed" }; }
    }
    const user = getSessionUser(event);
    const input = command?.invoice;
    if (!user || !input || typeof input !== "object") return { ok: false, error: "invalid_sale" };
    if (input.paymentType === "account" && !input.collectOnDelivery && !isFeatureLicensed("creditSales")) {
      return { ok: false, error: "feature_not_licensed" };
    }
    if (((input.deliveryMethod && input.deliveryMethod !== "pickup") || command?.deliveryOrder) && !isFeatureLicensed("shippingManagement")) {
      return { ok: false, error: "feature_not_licensed" };
    }
    if (command?.customerCredit) return { ok: false, error: "customer_balance_payment_removed" };
    if (!["cash", "card", "instapay", "vodafone"].includes(input.paymentMethod || "cash")) return { ok: false, error: "payment_method_unavailable" };
    const requestedLines = Array.isArray(input.lines) ? input.lines : [];
    if (!requestedLines.length || requestedLines.length > 500) return { ok: false, error: "invalid_lines" };
    if (requestedLines.some(line => line?.sahlPriceTier !== undefined) && !isAccountingModuleEnabled("multiSalePrices")) {
      return { ok: false, error: "feature_not_licensed" };
    }

    try {
      assertMoney(command);
      const db = openDatabase();
      const operation = invoiceOperation(db, "sale", user.id, command);
      const previousReceipt = operation?.read();
      if (previousReceipt) return replayInvoiceCreate("sale", db, previousReceipt, user);
      queryProjection.ensureEntity(db, "products");
      queryProjection.ensureEntity(db, "customers");
      queryProjection.ensureEntity(db, "salesInvoices");
      const { assertWalkInSale, WALK_IN_CUSTOMER } = require("./pos-walk-in.cjs");
      const walkIn = input.customerId === WALK_IN_CUSTOMER.id;
      const customer = walkIn ? WALK_IN_CUSTOMER : queryProjection.catalogDetail(db, "customers", String(input.customerId || ""));
      if (!customer || customer.archived) return { ok: false, error: "customer_not_found" };
      const quotationId = String(command?.quotationId || "");
      if (quotationId && !isAccountingModuleEnabled("quotations", false)) return { ok: false, error: "feature_not_licensed" };
      const quotations = quotationId ? readJsonKey(`${STORE_PREFIX}quotations`, []) : [];
      const quotation = quotationId ? quotations.find(row => row.id === quotationId) : null;
      if (quotationId && (!quotation || quotation.status === "converted")) return { ok: false, error: "quotation_unavailable" };

      const productDetails = new Map();
      const lines = requestedLines.map((raw, index) => {
        const productId = String(raw?.productId || "");
        if (!productDetails.has(productId)) productDetails.set(productId, queryProjection.catalogDetail(db, "products", productId));
        const product = productDetails.get(productId);
        const quantity = Number(raw?.quantity);
        const price = Number(raw?.price);
        if (!product || product.archived || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0) {
          throw new Error("invalid_sale_line");
        }
        require("./sahl-sale-price.cjs").assertSahlPriceTier(raw, product);
        const units = require("./inventory-units.cjs");
        const unit = units.captureLineUnit(product, { ...raw, quantity });
        return {
          ...raw,
          ...unit,
          id: String(raw?.id || `line_${crypto.randomUUID()}`),
          productId,
          productName: product.name,
          partNumber: product.partNumber,
          partBrand: product.partBrand,
          warrantyMonths: product.warrantyMonths,
          quantity,
          price,
          costPrice: units.saleLineCost(product, { ...raw, ...unit, quantity }),
          subtotal: moneyMultiply(quantity, price),
          priceType: raw?.priceType === "retail" ? "retail" : "wholesale",
          isRetailUnit: Boolean(raw?.isRetailUnit) || undefined,
        };
      });
      const discount = Number(input.discount) || 0;
      const shippingFee = Number(input.shippingFee) || 0;
      const taxTotals = input.vat === undefined ? undefined
        : require("./sales-totals.cjs").calculateSalesTotals(lines, discount, shippingFee, input.vat);
      const itemsNetFallback = Math.max(0, moneySubtract(moneySum(lines.map((line) => line.subtotal)), discount));
      const calculatedTotal = taxTotals?.invoiceNet ?? moneyAdd(itemsNetFallback, shippingFee);
      if (!Number.isFinite(calculatedTotal) || !Number.isFinite(input.total) || !Number.isFinite(input.amountReceived) || input.amountReceived < 0 || Number(input.overpayment ?? 0) < 0 || discount < 0 || shippingFee < 0 || calculatedTotal < 0 || calculatedTotal !== input.total) {
        return { ok: false, error: "invalid_total" };
      }

      const createdAt = new Date().toISOString();
      const date = input.date === undefined ? createdAt.slice(0, 10) : input.date;
      const { isCalendarDate } = require("./calendar-date.cjs");
      if (!isCalendarDate(date)) throw new Error("invalid_sale_date");
      if (input.discountCodeId) {
        const discountSettings = readJsonKey(`${STORE_PREFIX}settings`, {});
        const codes = Array.isArray(discountSettings?.discountCodes) ? discountSettings.discountCodes : [];
        const code = codes.find((item) => String(item?.id || "") === String(input.discountCodeId));
        if (!code || !code.active) throw new Error("discount_code_unavailable");
        if (String(input.discountCode || "").trim().toUpperCase().replace(/\s+/g, "") !== String(code.code || "").trim().toUpperCase().replace(/\s+/g, "")) {
          throw new Error("discount_code_unavailable");
        }
        if ((code.startsAt && date < code.startsAt) || (code.expiresAt && date > code.expiresAt)) {
          throw new Error("discount_code_unavailable");
        }
        const subtotal = moneySum(lines.map(line=>line.subtotal));
        if (Number(code.minOrderTotal) > 0 && subtotal < Number(code.minOrderTotal)) {
          throw new Error("discount_code_unavailable");
        }
        const salePriceType = lines.length > 0 && lines.every((line) => line.priceType === "retail") ? "retail" : "wholesale";
        if (Array.isArray(code.allowedPriceTypes) && code.allowedPriceTypes.length > 0 && !code.allowedPriceTypes.includes(salePriceType)) {
          throw new Error("discount_code_unavailable");
        }
        const rawDiscount = code.type === "percentage" ? require("./decimal-money.cjs").moneyProportion(subtotal,Number(code.value || 0),100) : Number(code.value || 0);
        const expectedDiscount = Math.min(subtotal, Math.max(0, Number(code.maxDiscount) > 0 ? Math.min(rawDiscount, Number(code.maxDiscount)) : rawDiscount));
        if (Math.abs(expectedDiscount - discount) > 0.01) throw new Error("discount_code_value_changed");

        const { totalUses, customerUses } = queryProjection.discountCodeUsage(db, code.id, customer.id);
        if (Number(code.usageLimit) > 0 && totalUses >= Number(code.usageLimit)) throw new Error("discount_code_limit_reached");
        if (Number(code.perCustomerLimit) > 0 && customerUses >= Number(code.perCustomerLimit)) throw new Error("discount_code_customer_limit_reached");
      }
      const invoiceId = String(command?.invoiceId || `sal_${crypto.randomUUID()}`);
      const existingId = db.prepare("SELECT 1 present FROM pf_query_records WHERE entity='salesInvoices' AND id=?").get(invoiceId);
      if (existingId) return { ok: false, error: "duplicate_sale" };
      const amountReceivedInput = input.collectOnDelivery ? 0 : Math.max(0, Number(input.amountReceived) || 0);
      const overpaymentInput = input.collectOnDelivery ? 0 : Math.max(0, Number(input.overpayment) || 0);
      const tender = splitSalesTender(calculatedTotal, amountReceivedInput, overpaymentInput, input.collectOnDelivery);
      assertWalkInSale(input, tender);
      if (walkIn && (command.deliveryOrder || command.quotationId)) throw new Error("walk_in_requires_paid_pickup");
      const initialPaid = tender.collected;
      const hasDeferredBalance = !input.collectOnDelivery && tender.remaining > 0;
      const expectedCollectionMethod = hasDeferredBalance ? input.expectedCollectionMethod : undefined;
      const paymentDueDate = hasDeferredBalance || input.expectedCollectionMethod === undefined ? input.paymentDueDate : undefined;
      if (expectedCollectionMethod !== undefined) {
        if (input.paymentType !== "account" || !["cash", "card", "instapay", "vodafone"].includes(expectedCollectionMethod)) {
          return { ok: false, error: "payment_method_unavailable" };
        }
        if (!isCalendarDate(paymentDueDate) || paymentDueDate < date) {
          return { ok: false, error: "invalid_sale_due_date" };
        }
      }
      markSaleStage("validationAndCatalogMs");

      const rows = {};
      const productUpdates = new Map();
      const soldByProduct = new Map();
      for (const line of lines) {
        const product = productDetails.get(line.productId);
        const previous = productUpdates.get(line.productId) || product;
        const units=require('./inventory-units.cjs');
        const requestedBase=units.lineBaseUnits(product,line);
        if(requestedBase>units.stockBaseUnits(product,previous))throw new Error('insufficient_stock');
        const next=units.changeStockBaseUnits(product,previous,-requestedBase);
        productUpdates.set(line.productId,next);
        soldByProduct.set(line.productId, moneyAdd(soldByProduct.get(line.productId) || 0, requestedBase));
      }
      updateCatalogProducts(productUpdates, rows);
      markSaleStage("productStockMs");

      const branches = readJsonKey(`${STORE_PREFIX}branches`, []);
      const defaultBranch = branches.find(branch => branch.id === user.branchId && branch.active !== false)
        || branches.find(branch => branch.isMain && branch.active !== false)
        || branches.find(branch => branch.active !== false);
      const branchId = String(input.branchId || defaultBranch?.id || "");
      requireBranchAccess(user, branchId);
      if (branchId && !branches.some(branch => branch.id === branchId && branch.active !== false)) throw new Error("branch_not_found");
      const shiftId = postingShift(user, branchId, command?.shiftId || input.shiftId);
      if (walkIn && !shiftId) throw new Error("shift_not_open");
      const branchStockPatches = branchId
        ? updateBranchStockRows(branchId, soldByProduct, rows, createdAt, productDetails)
        : [];
      markSaleStage("branchStockMs");

      markSaleStage("customerDuesMs");

      let invoiceNumber = "";
      let invoice;
      const movements = [];
      const cashEntries = [];
      const auditEntries = [];
      const tx = db.transaction(() => {
        invoiceNumber = require("./sales-numbering.cjs").allocateSalesNumber(db, createdAt);
        markSaleStage("invoiceSequenceMs");

        const paid = tender.paid;
        const remaining = tender.remaining;
        const printSettings = readJsonKey(`${STORE_PREFIX}settings`, {});
        const printTemplate = require("./print-template.cjs").snapshotPrintTemplates(printSettings);
        invoice = {
          ...input,
          printTemplate,
          id: invoiceId,
          invoiceNumber,
          branchId: branchId || undefined,
          branchName: input.branchName || branches.find(branch => branch.id === branchId)?.name,
          date,
          customerId: customer.id,
          customerName: customer.name,
          lines,
          total: calculatedTotal,
          vat: taxTotals?.vat,
          amountReceived: paid,
          expectedCollectionMethod,
          paymentDueDate,
          overpayment: tender.overpayment || undefined,
          status: remaining === 0 ? "paid" : paid > 0 ? "partial" : "unpaid",
          remaining,
          createdByUserId: user.id,
          shiftId,
          createdAt,
          paymentLog: [
            ...(initialPaid > 0 ? [{ id: `slog_${crypto.randomUUID()}`, date, amount: initialPaid, paymentMethod: input.paymentMethod || "cash" }] : []),
          ],
        };
        appendChunkedRows("salesInvoices", [invoice], rows);
        markSaleStage("canonicalInvoiceAppendMs");
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index];
          movements.push({ id: `mov_s_${crypto.randomUUID()}`, productId: line.productId, productName: line.productName, type: "sale", quantity: -line.quantity, isRetailUnit:line.isRetailUnit, unit: line.unitConversion ? line.unit : undefined, unitConversion: line.unitConversion, piecesPerUnit:productDetails.get(line.productId)?.piecesPerUnit, reason: `فاتورة مبيعات ${invoiceNumber}`, referenceId: invoiceId, referenceType: "sale", branchId, date });
        }
        appendChunkedRows("stockMovements", movements, rows);
        markSaleStage("stockMovementAppendMs");
        if (initialPaid > 0) {
          cashEntries.push({ id: `cash_s_${crypto.randomUUID()}`, type: "sales-receipt", amount: initialPaid, description: `تحصيل فاتورة مبيعات ${invoiceNumber} — ${customer.name}`, referenceId: invoiceId, date, paymentMethod: input.paymentMethod, createdByUserId: user.id, shiftId, createdAt });
          appendChunkedRows("cashEntries", cashEntries, rows);
        }
        markSaleStage("cashAppendMs");
        auditEntries.push({ id: `audit_${crypto.randomUUID()}`, action: "invoice_sale_created", entityLabel: `${invoiceNumber} — ${customer.name}`, userId: user.id, userName: user.name, timestamp: createdAt, details: `الإجمالي: ${calculatedTotal}` });
        const audit = readJsonKey(`${STORE_PREFIX}auditLogs`, []);
        writeWholeChunkedRows("auditLogs", [...auditEntries, ...audit].slice(0, 1000), rows);
        if (command?.deliveryOrder) {
          const orders = readJsonKey(`${STORE_PREFIX}deliveryOrders`, []);
          rows[`${STORE_PREFIX}deliveryOrders`] = JSON.stringify([{ ...command.deliveryOrder, invoiceId, invoiceNumber }, ...orders.filter((order) => order?.id !== command.deliveryOrder.id)]);
        }
        if (quotationId) {
          writeWholeChunkedRows("quotations", quotations.map(row => row.id === quotationId ? { ...row, status: "converted", convertedInvoiceId: invoiceId } : row), rows);
        }
        assertMoney(invoice);
        assertMoney([...productUpdates.values()]);
        assertMoney(cashEntries);
        assertPendingAccountingIntegrity(rows);
        markSaleStage("auditAndDeliveryMs");
        const previousProjectionRows = queryProjection.captureChangedEntities(db, rows);
        markSaleStage("projectionCaptureMs");
        const injectedStage = HW_E2E ? String(command?.failureStage || process.env.PARTFLOW_HARDENING_FAIL_SALE_STAGE || "") : "";
        const inject = (stage) => { if (injectedStage === stage) throw new Error(`Injected sale failure: ${stage}`); };
        const pendingRows = Object.entries(rows);
        const writeGroup = (names) => {
          for (const [key, value] of pendingRows) {
            if (names.some((name) => key === `${STORE_PREFIX}${name}` || key.startsWith(`${STORE_PREFIX}${name}#`))) {
              getStmtSet().run(key, value, createdAt);
            }
          }
        };
        inject("before_sale_persistence");
        writeGroup(["salesInvoices"]);
        inject("after_sale_record");
        writeGroup(["products", "branchStocks", "stockMovements"]);
        inject("during_stock_update");
        inject("before_cash_update");
        writeGroup(["cashEntries"]);
        inject("after_cash_update");
        writeGroup(["auditLogs", "deliveryOrders", "quotations"]);
        markSaleStage("canonicalSqlWritesMs");
        inject("before_projection");
        queryProjection.syncChangedEntities(db, rows, previousProjectionRows);
        // A legacy collection can become chunked during this sale. Its old
        // rows have no physical chunk to diff; rebuild only affected indexes
        // inside the transaction before publishing the allocated number.
        let saleProjectionRebuilt = false;
        for (const entity of ["products", "salesInvoices", "stockMovements", "cashEntries", ...(quotationId ? ["quotations"] : [])]) {
          try { queryProjection.ensureEntity(db, entity); }
          catch { queryProjection.rebuildEntity(db, entity); saleProjectionRebuilt = true; }
        }
        if (saleProjectionRebuilt) queryProjection.adoptCurrentProjection(db);
        operation?.record(invoice);
        markSaleStage("projectionAndDashboardSyncMs");
        inject("before_commit");
      });
      const transactionStarted = performance.now();
      tx.immediate();
      financialRevision += 1;
      if (HW_E2E && command.failureStage === "after_commit_before_response") {
        return { ok: false, error: "invoice_reply_lost" };
      }
      saleTimings.transactionAndCommitMs = Number((performance.now() - transactionStarted).toFixed(3));
      saleTimings.mainTotalMs = Number((performance.now() - saleTraceStarted).toFixed(3));
      if (HW_E2E && process.env.PARTFLOW_PHASE14A_TRACE === "1") {
        const traceLine = JSON.stringify({ at: new Date().toISOString(), invoiceNumber, ...saleTimings });
        console.error(`[phase14a:sale-timing] ${traceLine}`);
        if (process.env.PARTFLOW_PHASE14A_TRACE_PATH) {
          fs.appendFileSync(process.env.PARTFLOW_PHASE14A_TRACE_PATH, `${traceLine}\n`);
        }
      }
      // Product, branch-stock and audit state are returned as bounded semantic
      // patches below. Sending their serialized storage chunks as well made
      // Chromium retain large IPC backing buffers outside V8's reported heap;
      // repeated POS use therefore exhausted renderer working set while the JS
      // heap appeared flat. Delivery orders have no bounded patch yet and are
      // uncommon, so keep only that row when shipping changed.
      const committedRows = command?.deliveryOrder && rows[`${STORE_PREFIX}deliveryOrders`]
        ? { [`${STORE_PREFIX}deliveryOrders`]: rows[`${STORE_PREFIX}deliveryOrders`] }
        : {};
      // A catalog product can include a large embedded image. Returning the
      // complete updated row on every sale leaves structured-clone backing
      // storage resident in Chromium even after V8 has collected the object.
      // The renderer only needs the stock fields changed by this transaction.
      const productPatches = [...productUpdates.values()].map((product) => ({
        id: product.id,
        quantity: product.quantity,
        ...(product.looseQuantity === undefined ? {} : { looseQuantity: product.looseQuantity }),
      }));
      if (typeof einvoicingController !== "undefined") einvoicingController?.enqueueSaleIfEnabled(invoice);
      return { ok: true, revision: financialRevision, invoice, productPatches: productPatchesForRenderer(user, productPatches, branchStockPatches), branchStockPatches, cashEntries, movements, auditEntries, committedRows: committedRowsForRenderer(user, committedRows), timings: HW_E2E ? saleTimings : undefined };
    } catch (error) {
      if (HW_E2E) console.error("[sales:create] rejected:", error?.message || error);
      const known = new Set([
        "invalid_sale_line", "invalid_total", "invalid_sales_vat", "invalid_sahl_price_tier", "insufficient_stock", "insufficient_branch_stock",
        "branch_stock_missing", "branch_not_found", "shift_access_denied", "shift_not_open",
        "product_not_found", "customer_not_found", "walk_in_requires_paid_pickup",
        "discount_code_unavailable", "discount_code_value_changed", "discount_code_limit_reached",
        "discount_code_customer_limit_reached", "invalid_invoice_operation", "invoice_operation_conflict", "branch_access_denied",
      ]);
      return { ok: false, error: known.has(error?.message) ? error.message : "sale_failed" };
    }
  });

  ipcMain.handle("sales:commit", (event, entries) => {
    if (!sessionCanMutateModule(event, "salesInvoices", "add")) return false;
    if (!entries || typeof entries !== "object") return false;
    const user = getSessionUser(event);
    const rows = Object.entries(entries);
    if (rows.length === 0) return false;
    if (
      ["salesInvoices", "products", "cashEntries", "auditLogs"].some(
        (name) => !Object.hasOwn(entries, `${STORE_PREFIX}${name}#meta`),
      )
    ) return false;
    if (
      rows.some(
        ([key, value]) =>
          typeof value !== "string" ||
          !SALE_COMMIT_PREFIXES.some(
            (prefix) => key === prefix || key.startsWith(`${prefix}#`),
          ) ||
          !isRendererStorageKey(key) ||
          !canMutateRendererStorage(event, key) ||
          !mayWriteRendererStorageKey(user, key),
      )
    ) {
      return false;
    }
    try {
      const failAfter = Number.parseInt(
        HW_E2E
          ? process.env.PARTFLOW_HARDENING_FAIL_SALE_COMMIT_AFTER_WRITES || "0"
          : "0",
        10,
      );
      const failCollection = HW_E2E
        ? process.env.PARTFLOW_HARDENING_FAIL_SALE_COMMIT_AFTER_COLLECTION
        : undefined;
      let writes = 0;
      const db = openDatabase();
      return db.transaction(() => {
        const allowed = authorizedRendererRows(event, entries);
        if (!assignedBranchId(user) && Object.keys(allowed).length !== rows.length) return false;
        assertPendingAccountingIntegrity(allowed);
        const previousProjectionRows = queryProjection.captureChangedEntities(db, allowed);
        for (const [key, value] of Object.entries(allowed)) {
          getStmtSet().run(
            String(key),
            normalizeRendererStorageValue(key, value),
            new Date().toISOString(),
          );
          writes += 1;
          if (
            (failAfter > 0 && writes >= failAfter) ||
            (failCollection && (
              key === `${STORE_PREFIX}${failCollection}` ||
              key.startsWith(`${STORE_PREFIX}${failCollection}#`)
            ))
          ) {
            throw new Error("Injected sale commit failure");
          }
        }
        queryProjection.syncChangedEntities(db, allowed, previousProjectionRows);
        return true;
      }).immediate();
    } catch (error) {
      if (HW_E2E) console.error("[sales:commit] rejected:", error?.message || error);
      return false;
    }
  });

  ipcMain.handle("storage:export", (event) => {
    if (!hasOwnerSession(event)) {
      return { version: 1, timestamp: new Date().toISOString(), rows: [] };
    }
    // SECURITY: Export only renderer-owned app data and redact credential hashes.
    const rows = openDatabase()
      .prepare(
        "SELECT key, value, updated_at FROM kv_store WHERE key LIKE ? ORDER BY key",
      )
      .all(`${STORE_PREFIX}%`)
      .filter((row) => isRendererStorageKey(row.key))
      .map(redactStorageRowForExport);
    return { version: 1, timestamp: new Date().toISOString(), rows };
  });
  ipcMain.handle("storage:import", (event, payload) => {
    if (!hasOwnerSession(event) || !payload || !Array.isArray(payload.rows))
      return { ok: false };
    try {
      const entries = {};
      for (const row of payload.rows) {
        if (!row || typeof row.key !== "string" || typeof row.value !== "string" || Object.hasOwn(entries, row.key)) {
          return { ok: false, error: "invalid_backup_rows" };
        }
        entries[row.key] = row.value;
      }
      const allowed = authorizedRendererRows(event, entries);
      if (Object.keys(allowed).length !== payload.rows.length) return { ok: false, error: "not_authorized" };
      const trialImportGate = getTrialRuntime().enforceBatchQuotas(allowed, readEffectiveCollection, STORE_PREFIX);
      if (!trialImportGate.allowed) {
        return { ok: false, error: trialImportGate.code || "TRIAL_QUOTA_EXCEEDED" };
      }
      assertPendingAccountingIntegrity(allowed);
      const insert = openDatabase().prepare(
        "INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      );
      openDatabase().transaction(() => {
        for (const row of payload.rows) insert.run(row.key, allowed[row.key], row.updated_at || new Date().toISOString());
        queryProjection.invalidateChangedEntities(openDatabase(), allowed);
      })();
      trialImportGate.onCommitted?.();
      cleanupMfaForMissingUsers();
      return { ok: true };
    } catch {
      return { ok: false, error: "invalid_backup" };
    }
  });

  ipcMain.handle("license:get-machine-code", () => getMachineCode());
  ipcMain.handle("license:get-status", () => {
    const started = performance.now();
    const status = getLicenseStatus();
    phase9Record("license-verification", started, { state: status?.state });
    return status;
  });
  ipcMain.handle("license:get-referral", (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    return getReferralInfoOnline();
  });
  ipcMain.handle("license:get-commerce-sync-status", (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    const lastError = storageGet(COMMERCE_SYNC_ERROR_KEY);
    return {
      ok: true,
      lastSyncedAt: storageGet(COMMERCE_SYNC_AT_KEY),
      lastError: lastError ? JSON.parse(lastError) : null,
      publisherId: getCommercePublisher().publisherId,
    };
  });
  ipcMain.handle("license:get-mobile-link-status", (event) => {
    const user = getSessionUser(event);
    if (!user) return { ok: false, error: "not_authorized" };
    return {
      ok: true,
      allowedRole: canManageMobileCompanion(user),
      featureLicensed: isMobileCompanionFeatureLicensed(),
      twoFactorLicensed: isMfaFeatureLicensed(),
      mfaEnabled: Boolean(getMfaRecord(user.id)?.enabled),
      role: user.role === "owner" ? "owner" : "supervisor",
    };
  });
  ipcMain.handle("license:create-mobile-pairing", (event, payload) =>
    createMobilePairingOnline(event, payload),
  );
  // ── Cloud archive ────────────────────────────────────────────────────
  function prepareOwnerCloudRestore(event, state) {
    return prepareCloudArchiveRestore(state, {
      user: getSessionUser(event),
      normalize: (key, value) => {
        if (key === BRANCHES_STORAGE_KEY) {
          const branches = JSON.parse(value);
          if (!Array.isArray(branches) || !branches.length) throw new Error("invalid_branches_payload");
          if (branches.length > getBranchLicenseStatusInternal().branchLimit) throw new Error("branch_activation_required");
          // Restoring archived branch identities is not creating a new branch.
          // The snapshot validator checks identities and stock references.
          return value;
        }
        return normalizeRendererStorageValue(key, value);
      },
    });
  }
  // Owner-only throughout: the passphrase is the single thing standing between
  // the archive and anyone who obtains it, and a restore replaces every record
  // in the shop.
  ipcMain.handle("cloud-archive:get-status", (event) => {
    const user = getSessionUser(event);
    if (user?.role !== "owner") return { ok: false, error: "not_authorized" };
    const lastError = storageGet(CLOUD_ARCHIVE_ERROR_KEY);
    return {
      ok: true,
      featureLicensed: isCloudBackupFeatureLicensed(),
      configured: Boolean(getCloudArchivePassphrase()),
      lastArchivedAt: storageGet(CLOUD_ARCHIVE_AT_KEY),
      lastError: lastError ? JSON.parse(lastError) : null,
      serviceAvailable: Boolean(REFERRAL_PORTAL_ORIGIN),
    };
  });

  ipcMain.handle("cloud-archive:set-passphrase", async (event, payload) => {
    const user = getSessionUser(event);
    if (user?.role !== "owner") return { ok: false, error: "not_authorized" };
    if (!isCloudBackupFeatureLicensed()) return { ok: false, error: "cloud_backup_not_licensed" };
    const passphrase = String(payload?.passphrase || "");
    // scrypt makes short passphrases expensive to brute-force but not safe;
    // this is the only secret protecting a full copy of the shop.
    if (passphrase.length < 12) return { ok: false, error: "passphrase_too_short" };
    if (!(await verifyPassword(user.passwordHash, String(payload?.password || "")))) {
      return { ok: false, error: "invalid_password" };
    }
    storageSet(CLOUD_ARCHIVE_PASSPHRASE_KEY, encryptMfaSecret(passphrase));
    // The old archive was sealed with the previous passphrase, so force a
    // fresh upload rather than leaving an entry the owner can no longer open.
    storageRemove(CLOUD_ARCHIVE_HASH_KEY);
    return syncCloudArchive({ force: true });
  });

  ipcMain.handle("cloud-archive:sync-now", (event) => {
    const user = getSessionUser(event);
    if (user?.role !== "owner") return { ok: false, error: "not_authorized" };
    return syncCloudArchive({ force: true });
  });

  ipcMain.handle("cloud-archive:preview-restore", async (event, payload) => {
    const user = getSessionUser(event);
    if (user?.role !== "owner") return { ok: false, error: "not_authorized" };
    const result = await fetchCloudArchive(String(payload?.passphrase || ""));
    // Never hand the renderer the actual records for a preview — it only needs
    // to know what it is about to overwrite itself with.
    if (!result.ok) return result;
    try {
      prepareOwnerCloudRestore(event, result.state);
    } catch (error) {
      console.warn("[cloud-archive:preview-restore] rejected:", error?.message);
      return { ok: false, error: archiveRestoreErrorCode(error) };
    }
    return {
      ok: true,
      capturedAt: result.capturedAt,
      appVersion: result.appVersion,
      keyCount: result.keyCount,
    };
  });

  ipcMain.handle("cloud-archive:restore", async (event, payload) => {
    const user = getSessionUser(event);
    if (user?.role !== "owner") return { ok: false, error: "not_authorized" };
    if (cloudArchiveRestoreInFlight || cloudArchiveInFlight) return { ok: false, error: "restore_in_progress" };
    cloudArchiveRestoreInFlight = true;
    try {
      const archive = await fetchCloudArchive(String(payload?.passphrase || ""));
      if (!archive.ok) return archive;
      let allowed;
      try {
        // Re-check the owner session after the network request as well.
        allowed = prepareOwnerCloudRestore(event, archive.state);
      } catch (error) {
        console.warn("[cloud-archive:restore] rejected:", error?.message);
        return { ok: false, error: archiveRestoreErrorCode(error) };
      }
      commitCloudArchiveRestore(openDatabase(), allowed, (database, changed) => {
        queryProjection.invalidateChangedEntities(database, changed);
        database.exec("DROP TABLE IF EXISTS pending_stock_adjustments");
        cleanupMfaForMissingUsers();
      });
      // Beforeunload and provider debounce timers still hold the old shop.
      // Revoke their write authority before returning success/reloading.
      rendererSessions.clear();
      rendererFinancialRevisions.clear();
      financialRevision += 1;
      const restored = Object.keys(allowed).length;
      console.log(JSON.stringify({ event: "cloud_archive_restored", keyCount: restored, capturedAt: archive.capturedAt }));
      return { ok: true, keyCount: restored, capturedAt: archive.capturedAt, requiresReload: true };
    } catch (error) {
      console.error("[cloud-archive:restore] transaction failed:", error?.message);
      return { ok: false, error: "restore_failed" };
    } finally {
      cloudArchiveRestoreInFlight = false;
    }
  });

  ipcMain.handle("license:list-mobile-devices", (event) =>
    listMobileDevicesOnline(event),
  );
  ipcMain.handle("license:revoke-mobile-device", (event, payload) =>
    revokeMobileDeviceOnline(event, payload),
  );
  ipcMain.handle("license:activate", (_event, serial) => {
    const status = evaluateLicense(serial, false);
    if (status.state !== "active") {
      return { ok: false, status };
    }
    getTrialRuntime().onPaidLicenseActivated();
    storageSet(LICENSE_TOKEN_KEY, String(serial).trim());
    storageSet(LICENSE_LAST_SEEN_KEY, new Date().toISOString());
    return { ok: true, status: getLicenseStatus() };
  });

  // ── Trial Edition & Support Tools IPC ───────────────────────────────
  ipcMain.handle("trial:get-status", () => {
    const rt = getTrialRuntime();
    return rt.toPublicTrialStatus(rt.evaluateCurrentTrial(false));
  });
  ipcMain.handle("trial:activate-online", async (_event, input) => {
    const rt = getTrialRuntime();
    const res = await rt.activateOnline(input || {});
    if (!res.ok) return { ok: false, error: res.error, message: res.message };
    return { ok: true, status: getLicenseStatus() };
  });
  ipcMain.handle("trial:activate-token", (_event, token) => {
    const rt = getTrialRuntime();
    const res = rt.activateTokenLocally(token);
    if (!res.ok) return { ok: false, error: res.error, message: res.message };
    return { ok: true, status: getLicenseStatus() };
  });
  ipcMain.handle("trial:set-preview-tier", (_event, tier) => {
    getTrialRuntime().setPreviewTier(tier);
    return { ok: true, status: getLicenseStatus() };
  });
  ipcMain.handle("trial:switch-workspace", (_event, mode) => {
    return getTrialRuntime().switchWorkspace(mode);
  });
  ipcMain.handle("trial:reset-demo-sandbox", () => {
    return getTrialRuntime().resetDemoSandbox();
  });
  ipcMain.handle("trial:claim-tour-bonus", () => {
    const res = getTrialRuntime().claimTourBonus();
    return { ok: res.ok, bonusAdded: res.bonusAdded, status: getLicenseStatus() };
  });
  ipcMain.handle("support:list-tools", () => listSupportTools());
  ipcMain.handle("support:launch-tool", (_event, toolId) =>
    launchSupportTool(toolId, (url) => shell.openExternal(url)),
  );
  ipcMain.handle("support:open-whatsapp", (_event, extraNote) =>
    openWhatsappSupport((url) => shell.openExternal(url), getMachineCode(), extraNote),
  );

  ipcMain.handle("branch-license:get-status", (event) => {
    if (!getSession(event)) throw new Error("not_authorized");
    return getBranchLicenseStatusInternal();
  });
  ipcMain.handle("branch-license:activate", (event, serial) => {
    if (!hasOwnerSession(event)) {
      return {
        ok: false,
        error: "not_authorized",
        status: getBranchLicenseStatusInternal(),
      };
    }
    return activateBranchSlot(serial);
  });
  ipcMain.handle("branch-license:create-branch", (event, input) => {
    if (!hasOwnerSession(event)) {
      return {
        ok: false,
        error: "not_authorized",
        status: getBranchLicenseStatusInternal(),
      };
    }
    return createLicensedBranch(input);
  });

  // ── External integrations: Bosta ────────────────────────────────────
  // Secrets live only in the main process and are never returned to the
  // renderer, included in renderer-owned storage, or exported in backups.
  ipcMain.handle("integrations:bosta:get-config", (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    return { ok: true, config: cleanBostaConfig() };
  });
  ipcMain.handle("integrations:bosta:save-config", (event, payload) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    const packageType = String(payload?.defaultPackageType || "SMALL");
    if (
      !["SMALL", "MEDIUM", "LARGE", "Light Bulky", "Heavy Bulky"].includes(
        packageType,
      )
    ) {
      return { ok: false, error: "invalid_package_type" };
    }
    const apiKey = String(payload?.apiKey || "").trim();
    if (apiKey && (apiKey.length < 12 || apiKey.length > 8192)) {
      return { ok: false, error: "invalid_api_key" };
    }
    if (payload?.enabled && !apiKey && !readIntegrationSecret(BOSTA_API_KEY)) {
      return { ok: false, error: "api_key_missing" };
    }
    const current = readJsonKey(BOSTA_CONFIG_KEY, {});
    const webhookUrl = String(payload?.webhookUrl || "").trim();
    if (webhookUrl) {
      try {
        const parsed = new URL(webhookUrl);
        if (
          parsed.protocol !== "https:" ||
          parsed.username ||
          parsed.password ||
          webhookUrl.length > 2048
        ) {
          return { ok: false, error: "invalid_webhook_url" };
        }
      } catch {
        return { ok: false, error: "invalid_webhook_url" };
      }
    }
    const webhookHeaderName = String(payload?.webhookHeaderName || "").trim();
    const webhookHeaderValue = String(payload?.webhookHeaderValue || "").trim();
    const webhookPollToken = String(payload?.webhookPollToken || "").trim();
    if (webhookHeaderName && !/^[A-Za-z0-9-]{1,80}$/.test(webhookHeaderName)) {
      return { ok: false, error: "invalid_webhook_header" };
    }
    if (webhookHeaderValue && webhookHeaderValue.length > 2048) {
      return { ok: false, error: "invalid_webhook_header" };
    }
    if (webhookPollToken) {
      if (webhookPollToken.length < 24 || webhookPollToken.length > 2048) {
        return { ok: false, error: "invalid_webhook_poll_token" };
      }
    }
    const effectiveHeaderValue =
      webhookHeaderValue || readIntegrationSecret(BOSTA_WEBHOOK_HEADER_VALUE);
    const effectivePollToken =
      webhookPollToken || readIntegrationSecret(BOSTA_WEBHOOK_POLL_TOKEN);
    if (
      webhookUrl &&
      Boolean(webhookHeaderName) !== Boolean(effectiveHeaderValue)
    ) {
      return { ok: false, error: "webhook_header_pair_required" };
    }
    if (
      webhookUrl &&
      effectivePollToken &&
      !bostaWebhookRelayUrl(webhookUrl, "events")
    ) {
      return { ok: false, error: "invalid_webhook_relay_url" };
    }
    // All fields have passed validation. Store secrets only now so an invalid
    // webhook field cannot partially rotate credentials behind a failed form.
    if (apiKey) storeIntegrationSecret(BOSTA_API_KEY, apiKey);
    if (webhookHeaderValue) storeIntegrationSecret(BOSTA_WEBHOOK_HEADER_VALUE, webhookHeaderValue);
    if (webhookPollToken) storeIntegrationSecret(BOSTA_WEBHOOK_POLL_TOKEN, webhookPollToken);
    writeJsonKey(BOSTA_CONFIG_KEY, {
      ...current,
      enabled: Boolean(payload?.enabled),
      autoTrackingEnabled: payload?.autoTrackingEnabled !== false,
      autoTrackingIntervalMinutes: [2, 5, 10, 15, 30].includes(
        Number(payload?.autoTrackingIntervalMinutes),
      )
        ? Number(payload.autoTrackingIntervalMinutes)
        : 5,
      businessLocationId: String(payload?.businessLocationId || "")
        .trim()
        .slice(0, 160),
      webhookUrl,
      webhookHeaderName,
      defaultPackageType: packageType,
      allowOpenPackage: Boolean(payload?.allowOpenPackage),
    });
    return { ok: true, config: cleanBostaConfig() };
  });
  ipcMain.handle("integrations:bosta:test", async (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    const result = await bostaRequest("/pickup-locations");
    const current = readJsonKey(BOSTA_CONFIG_KEY, {});
    writeJsonKey(BOSTA_CONFIG_KEY, {
      ...current,
      lastTestedAt: new Date().toISOString(),
      lastTestOk: result.ok,
    });
    return result.ok
      ? { ok: true, pickupLocations: bostaPickupLocations(result.data) }
      : { ok: false, error: result.error };
  });
  ipcMain.handle("integrations:bosta:test-webhook", async (event, payload) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    return testBostaWebhookRelay(payload);
  });
  const { isBostaOrder, shipmentReference, shipmentData, findBostaOrder, mergeBostaShipment } = require("./bosta-order.cjs");
  function saveBostaOrders(orders, timestamp) {
    getStmtSet().run(`${STORE_PREFIX}deliveryOrders`, JSON.stringify(orders), timestamp);
  }

  function readBostaOrder(user, orderId) {
    const order = readEffectiveCollection("deliveryOrders").find(row => row.id === orderId);
    if (!order || !isBostaOrder(order)) throw new Error("order_not_found");
    const invoice = queryProjection.recordDetail(openDatabase(), "salesInvoices", order.invoiceId);
    if (!invoice) throw new Error("invoice_not_found");
    requireBranchAccess(user, invoice.branchId);
    if (order.branchId) requireBranchAccess(user, order.branchId);
    return { order, invoice };
  }

  function updateBostaOrder(orderId, apply) {
    return openDatabase().transaction(() => {
      const orders = readEffectiveCollection("deliveryOrders");
      const index = orders.findIndex(row => row.id === orderId);
      if (index < 0) throw new Error("order_not_found");
      const timestamp = new Date().toISOString();
      const current = orders[index];
      const next = apply(current, timestamp);
      if (next && next !== current) {
        orders[index] = next;
        saveBostaOrders(orders, timestamp);
      }
      return next ?? current;
    }).immediate();
  }

  async function syncBostaEvents(event, user) {
    const response = await bostaWebhookRelayRequest("events");
    if (!response.ok) return response;
    if (getSessionUser(event)?.id !== user.id) return { ok: false, error: "not_authorized" };
    const entries = (Array.isArray(response.data?.events) ? response.data.events.slice(0, 100) : [])
      .filter(envelope => /^[a-f0-9]{64}$/.test(envelope?.id ?? ""))
      .map(envelope => ({ id: envelope.id, snapshot: shipmentData(envelope.payload) }))
      .sort((a, b) => (a.snapshot.eventAt ?? 0) - (b.snapshot.eventAt ?? 0));
    if (!entries.length) return { ok: true, orders: [] };
    const result = openDatabase().transaction(() => {
      const orders = readEffectiveCollection("deliveryOrders");
      const view = branchStorageView(user, storageGet);
      const matched = new Map(), ids = [];
      let changed = false;
      const timestamp = new Date().toISOString();
      for (const { id, snapshot } of entries) {
        if (!snapshot.externalShipmentId && !snapshot.trackingNumber) continue;
        const order = findBostaOrder(orders, snapshot);
        if (!order || (view && !view.visible("deliveryOrders", order))) continue;
        const updated = mergeBostaShipment(order, snapshot, timestamp);
        if (!updated) continue;
        if (updated !== order) {
          orders[orders.indexOf(order)] = updated;
          changed = true;
        }
        matched.set(updated.id, updated);
        ids.push(id);
      }
      if (changed) saveBostaOrders(orders, timestamp);
      return { orders: [...matched.values()], ids };
    }).immediate();
    // Leaving an event in the relay after a failed acknowledgment is safe.
    // The committed timestamp and IDs make redelivery a no-op locally.
    if (result.ids.length) await bostaWebhookRelayRequest("ack", result.ids);
    return getSessionUser(event)?.id === user.id ? { ok: true, orders: result.orders } : { ok: false, error: "not_authorized" };
  }

  ipcMain.handle("integrations:bosta:sync-webhook-events", async (event) => {
    if (!sessionCanViewModule(event, "salesInvoices")) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    try { return await syncBostaEvents(event, getSessionUser(event)); }
    catch { return { ok: false, error: "bosta_event_save_failed" }; }
  });

  ipcMain.handle("integrations:bosta:create-delivery", async (event, orderId) => {
    if (!sessionCanMutateModule(event, "salesInvoices", "add")) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    const config = cleanBostaConfig();
    if (!config.enabled) return { ok: false, error: "integration_disabled" };
    const user = getSessionUser(event);
    try {
      const initial = readBostaOrder(user, orderId).order;
      if (initial.externalShipmentId || initial.trackingNumber) return { ok: true, order: initial, replayed: true };
      if (config.webhookRelayReady) await syncBostaEvents(event, user);
      if (getSessionUser(event)?.id !== user.id) return { ok: false, error: "not_authorized" };
      let body;
      const reserved = updateBostaOrder(orderId, (order, timestamp) => {
        const { invoice } = readBostaOrder(user, orderId);
        if (order.bostaSubmission || order.externalShipmentId || order.trackingNumber) return order;
        if (invoice.cancelled || ["returned", "cancelled"].includes(order.status)) throw new Error("order_not_sendable");
        if (!config.configured) throw new Error("api_key_missing");
        if (!config.businessLocationId) throw new Error("bosta_pickup_location_missing");
        if (!order.address?.bosta?.cityId) throw new Error("bosta_city_mapping_required");
        const reference = shipmentReference(order);
        body = cleanBostaDeliveryPayload({ businessReference: reference, businessLocationId: config.businessLocationId,
          cod: order.codAmount, goodsValue: Math.max(0, invoice.total - order.shippingFee),
          receiver: { fullName: order.address.recipientName, phone: order.address.phone, email: order.address.recipientEmail },
          dropOffAddress: order.address, specs: { packageType: order.packageType ?? config.defaultPackageType,
            itemsCount: order.itemsCount ?? invoice.lines.reduce((sum, line) => sum + line.quantity, 0),
            description: order.packageDescription?.trim() || invoice.lines.map(line => line.productName).join("، ") },
          notes: order.notes, allowOpenPackage: order.allowOpenPackage ?? config.allowOpenPackage });
        return { ...order, bostaSubmission: { reference, state: "pending" }, updatedAt: timestamp };
      });
      if (!body) {
        if (reserved.bostaSubmission?.state !== "pending") return { ok: true, order: reserved, replayed: true };
        const reference = reserved.bostaSubmission.reference;
        const lookup = await bostaRequest(`/deliveries/business/${encodeURIComponent(reference)}`);
        const snapshot = lookup.ok && lookup.data?.success !== false ? shipmentData(lookup.data) : null;
        const order = snapshot?.reference === reference
          ? updateBostaOrder(orderId, (current, timestamp) => mergeBostaShipment(current, snapshot, timestamp))
          : readBostaOrder(user, orderId).order;
        if (getSessionUser(event)?.id !== user.id) return { ok: false, error: "not_authorized" };
        return order.bostaSubmission?.state === "confirmed" ? { ok: true, order, replayed: true }
          : { ok: false, error: "bosta_pending_confirmation", order };
      }
      const response = await bostaRequest("/deliveries?apiVersion=1", { method: "POST", body });
      const rejected = [401, 403].includes(response.status) ||
        ([400, 422].includes(response.status) && Number.isInteger(response.data?.errorCode));
      const snapshot = response.ok && response.data?.success !== false ? shipmentData(response.data) : null;
      const order = updateBostaOrder(orderId, (current, timestamp) => {
        if (snapshot && (!snapshot.reference || snapshot.reference === body.businessReference)) return mergeBostaShipment(current, snapshot, timestamp);
        if (!rejected || current.bostaSubmission?.state !== "pending") return current;
        const { bostaSubmission: _pending, ...retryable } = current;
        return { ...retryable, updatedAt: timestamp };
      });
      if (getSessionUser(event)?.id !== user.id) return { ok: false, error: "not_authorized" };
      if (order.bostaSubmission?.state === "confirmed") return { ok: true, order };
      return { ok: false, error: order.bostaSubmission?.state === "pending" ? "bosta_pending_confirmation" : response.error, order };
    } catch (error) {
      if (getSessionUser(event)?.id === user.id) {
        try {
          const { order } = readBostaOrder(user, orderId);
          if (order.bostaSubmission?.state === "pending") return { ok: false, error: "bosta_pending_confirmation", order };
        } catch { /* No authorized persisted order to return. */ }
      }
      return { ok: false, error: error.message || "bosta_request_failed" };
    }
  });
  async function trackBostaReference(reference) {
    const clean = String(reference || "").trim();
    if (!/^[A-Za-z0-9_-]{3,120}$/.test(clean)) return { ok: false, error: "invalid_tracking_reference" };
    if (/^\d{6,}$/.test(clean)) return bostaPublicTrackingRequest(clean);
    let result = await bostaRequest(`/deliveries/business/${encodeURIComponent(clean)}`);
    if (!result.ok) result = await bostaRequest(`/deliveries/${encodeURIComponent(clean)}`);
    if (!result.ok && result.status === 404) return bostaPublicTrackingRequest(clean);
    return result;
  }

  ipcMain.handle("integrations:bosta:track-delivery", async (event, reference) => {
    if (!sessionCanViewModule(event, "salesInvoices")) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    const result = await trackBostaReference(reference);
    return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error };
  });

  ipcMain.handle("integrations:bosta:refresh-order", async (event, orderId) => {
    if (!sessionCanViewModule(event, "salesInvoices")) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    const user = getSessionUser(event);
    try {
      const initial = readBostaOrder(user, orderId).order;
      const reference = initial.externalShipmentId || initial.trackingNumber;
      if (!reference) return { ok: false, error: "tracking_number_missing" };
      const result = await trackBostaReference(reference);
      if (!result.ok) return { ok: false, error: result.error };
      if (getSessionUser(event)?.id !== user.id) return { ok: false, error: "not_authorized" };
      const snapshot = shipmentData(result.data);
      if (snapshot.code === undefined) return { ok: false, error: "tracking_state_unavailable" };
      const order = updateBostaOrder(orderId, (current, timestamp) => mergeBostaShipment(current, snapshot, timestamp));
      return { ok: true, order };
    } catch (error) { return { ok: false, error: error.message || "tracking_request_failed" }; }
  });
  ipcMain.handle("integrations:bosta:cities", async (event) => {
    if (!getSession(event)) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    const result = await bostaRequest(
      "/cities?countryId=60e4482c7cb7d4bc4849c4d5",
    );
    return result.ok
      ? { ok: true, data: result.data }
      : { ok: false, error: result.error };
  });
  ipcMain.handle("integrations:bosta:districts", async (event, cityId) => {
    if (!getSession(event)) return { ok: false, error: "not_authorized" };
    if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
    const clean = String(cityId || "").trim();
    if (!/^[A-Za-z0-9_-]{3,120}$/.test(clean))
      return { ok: false, error: "invalid_city" };
    const result = await bostaRequest(
      `/cities/${encodeURIComponent(clean)}/districts`,
    );
    return result.ok
      ? { ok: true, data: result.data }
      : { ok: false, error: result.error };
  });
  ipcMain.handle(
    "integrations:bosta:estimate-price",
    async (event, payload) => {
      if (!sessionCanViewModule(event, "salesInvoices"))
        return { ok: false, error: "not_authorized" };
      if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
      const dropOffCity = String(payload?.dropOffCity || "")
        .trim()
        .slice(0, 120);
      if (!dropOffCity) return { ok: false, error: "city_required" };
      const size = ["Normal", "Light Bulky", "Heavy Bulky"].includes(
        payload?.size,
      )
        ? payload.size
        : "Normal";
      const params = new URLSearchParams({
        dropOffCity,
        type: "SEND",
        size,
        cod: String(Math.max(0, Number(payload?.cod) || 0)),
      });
      const result = await bostaRequest(
        `/pricing/shipment/calculator?${params.toString()}`,
      );
      return result.ok
        ? { ok: true, data: result.data }
        : { ok: false, error: result.error };
    },
  );

  ipcMain.handle(
    "integrations:bosta:pricing-plan",
    async (event, payload) => {
      if (!sessionCanViewModule(event, "salesInvoices"))
        return { ok: false, error: "not_authorized" };
      if (!isBostaFeatureLicensed()) return { ok: false, error: "feature_not_licensed" };
      const tierIdSelector = ["c__CT4DU9I", "yiqKg_aGM1"].includes(
        payload?.tierIdSelector,
      )
        ? payload.tierIdSelector
        : "c__CT4DU9I";
      const pickupSectorId = Math.trunc(Number(payload?.pickupSectorId));
      if (pickupSectorId < 1 || pickupSectorId > 7)
        return { ok: false, error: "invalid_pickup_sector" };
      const params = new URLSearchParams({
        tierIdSelector,
        pickupSectorId: String(pickupSectorId),
        vatIncluded: payload?.vatIncluded ? "true" : "false",
      });
      const result = await bostaRequest(`/pricing/calculator?${params.toString()}`);
      return result.ok
        ? { ok: true, data: result.data }
        : { ok: false, error: result.error };
    },
  );

  ipcMain.handle("setup:has-owner", () =>
    getUsers().some((user) => user.role === "owner"),
  );
  ipcMain.handle("setup:create-owner", async (event, payload) => {
    const result = await createOwner(payload?.username, payload?.password, payload?.prepareMigration === true);
    if (result.ok && result.user) {
      setSession(event, result.user);
      return { ...result, user: safeUserForRenderer(result.user) };
    }
    return result;
  });
  ipcMain.handle("auth:hash-password", (event, password) => {
    if (ownerExistsInStore() && !hasOwnerSession(event)) {
      throw new Error("not_authorized");
    }
    return hashPassword(password);
  });
  ipcMain.handle("auth:login", async (event, payload) => {
    const authStarted = performance.now();
    const result = await login(payload?.username, payload?.password);
    phase9Record("user-authentication", authStarted, { ok: Boolean(result.ok) });
    if (result.ok && result.user) {
      // The idle lock is renderer-only and intentionally keeps the established
      // main-process session. Re-authenticating the same user therefore needs
      // the password only; a fresh app login still receives the MFA challenge.
      const existingSession = getSession(event);
      if (existingSession?.userId === result.user.id) {
        setSession(event, result.user);
        return { ...result, user: safeUserForRenderer(result.user) };
      }
      if (existingSession) clearSession(event);
      const mfaResult = buildMfaLoginResult(event, result.user);
      if (mfaResult) return mfaResult;
      setSession(event, result.user);
      return { ...result, user: safeUserForRenderer(result.user) };
    }
    return result;
  });
  ipcMain.handle("auth:get-session", (event) => {
    const user = getSessionUser(event);
    return user
      ? { ok: true, user: safeUserForRenderer(user) }
      : { ok: false, error: "not_authenticated" };
  });
  ipcMain.handle("projection:get-status", (event) => {
    if (!getSession(event)) return { state: "REQUIRED", percent: 0, errorCode: "not_authenticated" };
    if (projectionUpgradeWorker) return publicProjectionStatus();
    return detectProjectionUpgrade();
  });
  ipcMain.handle("projection:start", (event) => {
    if (!getSession(event)) return { state: "FAILED", percent: 0, errorCode: "not_authenticated" };
    return startProjectionUpgrade();
  });
  ipcMain.handle("auth:verify-second-factor", (event, payload) =>
    verifyLoginSecondFactor(event, payload?.challengeId, payload?.code),
  );
  ipcMain.handle("auth:begin-account-recovery", (event, payload) =>
    beginAccountRecovery(event, payload?.recoveryCode),
  );
  ipcMain.handle("auth:begin-account-recovery-with-totp", (event, payload) =>
    beginAccountRecoveryWithTotp(event, payload?.username, payload?.code),
  );
  ipcMain.handle("auth:complete-account-recovery", (event, payload) =>
    completeAccountRecovery(
      event,
      payload?.challengeId,
      payload?.newPassword,
      payload?.resetMfa !== false,
    ),
  );
  ipcMain.handle("auth:logout", (event) => {
    clearSession(event);
    revokeSenderChallenges(event.sender.id);
    recoveryAttempts.delete(String(event.sender.id));
    return { ok: true };
  });
  ipcMain.handle("auth:change-password", async (event, payload) => {
    const sessionInfo = getSession(event);
    const targetUserId = String(payload?.userId || "").trim();
    if (
      !sessionInfo ||
      (sessionInfo.userId !== targetUserId && sessionInfo.role !== "owner")
    ) {
      return { ok: false, error: "not_authorized" };
    }
    const result = await changePassword(payload);
    if (result.ok && result.user) {
      revokeUserSessions(targetUserId, event.sender.id);
      return { ...result, user: safeUserForRenderer(result.user) };
    }
    return result;
  });
  ipcMain.handle("auth:update-profile", async (event, payload) => {
    const sessionInfo = getSession(event);
    const targetUserId = String(payload?.userId || "").trim();
    if (
      !sessionInfo ||
      (sessionInfo.userId !== targetUserId && sessionInfo.role !== "owner")
    ) {
      return { ok: false, error: "not_authorized" };
    }
    const result = await updateOwnProfile(payload);
    if (result.ok && result.user) {
      if (payload?.newPassword) revokeUserSessions(targetUserId, event.sender.id);
      return { ...result, user: safeUserForRenderer(result.user) };
    }
    return result;
  });
  ipcMain.handle("mfa:get-own-status", (event) => {
    const user = getSessionUser(event);
    return user
      ? { ok: true, ...getMfaStatusForUser(user) }
      : { ok: false, error: "not_authorized" };
  });
  ipcMain.handle("mfa:begin-enrollment", (event, payload) =>
    beginOwnMfaEnrollment(event, payload?.password),
  );
  ipcMain.handle("mfa:confirm-enrollment", (event, payload) =>
    confirmMfaEnrollment(event, payload?.challengeId, payload?.code),
  );
  ipcMain.handle("mfa:disable-own", (event, payload) =>
    disableOwnMfa(event, payload?.password, payload?.verificationCode),
  );
  ipcMain.handle("mfa:regenerate-recovery-codes", (event, payload) =>
    regenerateOwnRecoveryCodes(
      event,
      payload?.password,
      payload?.verificationCode,
    ),
  );
  ipcMain.handle("mfa:get-policy", (event) =>
    hasOwnerSession(event)
      ? { ok: true, policy: getMfaPolicy() }
      : { ok: false, error: "not_authorized" },
  );
  ipcMain.handle("mfa:update-policy", (event, payload) =>
    hasOwnerSession(event)
      ? updateMfaPolicy(payload?.mode)
      : { ok: false, error: "not_authorized" },
  );
  ipcMain.handle("mfa:list-user-statuses", (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    return {
      ok: true,
      users: getUsers().map((user) => ({
        userId: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        ...getMfaStatusForUser(user),
      })),
    };
  });
  ipcMain.handle("mfa:reset-user", (event, payload) =>
    resetUserMfaByOwner(
      event,
      payload?.userId,
      payload?.ownerPassword,
      payload?.verificationCode,
    ),
  );
  ipcMain.handle("support:reset-owner-password", async (event, payload) => {
    const key = String(event.sender.id);
    const rateLimited = getSupportRateLimitResult(key);
    if (rateLimited) return rateLimited;

    const result = await resetOwnerPassword(payload);
    if (result.ok && result.user) {
      supportAttempts.delete(key);
      return { ...result, user: safeUserForRenderer(result.user) };
    }
    if (
      result.error === "invalid_support_code" ||
      result.error === "machine_mismatch"
    ) {
      const nextRateLimit = registerFailedSupportAttempt(key);
      if (nextRateLimit) return nextRateLimit;
    }
    return result;
  });
  const { commitMobileStockOperations, receiptKey } = require("./mobile-stock-transaction.cjs");
  // The mobile queue belongs to the whole installation and contains no branch assignment.
  const canApplyMobileStock = event => sessionCanMutateModule(event, "inventory", "adjust") &&
    !assignedBranchId(getSessionUser(event)) && isMobileCompanionFeatureLicensed();
  ipcMain.handle("mobile-stock-ops:fetch", (event) =>
    canApplyMobileStock(event) ? fetchMobileStockOps() : { ok: false, error: "not_authorized" });
  ipcMain.handle("mobile-stock-ops:commit", (event, ops) => {
    if (!canApplyMobileStock(event)) return { ok: false, error: "not_authorized" };
    try {
      return commitMobileStockOperations({
        ops,
        user: getSessionUser(event),
        read: storageGet,
        write: (key, value) => getStmtSet().run(key, value, new Date().toISOString()),
        transaction: action => openDatabase().transaction(action)(),
        failAfter: HW_E2E ? Number(process.env.PARTFLOW_HARDENING_FAIL_MOBILE_AFTER_WRITES || 0) : 0,
      });
    } catch (error) {
      console.error("[mobile-stock] Transaction rejected:", error.message);
      return { ok: false, error: "commit_failed" };
    }
  });
  ipcMain.handle("mobile-stock-ops:resolve", (event, payload) => {
    if (!canApplyMobileStock(event)) return { ok: false, error: "not_authorized" };
    if (!Array.isArray(payload?.results) || payload.results.length > 100) return { ok: false, error: "invalid_results" };
    try {
      const results = payload.results.map(result => {
        if (typeof result?.clientOpId !== "string" || result.clientOpId.length > 80) throw new Error("invalid_operation_id");
        const receipt = JSON.parse(storageGet(receiptKey(result.clientOpId)) || "null");
        if (!receipt || receipt.clientOpId !== result.clientOpId || !receipt.result) throw new Error("missing_operation_receipt");
        return receipt.result;
      });
      return resolveMobileStockOps(results);
    } catch {
      return { ok: false, error: "missing_operation_receipt" };
    }
  });

  ipcMain.handle("print:route", (event, route) => {
    const error = printAccessError(event, route);
    if (error) return { ok: false, error };
    return printRoute(route, getSessionUser(event));
  });
  ipcMain.handle("print:current-window", async (event) => {
    if (!getSession(event) && !printDocumentNames.has(event.sender.id)) return { ok: false, error: "not_authorized" };
    try {
      const printOpts = await getInvoicePrintOptions(event.sender);
      return new Promise((resolve) => {
        event.sender.print(printOpts, (success, failureReason) => {
          if (success) {
            resolve({ ok: true });
          } else {
            resolve({ ok: false, error: failureReason || "print_failed" });
          }
        });
      });
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "print_failed",
      };
    }
  });
  ipcMain.handle("print:save-current-pdf", async (event) => {
    if (!getSession(event) && !printDocumentNames.has(event.sender.id)) return { ok: false, error: "not_authorized" };
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    const baseName =
      printDocumentNames.get(event.sender.id) ||
      sanitizeFileName(
        ownerWindow?.getTitle() || event.sender.getTitle() || "invoice",
      );
    const settings = getPrintSettings();
    const baseDir = getPdfDefaultDirectory(settings);
    const defaultPath = path.join(baseDir, `${baseName}.pdf`);
    const pdfPath = await askForPdfPath(ownerWindow, defaultPath);
    if (!pdfPath) {
      return { ok: false, error: "cancelled" };
    }

    const pdf = await event.sender.printToPDF(getInvoicePdfOptions());
    fs.writeFileSync(pdfPath, pdf);
    shell.showItemInFolder(pdfPath);
    return { ok: true, path: pdfPath };
  });
  ipcMain.handle("print:save-pdf-route", async (event, route) => {
    // Authorize the document before creating the privileged print window.
    const accessError = printAccessError(event, route);
    if (accessError) return { ok: false, error: accessError };
    let pdfWin = null;
    try {
      const ownerWindow = BrowserWindow.fromWebContents(event.sender);
      const meta = getInvoicePrintMeta(route);
      const settings = getPrintSettings();
      const baseDir = getPdfDefaultDirectory(settings);
      const defaultPath = path.join(baseDir, `${meta.fileBaseName}.pdf`);
      const pdfPath = await askForPdfPath(ownerWindow, defaultPath);
      if (!pdfPath) return { ok: false, error: "cancelled" };
      const currentAccessError = printAccessError(event, route);
      if (currentAccessError) return { ok: false, error: currentAccessError };
      pdfWin = await openRendererPrintDocument(route, meta, getSessionUser(event));
      const pdf = await pdfWin.webContents.printToPDF(getInvoicePdfOptions());
      if (!pdfWin.isDestroyed()) pdfWin.close();
      pdfWin = null;

      fs.writeFileSync(pdfPath, pdf);
      shell.showItemInFolder(pdfPath);
      return { ok: true, path: pdfPath };
    } catch (err) {
      if (pdfWin && !pdfWin.isDestroyed()) {
        internalPrintWebContents.delete(pdfWin.webContents.id);
        pdfWin.close();
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : "pdf_failed",
      };
    }
  });
  ipcMain.handle("print:close-current-window", (event) => {
    if (!getSession(event) && !printDocumentNames.has(event.sender.id)) return { ok: false, error: "not_authorized" };
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    if (ownerWindow && !ownerWindow.isDestroyed()) {
      ownerWindow.close();
      return { ok: true };
    }
    return { ok: false, error: "window_not_found" };
  });

  ipcMain.handle("dialog:select-directory", async (event) => {
    if (!canSelectSetupDirectory(event)) return null;
    // E2E mode cannot drive a native dialog; return a real writable dir instead.
    if (HW_E2E) return os.tmpdir();
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(ownerWindow, {
      properties: ["openDirectory"],
      title: "اختر مجلد حفظ الفواتير",
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("backup:select-directory", async (event) => {
    if (!canSelectSetupDirectory(event)) return null;
    if (HW_E2E) return os.tmpdir();
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(ownerWindow, {
      properties: ["openDirectory", "createDirectory"],
      title: "اختر مجلد النسخ الاحتياطي (محلي أو شبكة)",
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle("backup:write-file", (event, payload) => {
    // SECURITY: only an authenticated owner session may write a data backup.
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (
      !payload ||
      typeof payload.dir !== "string" ||
      typeof payload.fileName !== "string" ||
      typeof payload.content !== "string"
    ) {
      return { ok: false, error: "invalid_input" };
    }
    try {
      const dir = payload.dir;
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        return { ok: false, error: "path_not_found" };
      }
      const base =
        sanitizeFileName(payload.fileName.replace(/\.(json|hwbak)$/i, "")) ||
        "helpers-backup";
      const target = path.join(dir, `${base}.hwbak`);
      fs.writeFileSync(
        target,
        encryptBackup(payload.content, payload.passphrase),
        "utf8",
      );
      pruneOldBackups(dir);
      return { ok: true, path: target };
    } catch {
      return { ok: false, error: "write_failed" };
    }
  });

  ipcMain.handle("backup:encrypt-content", (event, content, passphrase) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (typeof content !== "string")
      return { ok: false, error: "invalid_input" };
    try {
      return { ok: true, encrypted: encryptBackup(content, passphrase) };
    } catch {
      return { ok: false, error: "encrypt_failed" };
    }
  });

  ipcMain.handle("backup:restore-snapshot", (event, rows) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (cloudArchiveRestoreInFlight || cloudArchiveInFlight) return { ok: false, error: "restore_in_progress" };
    try {
      // Share the validated snapshot path with cloud recovery. Normal storage
      // writes must still enforce authoritative purchase/payment commands.
      if (!rows || typeof rows !== "object" || Array.isArray(rows)) throw new Error("invalid_archive");
      // Local exports redact credentials. The provider deliberately omits
      // redacted users, so keep this installation's accounts in that case.
      const snapshot = { ...rows };
      const usersKey = `${STORE_PREFIX}users`;
      if (!Object.hasOwn(snapshot, usersKey)) snapshot[usersKey] = storageGet(usersKey);
      const allowed = prepareOwnerCloudRestore(event, snapshot);
      commitCloudArchiveRestore(openDatabase(), allowed, (database, changed) => {
        queryProjection.invalidateChangedEntities(database, changed);
        // A snapshot replaces the local pending operations with its history.
        database.exec("DROP TABLE IF EXISTS financial_payment_operations; DROP TABLE IF EXISTS financial_payment_intents; DROP TABLE IF EXISTS pending_stock_adjustments");
        cleanupMfaForMissingUsers();
      });
      // Debounced writes and beforeunload still reference the previous shop.
      // Revoke their authority before the restore UI reloads.
      rendererSessions.clear();
      rendererFinancialRevisions.clear();
      financialRevision += 1;
      return { ok: true };
    } catch (error) {
      return { ok: false, error: archiveRestoreErrorCode(error) };
    }
  });

  ipcMain.handle("backup:decrypt-content", (event, content, passphrase) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (typeof content !== "string")
      return { ok: false, error: "invalid_input" };
    try {
      return { ok: true, plaintext: decryptBackup(content, passphrase) };
    } catch (err) {
      // A v2 backup with no passphrase supplied — the UI can prompt for one.
      if (err instanceof Error && err.message.includes("passphrase_required")) {
        return { ok: false, error: "passphrase_required" };
      }
      // Otherwise: wrong passphrase, tampered data, or a malformed envelope.
      return { ok: false, error: "decrypt_failed" };
    }
  });

  // ── Auto-update IPC handlers ──────────────────────────────────────────
  ipcMain.handle("updates:get-status", () => {
    return { ok: true, ...getUpdateStatusForRenderer() };
  });
  ipcMain.handle("updates:check-now", async (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    try {
      const result = await checkForUpdateOnline("manual");
      return { ok: true, ...result };
    } catch {
      return { ok: false, error: "check_failed" };
    }
  });
  ipcMain.handle("updates:download", async (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    try {
      const ok = await downloadUpdate();
      return { ok };
    } catch {
      return { ok: false, error: "download_failed" };
    }
  });
  ipcMain.handle("updates:install", (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    return { ok: installUpdate() };
  });
  ipcMain.handle("updates:cancel-download", (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    return { ok: cancelDownload() };
  });
  ipcMain.handle("updates:skip-release", (event, releaseId) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (!releaseId || typeof releaseId !== "string") return { ok: false };
    if (
      _updateState.release &&
      canSkipUpdate(_updateState.release) &&
      _updateState.release.id === releaseId
    ) {
      addSkippedRelease(releaseId);
      void reportUpdateEvent("skipped", {
        targetVersion: _updateState.release?.version,
      });
      _updateState.phase = "idle";
      _updateState.release = null;
      _updateState.feed = null;
      broadcastUpdateState();
      return { ok: true };
    }
    return { ok: false, error: "cannot_skip" };
  });
  ipcMain.handle("updates:get-preferences", () => {
    return { ok: true, preferences: getUpdatePreferences() };
  });
  ipcMain.handle("updates:set-preferences", (event, prefs) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    return { ok: true, preferences: setUpdatePreferencesStore(prefs) };
  });

  // ── E-Invoicing Module (Egypt ETA + Saudi ZATCA Phase 1 & 2) ───────────
  einvoicingController = require("./einvoicing/ipc.cjs").registerEInvoicingIpc({
    ipcMain,
    openDatabase,
    getSessionUser,
    storeIntegrationSecret,
    readIntegrationSecret,
    deleteIntegrationSecret: storageRemove,
    resolveSource: (sourceType, sourceId) => {
      const database = openDatabase();
      let source = null;
      let originalInvoice = null;
      if (sourceType === "salesReturn") {
        const returns = readEffectiveCollection("salesReturns");
        source = returns.find((item) => item.id === sourceId) || null;
        if (source?.originalInvoiceId) {
          originalInvoice = queryProjection.recordDetail(database, "salesInvoices", source.originalInvoiceId)
            || readEffectiveCollection("salesInvoices").find((inv) => inv.id === source.originalInvoiceId)
            || null;
        }
      } else {
        source = queryProjection.recordDetail(database, "salesInvoices", sourceId)
          || readEffectiveCollection("salesInvoices").find((inv) => inv.id === sourceId)
          || null;
      }
      if (!source) return null;
      const customer = source.customerId
        ? (queryProjection.catalogDetail(database, "customers", source.customerId)
            || readEffectiveCollection("customers").find((c) => c.id === source.customerId)
            || { id: source.customerId, name: source.customerName || "Customer" })
        : { name: source.customerName || "Customer" };
      const productsById = {};
      for (const line of Array.isArray(source.lines) ? source.lines : []) {
        if (!line?.productId || productsById[line.productId]) continue;
        const prod = queryProjection.catalogDetail(database, "products", line.productId);
        if (prod) productsById[line.productId] = prod;
      }
      return { source, customer, productsById, originalInvoice };
    },
    appendAudit: ({ action, entityLabel, userId, userName }) => {
      try {
        const rows = {};
        const entry = {
          id: `audit_${crypto.randomUUID()}`,
          action,
          entityLabel: String(entityLabel || ""),
          userId: String(userId || "system"),
          userName: String(userName || "System"),
          timestamp: new Date().toISOString(),
        };
        const existing = readJsonKey(`${STORE_PREFIX}auditLogs`, []);
        writeWholeChunkedRows("auditLogs", [entry, ...existing].slice(0, 1000), rows);
        const put = openDatabase().prepare("INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at");
        const now = new Date().toISOString();
        openDatabase().transaction(() => {
          for (const [k, v] of Object.entries(rows)) put.run(k, v, now);
        })();
      } catch {
        // Never fail an e-invoicing operation due to audit append error.
      }
    },
  });

  // ── LAN Multi-Terminal Controller & Management IPC (ADR 001) ───────────
  lanHostController = createLanHostController({
    certPath: getLanCertPath(),
    safeStorage: HW_E2E ? null : safeStorage,
    readTerminals: () => readJsonKey(LAN_PAIRED_TERMINALS_KEY, []),
    writeTerminals: (list) => {
      storageSet(LAN_PAIRED_TERMINALS_KEY, JSON.stringify(list));
      broadcastLanStatus();
    },
    invokeHandler: async (channel, syntheticEvent, args) => {
      const fn = ipcHandlerRegistry.get(channel);
      if (!fn) throw new Error(`lan_handler_missing:${channel}`);
      return fn(syntheticEvent, ...args);
    },
    getSessionUserBySenderId: getRawSessionUserBySenderId,
    clearSenderSession: (senderId) => {
      rendererSessions.delete(senderId);
      rendererFinancialRevisions.delete(senderId);
      revokeSenderChallenges(senderId);
    },
    getFinancialRevision: () => financialRevision,
    getShopName: () => {
      const s = readJsonKey(`${STORE_PREFIX}settings`, {});
      return s?.companyName || "PartFlow";
    },
    getAppVersion: () => app.getVersion(),
    onRevisionBroadcast: (payload) => {
      if (payload.sourceTerminalId && payload.sourceTerminalId !== "host") {
        broadcastLanRemoteRevision(payload);
      }
    },
  });

  activateLanClientFn = (clientConfig) => {
    if (lanClient) {
      lanClient.stop();
      lanClient = null;
    }
    clientStorageCache = {};
    lanMode = "client";
    lanClient = createLanClient(clientConfig, {
      onStatusChange: () => broadcastLanStatus(),
      onRevision: (payload) => broadcastLanRemoteRevision(payload),
      onRevoked: () => {
        clientStorageCache = {};
        broadcastLanStatus();
      },
    });
    lanClient.connectEvents();
    broadcastLanStatus();
  };

  ipcMain.handle("lan:get-status", (event) => {
    const status = getPublicLanStatus();
    if (!hasOwnerSession(event) && status.host) {
      status.host = { ...status.host, terminals: [] };
    }
    return { ok: true, ...status };
  });

  ipcMain.handle("lan:start-host", async (event, options = {}) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    if (lanMode === "client") {
      return { ok: false, error: "lan_client_active_disconnect_first" };
    }
    const rawPort = options?.port !== undefined ? Number(options.port) : DEFAULT_LAN_PORT;
    const minPort = HW_E2E ? 0 : 1024;
    if (!Number.isInteger(rawPort) || rawPort < minPort || rawPort > 65535) {
      return { ok: false, error: "lan_invalid_port" };
    }
    const bindAddress = String(options?.bindAddress || "0.0.0.0").trim() || "0.0.0.0";
    try {
      const res = await lanHostController.start({ port: rawPort, bindAddress });
      lanMode = "host";
      if (options?.persist !== false) {
        saveLanConfig(
          getLanConfigPath(),
          { mode: "host", host: { port: res.port, bindAddress: res.bindAddress } },
          HW_E2E ? null : safeStorage,
        );
      }
      broadcastLanStatus();
      return { ok: true, ...getPublicLanStatus() };
    } catch (err) {
      return { ok: false, error: err?.code === "EADDRINUSE" ? "lan_port_in_use" : err?.message || "lan_host_start_failed" };
    }
  });

  ipcMain.handle("lan:stop-host", async (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    try {
      await lanHostController.stop();
      if (lanMode === "host") lanMode = "standalone";
      saveLanConfig(getLanConfigPath(), { mode: "standalone" }, HW_E2E ? null : safeStorage);
      broadcastLanStatus();
      return { ok: true, ...getPublicLanStatus() };
    } catch (err) {
      return { ok: false, error: err?.message || "lan_host_stop_failed" };
    }
  });

  ipcMain.handle("lan:create-pairing", (event, payload = {}) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    const user = getSessionUser(event);
    return lanHostController.createPairing({
      label: payload?.label,
      branchId: payload?.branchId,
      advertiseHost: payload?.advertiseHost,
      createdByUserId: user?.id || "",
    });
  });

  ipcMain.handle("lan:list-terminals", (event) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    return { ok: true, terminals: lanHostController.listTerminals() };
  });

  ipcMain.handle("lan:revoke-terminal", (event, payload = {}) => {
    if (!hasOwnerSession(event)) return { ok: false, error: "not_authorized" };
    const terminalId = String(payload?.terminalId || "").trim();
    if (!terminalId) return { ok: false, error: "lan_terminal_not_found" };
    const user = getSessionUser(event);
    const res = lanHostController.revokeTerminal(terminalId, user?.id || "");
    broadcastLanStatus();
    return res;
  });

  ipcMain.handle("lan:pair-terminal", async (event, payload = {}) => {
    if (lanMode === "host") {
      return { ok: false, error: "lan_host_active_stop_first" };
    }
    if (ownerExistsInStore() && !hasOwnerSession(event)) {
      return { ok: false, error: "not_authorized" };
    }
    const pairingToken = String(payload?.pairingToken || "").trim();
    const label = String(payload?.label || "").trim();
    if (!pairingToken) return { ok: false, error: "lan_invalid_pairing_token" };
    if (!HW_E2E && !safeStorage.isEncryptionAvailable()) return { ok: false, error: "lan_safe_storage_unavailable" };
    try {
      const paired = await pairWithLanHost({ pairingToken, label });
      saveLanConfig(
        getLanConfigPath(),
        { mode: "client", client: paired },
        HW_E2E ? null : safeStorage,
      );
      rendererSessions.clear();
      rendererFinancialRevisions.clear();
      activateLanClientFn(paired);
      return { ok: true, ...getPublicLanStatus() };
    } catch (err) {
      return { ok: false, error: err?.message || "lan_pairing_failed" };
    }
  });

  ipcMain.handle("lan:disconnect-client", (event) => {
    const clientState = lanClient?.getStatus()?.status;
    const canDisconnect = lanMode !== "client" || clientState === "revoked" || hasOwnerSession(event);
    if (!canDisconnect) {
      return { ok: false, error: "not_authorized" };
    }
    if (lanClient) {
      lanClient.stop();
      lanClient = null;
    }
    clientStorageCache = {};
    if (lanMode === "client") lanMode = "standalone";
    saveLanConfig(getLanConfigPath(), { mode: "standalone" }, HW_E2E ? null : safeStorage);
    rendererSessions.clear();
    rendererFinancialRevisions.clear();
    broadcastLanStatus();
    return { ok: true, ...getPublicLanStatus() };
  });

  ipcMain.handle("lan:reconnect-client", () => {
    if (lanMode !== "client" || !lanClient) {
      return { ok: false, error: "lan_not_client_mode" };
    }
    lanClient.connectEvents();
    return { ok: true, ...getPublicLanStatus() };
  });
}

app.whenReady().then(() => {
  phase9Record("electron-ready-from-module-load", PHASE9_MODULE_STARTED, {
    processUptimeMs: Math.round(process.uptime() * 1000),
  });
  // ── SECURITY: Set Content Security Policy ──────────────────────────
  const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const portalSrc = REFERRAL_PORTAL_ORIGIN ? ` ${REFERRAL_PORTAL_ORIGIN}` : "";
    const cspDirectives = isDev
      ? `default-src 'self' 'unsafe-inline' 'unsafe-eval'; img-src 'self' data: blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://app.bosta.co https://tracking.bosta.co${portalSrc};`
      : `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://app.bosta.co https://tracking.bosta.co${portalSrc}; object-src 'none'; base-uri 'self'; form-action 'self';`;
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [cspDirectives],
      },
    });
  });

  // ── SECURITY: Block dangerous permission requests ─────────────────
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      const allowed = ["clipboard-read", "clipboard-sanitized-write"];
      callback(allowed.includes(permission));
    },
  );

  registerIpc();
  openDatabase();
  void bootstrapLanMode();

  // Start heartbeat API polling
  void checkLicenseOnline();
  setInterval(() => {
    void checkLicenseOnline();
  }, 30 * 1000);
  setTimeout(() => void syncCommerceOnline({ force: true }), 15 * 1000);
  setInterval(() => void syncCommerceOnline(), 2 * 60 * 1000);

  // Cloud archive — much heavier than the commerce snapshot (scrypt plus the
  // whole store), so it runs on a slower cadence and skips unchanged state via
  // its own content hash. A no-op costs one hash of the kv_store.
  setTimeout(() => void syncCloudArchive(), 90 * 1000);
  setInterval(() => void syncCloudArchive(), 30 * 60 * 1000);

  // Auto-update check — first check after 30 s, then every 5 min.
  setTimeout(() => {
    void checkForUpdateOnline("startup");
    _updateCheckTimer = setInterval(() => {
      void checkForUpdateOnline("scheduled");
    }, UPDATE_CHECK_INTERVAL_MS);
  }, 30 * 1000);

  if (isSmokeTestRun()) {
    // SECURITY: Removed console.log of license status
    exitForSmokeTest();
    return;
  }
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  isQuitting = true;
  if (lanClient) {
    try { lanClient.stop(); } catch { /* ignore */ }
    lanClient = null;
  }
  if (lanHostController) {
    void lanHostController.stop().catch(() => {});
  }
  if (projectionUpgradeWorker) void interruptProjectionUpgrade();
  // Install-on-quit: if a downloaded update is pending and the user opted in,
  // trigger the installer now so the machine restarts into the new version.
  if (_updateState.phase === "downloaded" && getUpdatePreferences().autoInstallOnQuit) {
    try {
      const { autoUpdater } = require("electron-updater");
      autoUpdater.quitAndInstall(false, true);
    } catch { /* best-effort */ }
  }
  try {
    db?.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    /* ignore */
  }
  try {
    closeDatabase();
  } catch {
    /* ignore */
  }
});
