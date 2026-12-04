"use strict";

const crypto = require("node:crypto");
const https = require("node:https");
const tls = require("node:tls");
const fs = require("node:fs");
const path = require("node:path");
const { loadOrCreateLanHostCert, normalizeFingerprint, listLocalIpv4Addresses } = require("./lan-cert.cjs");

const DEFAULT_LAN_PORT = 47845;
const PAIRING_TTL_MS = 10 * 60 * 1000;
const PAIRING_PREFIX = "PFLAN.";
const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15 MiB for full collection hydration/batches
const SSE_HEARTBEAT_MS = 20_000;
const SESSION_ABSOLUTE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SESSION_IDLE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

/**
 * Explicit allowlist of IPC channels permitted over LAN from paired terminals.
 * Host-local administrative channels (backup:*, storage:export/import, data-import:*,
 * lan:*, license:activate, updates:*, dialog:*, print:*) are strictly blocked.
 */
const LAN_ALLOWED_CHANNELS = new Set([
  // Setup, license mirror & session
  "setup:has-owner",
  "license:get-status",
  "branch-license:get-status",
  "projection:get-status",
  "auth:login",
  "auth:get-session",
  "auth:verify-second-factor",
  "auth:logout",
  "auth:change-password",
  "auth:update-profile",
  "mfa:get-own-status",
  "mfa:get-policy",
  // Storage & read queries
  "storage:adopt-financial-revision",
  "storage:get-batch",
  "storage:get-collection",
  "storage:get-dashboard-summary",
  "query:page",
  "query:detail",
  "query:global-search",
  "query:statement",
  "query:dues-parties",
  "query:catalog-search",
  "query:catalog-detail",
  "query:branch-stock-detail",
  "opening-balances:list",
  "installments:list",
  "cheques:list",
  // Atomic & idempotent business mutations
  "sales:create",
  "purchases:create",
  "payments:record",
  "payments:acknowledge-visible",
  "shipping:settle-cod",
  "inventory:adjust",
  "inventory:pending-adjustment",
  "inventory:acknowledge-adjustment",
  "stock:transfer",
  "stock:apply-take",
  "storage:set",
  "storage:set-batch",
  "storage:financial-mutation-receipt",
  "opening-balances:settle",
  "installments:create-schedule",
  "cheques:create",
  "cheques:deposit",
  "cheques:clear",
  "cheques:bounce",
  "cheques:cancel",
]);

/** Channels that mutate business/financial state and trigger SSE revision broadcast. */
const LAN_MUTATING_CHANNELS = new Set([
  "sales:create",
  "purchases:create",
  "payments:record",
  "shipping:settle-cod",
  "inventory:adjust",
  "stock:transfer",
  "stock:apply-take",
  "storage:set",
  "storage:set-batch",
  "opening-balances:settle",
  "installments:create-schedule",
  "cheques:create",
  "cheques:deposit",
  "cheques:clear",
  "cheques:bounce",
  "cheques:cancel",
]);

/** Channels allowed BEFORE a terminal user logs in (bootstrap + auth). */
const LAN_PRE_AUTH_CHANNELS = new Set([
  "setup:has-owner",
  "license:get-status",
  "auth:login",
  "auth:get-session",
  "auth:verify-second-factor",
  "auth:logout",
]);

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex");
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length || left.length === 0) return false;
  return crypto.timingSafeEqual(left, right);
}

function encodePairingToken(payload) {
  return PAIRING_PREFIX + Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodePairingToken(raw) {
  const trimmed = String(raw || "").replace(/\s+/g, "").trim();
  if (!trimmed.startsWith(PAIRING_PREFIX)) throw new Error("lan_invalid_pairing_token");
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(trimmed.slice(PAIRING_PREFIX.length), "base64url").toString("utf8"));
  } catch {
    throw new Error("lan_invalid_pairing_token");
  }
  const host = String(parsed?.host || "").trim();
  const port = Number(parsed?.port);
  const fingerprint = normalizeFingerprint(parsed?.fingerprint);
  const code = String(parsed?.code || "").trim();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || fingerprint.length !== 64 || !code) {
    throw new Error("lan_invalid_pairing_token");
  }
  return {
    v: 1,
    host,
    port,
    fingerprint,
    code,
    branchId: String(parsed?.branchId || "").trim(),
    label: String(parsed?.label || "").trim(),
    shopName: String(parsed?.shopName || "").trim(),
  };
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error("lan_payload_too_large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("lan_invalid_json"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body, "utf8"),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/**
 * Loads/saves encrypted or protected LAN client/host config in userData.
 */
function loadLanConfig(configPath, safeStorage) {
  try {
    if (!fs.existsSync(configPath)) return { mode: "standalone" };
    const stored = JSON.parse(fs.readFileSync(configPath, "utf8"));
    if (!stored || typeof stored !== "object") return { mode: "standalone" };
    const cfg = { ...stored };
    if (cfg.client && cfg.client.secretEncrypted && cfg.client.secretData) {
      if (!safeStorage?.isEncryptionAvailable()) return { mode: "standalone" };
      cfg.client = {
        ...cfg.client,
        terminalSecret: safeStorage.decryptString(Buffer.from(cfg.client.secretData, "base64")),
      };
      delete cfg.client.secretData;
      delete cfg.client.secretEncrypted;
    }
    return cfg;
  } catch {
    return { mode: "standalone" };
  }
}

function saveLanConfig(configPath, config, safeStorage) {
  const clone = JSON.parse(JSON.stringify(config || { mode: "standalone" }));
  if (clone.client && typeof clone.client.terminalSecret === "string") {
    const encrypted = Boolean(safeStorage?.isEncryptionAvailable());
    if (safeStorage && !encrypted) throw new Error("lan_safe_storage_unavailable");
    if (encrypted) {
      clone.client.secretEncrypted = true;
      clone.client.secretData = safeStorage.encryptString(clone.client.terminalSecret).toString("base64");
      delete clone.client.terminalSecret;
    }
  }
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const tmp = `${configPath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clone, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, configPath);
}

/**
 * Creates the LAN Host service that exposes PartFlow's authenticated, branch-scoped,
 * idempotent atomic handlers over TLS to paired local POS terminals.
 */
function createLanHostController(deps) {
  const {
    certPath,
    safeStorage = null,
    readTerminals,
    writeTerminals,
    invokeHandler,
    getSessionUserBySenderId,
    clearSenderSession,
    getFinancialRevision,
    getShopName = () => "PartFlow",
    getAppVersion = () => "10.5.8",
    onRevisionBroadcast = () => {},
    sessionAbsoluteTtlMs = SESSION_ABSOLUTE_TTL_MS,
    sessionIdleTtlMs = SESSION_IDLE_TTL_MS,
    now = () => Date.now(),
  } = deps;

  let server = null;
  let boundPort = null;
  let boundAddress = null;
  let certInfo = null;
  const pendingPairings = new Map(); // code -> { code, label, branchId, createdAt, expiresAt, createdByUserId }
  const activeSessions = new Map(); // sessionToken -> { terminalId, senderId, createdAt, lastActivityAt }
  const sseClients = new Map(); // terminalId -> Set<ServerResponse>
  const pairAttempts = new Map(); // ip -> { count, resetAt }

  function sanitizeTerminal(t) {
    return {
      id: t.id,
      label: t.label,
      branchId: t.branchId || "",
      createdAt: t.createdAt,
      createdByUserId: t.createdByUserId || "",
      lastSeenAt: t.lastSeenAt || null,
      lastUserId: t.lastUserId || null,
      lastUserName: t.lastUserName || null,
      revokedAt: t.revokedAt || null,
      status: t.revokedAt ? "revoked" : (sseClients.get(t.id)?.size ? "online" : "paired"),
    };
  }

  function listTerminals() {
    const list = readTerminals() || [];
    return list.map(sanitizeTerminal);
  }

  function authenticateTerminalRequest(req) {
    const terminalId = String(req.headers["x-partflow-terminal-id"] || "").trim();
    const authHeader = String(req.headers.authorization || "").trim();
    const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    if (!terminalId || !token) return { ok: false, status: 401, error: "lan_terminal_unauthorized" };

    const terminals = readTerminals() || [];
    const terminal = terminals.find((t) => t.id === terminalId);
    if (!terminal) return { ok: false, status: 401, error: "lan_terminal_unknown" };
    if (terminal.revokedAt) return { ok: false, status: 403, error: "terminal_revoked" };

    const incomingHash = sha256Hex(token);
    if (!safeEqualHex(incomingHash, terminal.secretHash)) {
      return { ok: false, status: 401, error: "lan_terminal_unauthorized" };
    }
    return { ok: true, terminal };
  }

  function isSessionExpired(entry, nowMs) {
    if (!entry) return true;
    if (typeof entry.createdAt === "number" && nowMs - entry.createdAt > sessionAbsoluteTtlMs) return true;
    if (typeof entry.lastActivityAt === "number" && nowMs - entry.lastActivityAt > sessionIdleTtlMs) return true;
    return false;
  }

  function pruneExpiredSessions(nowMs) {
    for (const [token, entry] of activeSessions.entries()) {
      if (isSessionExpired(entry, nowMs)) {
        activeSessions.delete(token);
        try {
          clearSenderSession(entry.senderId);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }

  function revokeUserSessions(userId) {
    const targetId = String(userId || "").trim();
    if (!targetId) return 0;
    let revoked = 0;
    for (const [token, info] of activeSessions.entries()) {
      let user = null;
      try {
        user = getSessionUserBySenderId(info.senderId);
      } catch {
        user = null;
      }
      if (user && user.id === targetId) {
        activeSessions.delete(token);
        revoked += 1;
        try {
          clearSenderSession(info.senderId);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    return revoked;
  }

  function disconnectTerminal(terminalId, revoked = false) {
    for (const [token, info] of activeSessions.entries()) {
      if (info.terminalId === terminalId) {
        activeSessions.delete(token);
        try {
          clearSenderSession(info.senderId);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    const streams = sseClients.get(terminalId);
    if (streams) {
      for (const res of streams) {
        try {
          if (revoked) res.write(`event: revoked\ndata: ${JSON.stringify({ terminalId })}\n\n`);
          res.end();
        } catch {
          // Ignore broken pipe
        }
      }
      sseClients.delete(terminalId);
    }
  }

  function createPairing({ label = "", branchId = "", createdByUserId = "", advertiseHost = "" } = {}) {
    if (!server || !certInfo || !boundPort) {
      return { ok: false, error: "lan_host_not_running" };
    }
    // Prune expired pairing codes
    const now = Date.now();
    for (const [c, p] of pendingPairings.entries()) {
      if (p.expiresAt <= now) pendingPairings.delete(c);
    }
    const code = crypto.randomBytes(6).toString("hex").toUpperCase();
    const expiresAt = now + PAIRING_TTL_MS;
    const cleanLabel = String(label || "نقطة بيع فرعية").trim().slice(0, 64) || "نقطة بيع فرعية";
    const cleanBranchId = String(branchId || "").trim();
    pendingPairings.set(code, {
      code,
      label: cleanLabel,
      branchId: cleanBranchId,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      createdByUserId: String(createdByUserId || ""),
    });
    const ips = listLocalIpv4Addresses();
    const preferredHost =
      String(advertiseHost || "").trim() ||
      ips.find((ip) => ip !== "127.0.0.1") ||
      "127.0.0.1";
    const payload = {
      v: 1,
      host: preferredHost,
      port: boundPort,
      fingerprint: certInfo.fingerprintSha256,
      code,
      label: cleanLabel,
      branchId: cleanBranchId,
      shopName: getShopName(),
    };
    return {
      ok: true,
      code,
      pairingToken: encodePairingToken(payload),
      host: preferredHost,
      port: boundPort,
      fingerprint: certInfo.fingerprintSha256,
      branchId: cleanBranchId,
      label: cleanLabel,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  function revokeTerminal(terminalId, revokedByUserId = "") {
    const terminals = readTerminals() || [];
    const idx = terminals.findIndex((t) => t.id === terminalId);
    if (idx === -1) return { ok: false, error: "lan_terminal_not_found" };
    if (!terminals[idx].revokedAt) {
      terminals[idx] = {
        ...terminals[idx],
        revokedAt: new Date().toISOString(),
        revokedByUserId: String(revokedByUserId || ""),
      };
      writeTerminals(terminals);
    }
    disconnectTerminal(terminalId, true);
    return { ok: true, terminal: sanitizeTerminal(terminals[idx]) };
  }

  function broadcastRevision(meta = {}) {
    const payload = {
      type: "revision",
      financialRevision: Number(getFinancialRevision?.() || 0),
      channel: meta.channel || "",
      sourceTerminalId: meta.sourceTerminalId || "host",
      at: new Date().toISOString(),
    };
    const frame = `event: revision\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const streams of sseClients.values()) {
      for (const res of streams) {
        try {
          res.write(frame);
        } catch {
          // Dead sockets are cleaned up on 'close'
        }
      }
    }
    try {
      onRevisionBroadcast(payload);
    } catch {
      // Ignore listener errors
    }
  }

  function touchTerminal(terminalId, user) {
    try {
      const terminals = readTerminals() || [];
      const idx = terminals.findIndex((t) => t.id === terminalId);
      if (idx === -1) return;
      const nowIso = new Date().toISOString();
      const prev = terminals[idx];
      const nextUserId = user?.id || prev.lastUserId || null;
      const nextUserName = user?.name || user?.username || prev.lastUserName || null;
      // Avoid excessive disk writes: update at most every 15s or when user changes
      if (
        prev.lastUserId === nextUserId &&
        prev.lastSeenAt &&
        Date.now() - Date.parse(prev.lastSeenAt) < 15_000
      ) {
        return;
      }
      terminals[idx] = {
        ...prev,
        lastSeenAt: nowIso,
        lastUserId: nextUserId,
        lastUserName: nextUserName,
      };
      writeTerminals(terminals);
    } catch {
      // Best-effort presence update
    }
  }

  function makeSyntheticEvent(senderId, terminal) {
    return {
      sender: {
        id: senderId,
        once() {},
        isDestroyed() {
          return false;
        },
      },
      lanTerminal: {
        id: terminal.id,
        label: terminal.label,
        branchId: terminal.branchId || "",
      },
    };
  }

  function checkPairRateLimit(ip) {
    const now = Date.now();
    const rec = pairAttempts.get(ip);
    if (!rec || rec.resetAt <= now) {
      pairAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    if (rec.count >= 12) return false;
    rec.count += 1;
    return true;
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url || "/", "https://localhost");

    if (req.method === "GET" && url.pathname === "/api/lan/health") {
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/lan/pair") {
      const ip = String(req.socket?.remoteAddress || "unknown");
      if (!checkPairRateLimit(ip)) {
        return sendJson(res, 429, { ok: false, error: "lan_pairing_rate_limited" });
      }
      let body;
      try {
        body = await readJsonBody(req, 64 * 1024);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
      const code = String(body?.code || "").trim().toUpperCase();
      const pending = pendingPairings.get(code);
      if (!pending || pending.expiresAt <= Date.now()) {
        pendingPairings.delete(code);
        return sendJson(res, 401, { ok: false, error: "lan_pairing_invalid_or_expired" });
      }
      // Single-use pairing code: consume immediately
      pendingPairings.delete(code);

      const terminalId = `term-${crypto.randomUUID().slice(0, 12)}`;
      const terminalSecret = crypto.randomBytes(32).toString("base64url");
      const label = String(body?.label || pending.label || "نقطة بيع فرعية").trim().slice(0, 64) || "نقطة بيع فرعية";
      const record = {
        id: terminalId,
        label,
        branchId: pending.branchId || "",
        secretHash: sha256Hex(terminalSecret),
        createdAt: new Date().toISOString(),
        createdByUserId: pending.createdByUserId || "",
        lastSeenAt: new Date().toISOString(),
        lastUserId: null,
        lastUserName: null,
        revokedAt: null,
        revokedByUserId: null,
      };
      const terminals = readTerminals() || [];
      terminals.push(record);
      writeTerminals(terminals);

      return sendJson(res, 200, {
        ok: true,
        terminalId,
        terminalSecret,
        label: record.label,
        branchId: record.branchId,
        shopName: getShopName(),
        fingerprint: certInfo?.fingerprintSha256 || "",
      });
    }

    if (req.method === "GET" && url.pathname === "/api/lan/events") {
      const auth = authenticateTerminalRequest(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      });
      res.write(
        `event: connected\ndata: ${JSON.stringify({
          terminalId: auth.terminal.id,
          branchId: auth.terminal.branchId || "",
          financialRevision: Number(getFinancialRevision?.() || 0),
        })}\n\n`,
      );
      let set = sseClients.get(auth.terminal.id);
      if (!set) {
        set = new Set();
        sseClients.set(auth.terminal.id, set);
      }
      set.add(res);
      touchTerminal(auth.terminal.id, null);

      const hb = setInterval(() => {
        if (!res.writableEnded) {
          try {
            res.write(": ping\n\n");
          } catch {
            clearInterval(hb);
          }
        }
      }, SSE_HEARTBEAT_MS);
      if (typeof hb.unref === "function") hb.unref();

      res.on("close", () => {
        clearInterval(hb);
        const current = sseClients.get(auth.terminal.id);
        if (current) {
          current.delete(res);
          if (current.size === 0) sseClients.delete(auth.terminal.id);
        }
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/lan/rpc") {
      // Check credentials again after reading the body. The terminal can be revoked while the request is arriving.
      const initialAuth = authenticateTerminalRequest(req);
      if (!initialAuth.ok) return sendJson(res, initialAuth.status, { ok: false, error: initialAuth.error });

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }

      const auth = authenticateTerminalRequest(req);
      if (!auth.ok) return sendJson(res, auth.status, { ok: false, error: auth.error });
      const channel = String(body?.channel || "").trim();
      const args = Array.isArray(body?.args) ? body.args : [];
      if (!LAN_ALLOWED_CHANNELS.has(channel)) {
        return sendJson(res, 403, { ok: false, error: "lan_channel_forbidden", channel });
      }

      const nowMs = now();
      pruneExpiredSessions(nowMs);
      let sessionToken = String(req.headers["x-partflow-session"] || "").trim();
      let sessionEntry = sessionToken ? activeSessions.get(sessionToken) : null;
      if (sessionEntry && (sessionEntry.terminalId !== auth.terminal.id || isSessionExpired(sessionEntry, nowMs))) {
        if (sessionEntry.terminalId === auth.terminal.id) {
          activeSessions.delete(sessionToken);
          try {
            clearSenderSession(sessionEntry.senderId);
          } catch {
            // Ignore cleanup errors
          }
        }
        sessionEntry = null;
        sessionToken = "";
      }

      if (!LAN_PRE_AUTH_CHANNELS.has(channel) && (!sessionEntry || !getSessionUserBySenderId(sessionEntry.senderId))) {
        return sendJson(res, 401, { ok: false, error: "not_authenticated" });
      }
      if (sessionEntry) {
        sessionEntry.lastActivityAt = nowMs;
      } else if (channel === "auth:login") {
        sessionToken = crypto.randomBytes(24).toString("base64url");
        sessionEntry = {
          terminalId: auth.terminal.id,
          senderId: `lan:${auth.terminal.id}:${crypto.randomUUID()}`,
          createdAt: nowMs,
          lastActivityAt: nowMs,
        };
        activeSessions.set(sessionToken, sessionEntry);
      }

      const senderId = sessionEntry?.senderId;
      const syntheticEvent = makeSyntheticEvent(senderId, auth.terminal);

      // Enforce branch restriction on commands that explicitly target a branchId
      if (auth.terminal.branchId && args[0] && typeof args[0] === "object") {
        const targetBranch = args[0].branchId || args[0].fromBranchId || "";
        if (targetBranch && targetBranch !== auth.terminal.branchId) {
          return sendJson(res, 403, { ok: false, error: "branch_access_denied" });
        }
      }

      const revisionBefore = Number(getFinancialRevision?.() || 0);
      try {
        const result = await invokeHandler(channel, syntheticEvent, args);
        if (sessionEntry && activeSessions.get(sessionToken) !== sessionEntry) {
          clearSenderSession(senderId);
          return sendJson(res, 401, { ok: false, error: "not_authenticated" });
        }

        // Enforce terminal branch compatibility immediately after login / MFA
        if ((channel === "auth:login" || channel === "auth:verify-second-factor") && auth.terminal.branchId) {
          const loggedInUser = getSessionUserBySenderId(senderId);
          if (loggedInUser && loggedInUser.role !== "owner" && loggedInUser.branchId && loggedInUser.branchId !== auth.terminal.branchId) {
            clearSenderSession(senderId);
            activeSessions.delete(sessionToken);
            return sendJson(res, 403, {
              ok: false,
              error: "terminal_branch_mismatch",
              result: { ok: false, error: "terminal_branch_mismatch" },
            });
          }
        }

        const currentUser = senderId ? getSessionUserBySenderId(senderId) : null;
        const keepLoginSession = Boolean(currentUser || result?.requiresSecondFactor || result?.requiresMfaEnrollment);
        if (channel === "auth:logout" || (channel === "auth:login" && !keepLoginSession)) {
          activeSessions.delete(sessionToken);
          if (senderId) clearSenderSession(senderId);
        }
        touchTerminal(auth.terminal.id, currentUser);

        const revisionAfter = Number(getFinancialRevision?.() || 0);
        if (LAN_MUTATING_CHANNELS.has(channel) || revisionAfter !== revisionBefore) {
          broadcastRevision({ channel, sourceTerminalId: auth.terminal.id });
        }

        const scopedResult = channel.startsWith("auth:") && auth.terminal.branchId && result?.user
          ? { ...result, user: { ...result.user, branchId: auth.terminal.branchId } }
          : result;
        return sendJson(res, 200, {
          ok: true,
          ...(channel === "auth:login" && keepLoginSession ? { sessionToken } : {}),
          financialRevision: revisionAfter,
          result: scopedResult,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || "lan_rpc_error");
        const statusCode =
          msg === "branch_access_denied" || msg === "not_authorized" || msg === "shift_access_denied"
            ? 403
            : msg === "not_authenticated"
              ? 401
              : 500;
        return sendJson(res, statusCode, { ok: false, error: msg });
      }
    }

    return sendJson(res, 404, { ok: false, error: "lan_not_found" });
  }

  async function start({ port = DEFAULT_LAN_PORT, bindAddress = "0.0.0.0" } = {}) {
    if (server) {
      return {
        ok: true,
        running: true,
        port: boundPort,
        bindAddress: boundAddress,
        fingerprint: certInfo?.fingerprintSha256 || "",
        localAddresses: listLocalIpv4Addresses(),
      };
    }
    certInfo = loadOrCreateLanHostCert(certPath, { safeStorage });
    const srv = https.createServer(
      {
        key: certInfo.keyPem,
        cert: certInfo.certPem,
        minVersion: "TLSv1.2",
      },
      (req, res) => {
        handleRequest(req, res).catch((err) => {
          sendJson(res, 500, { ok: false, error: err?.message || "lan_internal_error" });
        });
      },
    );

    await new Promise((resolve, reject) => {
      srv.once("error", reject);
      srv.listen(Number(port), bindAddress, () => {
        srv.removeListener("error", reject);
        resolve();
      });
    });

    server = srv;
    const addr = srv.address();
    boundPort = typeof addr === "object" && addr ? addr.port : Number(port);
    boundAddress = bindAddress;

    return {
      ok: true,
      running: true,
      port: boundPort,
      bindAddress: boundAddress,
      fingerprint: certInfo.fingerprintSha256,
      localAddresses: listLocalIpv4Addresses(),
    };
  }

  async function stop() {
    const terminals = new Set([...sseClients.keys(), ...Array.from(activeSessions.values(), entry => entry.terminalId)]);
    for (const terminalId of terminals) disconnectTerminal(terminalId);
    pendingPairings.clear();
    if (!server) return { ok: true, running: false };
    const closing = server;
    server = null;
    boundPort = null;
    boundAddress = null;
    await new Promise((resolve) => {
      try {
        closing.closeAllConnections?.();
      } catch {
        // Ignore
      }
      closing.close(() => resolve());
    });
    return { ok: true, running: false };
  }

  function getStatus() {
    return {
      running: Boolean(server),
      port: boundPort,
      bindAddress: boundAddress,
      fingerprint: certInfo?.fingerprintSha256 || "",
      localAddresses: listLocalIpv4Addresses(),
      onlineCount: sseClients.size,
      terminals: listTerminals(),
    };
  }

  return {
    start,
    stop,
    getStatus,
    createPairing,
    listTerminals,
    revokeTerminal,
    revokeUserSessions,
    broadcastRevision,
  };
}

/**
 * Low-level TLS-pinned HTTPS request helper. Strictly enforces SHA-256 certificate
 * fingerprint pinning against the paired host's self-signed X.509 certificate.
 */
function pinnedConnection(expected, timeoutMs) {
  return ({ host, port }, callback) => {
    const socket = tls.connect({ host, port, rejectUnauthorized: false, minVersion: "TLSv1.2" });
    const timer = setTimeout(() => socket.destroy(new Error("lan_request_timeout")), timeoutMs);
    const fail = (error) => {
      clearTimeout(timer);
      callback(error);
    };
    socket.once("error", fail);
    socket.once("secureConnect", () => {
      const actual = normalizeFingerprint(socket.getPeerCertificate()?.fingerprint256);
      if (!actual || !safeEqualHex(actual, expected)) {
        socket.destroy(new Error("lan_tls_fingerprint_mismatch"));
        return;
      }
      clearTimeout(timer);
      socket.removeListener("error", fail);
      // Node queues the HTTP request until this verified socket is handed over.
      callback(null, socket);
    });
  };
}

function pinnedHttpsRequest({ host, port, method, reqPath, headers = {}, body = null, expectedFingerprint, timeoutMs = 15_000 }) {
  const expected = normalizeFingerprint(expectedFingerprint);
  if (expected.length !== 64) {
    return Promise.reject(new Error("lan_invalid_fingerprint"));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    const req = https.request(
      {
        host,
        port,
        method,
        path: reqPath,
        headers,
        createConnection: pinnedConnection(expected, timeoutMs),
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = text ? JSON.parse(text) : {};
          } catch {
            json = { ok: false, error: "lan_invalid_response" };
          }
          finish(resolve, { statusCode: res.statusCode || 500, body: json });
        });
        res.on("error", (err) => finish(reject, err));
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error("lan_request_timeout"));
    });
    req.on("error", (err) => {
      finish(reject, err);
    });

    if (body !== null && body !== undefined) {
      req.write(typeof body === "string" ? body : JSON.stringify(body));
    }
    req.end();
  });
}

/**
 * Pairs a terminal device with a LAN Host using a `PFLAN.<...>` token over TLS-pinned HTTPS.
 */
async function pairWithLanHost({ pairingToken, label = "", timeoutMs = 10_000 }) {
  const parsed = decodePairingToken(pairingToken);
  const body = JSON.stringify({
    code: parsed.code,
    label: String(label || parsed.label || "").trim(),
  });
  const res = await pinnedHttpsRequest({
    host: parsed.host,
    port: parsed.port,
    method: "POST",
    reqPath: "/api/lan/pair",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body, "utf8"),
    },
    body,
    expectedFingerprint: parsed.fingerprint,
    timeoutMs,
  });
  if (res.statusCode !== 200 || !res.body?.ok) {
    throw new Error(res.body?.error || "lan_pairing_failed");
  }
  return {
    host: parsed.host,
    port: parsed.port,
    fingerprint: parsed.fingerprint,
    terminalId: res.body.terminalId,
    terminalSecret: res.body.terminalSecret,
    label: res.body.label,
    branchId: res.body.branchId || "",
    shopName: res.body.shopName || parsed.shopName || "",
  };
}

/**
 * Creates a LAN Terminal Client that proxies allowed IPC calls to a paired LAN Host
 * over TLS-pinned HTTPS and subscribes to live SSE revision broadcasts.
 */
function createLanClient(config, callbacks = {}) {
  const onStatusChange = callbacks.onStatusChange || (() => {});
  const onRevision = callbacks.onRevision || (() => {});
  const onRevoked = callbacks.onRevoked || (() => {});

  let sessionToken = "";
  let status = "connecting"; // connecting | connected | reconnecting | offline | revoked
  let lastError = null;
  let lastRevision = 0;
  let hasConnected = false;
  let stopped = false;
  let sseReq = null;
  let reconnectTimer = null;
  let backoffMs = 1000;
  let dropNextReply = null; // Test-only fault hook: { channel }

  function setStatus(next, err = null) {
    if (status === next && lastError === err) return;
    status = next;
    lastError = err;
    try {
      onStatusChange({ status, lastError, lastRevision, host: config.host, port: config.port, terminalId: config.terminalId, branchId: config.branchId || "" });
    } catch {
      // Ignore UI errors
    }
  }

  function scheduleReconnect() {
    if (stopped || status === "revoked") return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    setStatus("reconnecting", lastError);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectEvents();
    }, backoffMs);
    if (typeof reconnectTimer.unref === "function") reconnectTimer.unref();
    backoffMs = Math.min(10_000, backoffMs * 2);
  }

  function connectEvents() {
    if (stopped || status === "revoked") return;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const previous = sseReq;
    sseReq = null;
    previous?.destroy();

    const expected = normalizeFingerprint(config.fingerprint);
    const req = https.request(
      {
        host: config.host,
        port: config.port,
        method: "GET",
        path: "/api/lan/events",
        headers: {
          "X-PartFlow-Terminal-Id": config.terminalId,
          Authorization: `Bearer ${config.terminalSecret}`,
          Accept: "text/event-stream",
        },
        createConnection: pinnedConnection(expected, 15_000),
      },
      (res) => {
        if (sseReq !== req) {
          res.destroy();
          return;
        }
        if (res.statusCode === 403) {
          res.resume();
          setStatus("revoked", "terminal_revoked");
          onRevoked();
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          lastError = `lan_events_http_${res.statusCode}`;
          scheduleReconnect();
          return;
        }

        backoffMs = 1000;
        setStatus("connected", null);

        let buffer = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          buffer += chunk;
          let idx;
          while ((idx = buffer.indexOf("\n\n")) !== -1) {
            const rawEvent = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const lines = rawEvent.split(/\r?\n/);
            let eventName = "message";
            let dataStr = "";
            for (const line of lines) {
              if (line.startsWith("event:")) eventName = line.slice(6).trim();
              else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
            }
            if (!dataStr) continue;
            let parsed = null;
            try {
              parsed = JSON.parse(dataStr);
            } catch {
              continue;
            }
            if (eventName === "revoked") {
              setStatus("revoked", "terminal_revoked");
              onRevoked();
              return;
            }
            if (eventName === "connected" || eventName === "revision") {
              const rev = Number(parsed?.financialRevision || 0);
              const refresh = eventName === "revision" || hasConnected;
              lastRevision = rev;
              hasConnected = true;
              if (refresh) {
                try {
                  onRevision(eventName === "connected"
                    ? { type: "resync", financialRevision: rev, channel: "", sourceTerminalId: "host", at: new Date().toISOString() }
                    : parsed);
                } catch {
                  // Ignore callback errors
                }
              }
            }
          }
        });
        res.on("error", (err) => { lastError = err.message; });
        res.once("close", () => {
          if (sseReq !== req || stopped || status === "revoked") return;
          sseReq = null;
          lastError ||= "lan_connection_closed";
          scheduleReconnect();
        });
      },
    );

    req.on("error", (err) => {
      if (sseReq !== req || stopped || status === "revoked") return;
      sseReq = null;
      lastError = err?.message || "lan_host_unreachable";
      setStatus("offline", lastError);
      if (lastError !== "lan_tls_fingerprint_mismatch") scheduleReconnect();
    });

    sseReq = req;
    req.end();
  }

  async function invoke(channel, args = [], options = {}) {
    if (status === "revoked") {
      throw new Error("terminal_revoked");
    }
    const payload = JSON.stringify({ channel, args });
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload, "utf8"),
      "X-PartFlow-Terminal-Id": config.terminalId,
      Authorization: `Bearer ${config.terminalSecret}`,
    };
    const requestSessionToken = sessionToken;
    if (requestSessionToken) headers["X-PartFlow-Session"] = requestSessionToken;

    let res;
    try {
      res = await pinnedHttpsRequest({
        host: config.host,
        port: config.port,
        method: "POST",
        reqPath: "/api/lan/rpc",
        headers,
        body: payload,
        expectedFingerprint: config.fingerprint,
        timeoutMs: options.timeoutMs || 20_000,
      });
    } catch (err) {
      const code = err?.message === "lan_tls_fingerprint_mismatch" ? "lan_tls_fingerprint_mismatch" : "lan_host_unreachable";
      setStatus("offline", code);
      throw new Error(code);
    }

    if (status === "revoked") throw new Error("terminal_revoked");
    if (stopped) throw new Error("lan_client_changed");

    if (dropNextReply && (!dropNextReply.channel || dropNextReply.channel === channel)) {
      dropNextReply = null;
      setStatus("reconnecting", "lan_reply_dropped_after_commit");
      throw new Error("lan_reply_dropped_after_commit");
    }

    if (res.statusCode === 403 && res.body?.error === "terminal_revoked") {
      setStatus("revoked", "terminal_revoked");
      onRevoked();
      throw new Error("terminal_revoked");
    }

    if (res.body && typeof res.body.sessionToken === "string") sessionToken = res.body.sessionToken;
    if ((channel === "auth:logout" || res.statusCode === 401) && sessionToken === requestSessionToken) sessionToken = "";
    if (typeof res.body?.financialRevision === "number" && res.body.financialRevision > lastRevision) {
      lastRevision = res.body.financialRevision;
    }

    if (res.statusCode === 200 && res.body?.ok) {
      if (status !== "connected") setStatus("connected", null);
      return res.body.result;
    }

    if (res.body?.result && typeof res.body.result === "object") {
      return res.body.result;
    }

    throw new Error(res.body?.error || `lan_rpc_failed_${res.statusCode}`);
  }

  function injectDropNextReply(channel = null) {
    dropNextReply = { channel };
  }

  function stop() {
    stopped = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const previous = sseReq;
    sseReq = null;
    previous?.destroy();
  }

  function getStatus() {
    return {
      status,
      lastError,
      lastRevision,
      host: config.host,
      port: config.port,
      terminalId: config.terminalId,
      label: config.label || "",
      branchId: config.branchId || "",
      shopName: config.shopName || "",
      fingerprint: config.fingerprint,
    };
  }

  return {
    connectEvents,
    invoke,
    stop,
    getStatus,
    injectDropNextReply,
  };
}

module.exports = {
  DEFAULT_LAN_PORT,
  PAIRING_TTL_MS,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  LAN_ALLOWED_CHANNELS,
  LAN_MUTATING_CHANNELS,
  LAN_PRE_AUTH_CHANNELS,
  encodePairingToken,
  decodePairingToken,
  loadLanConfig,
  saveLanConfig,
  createLanHostController,
  pairWithLanHost,
  createLanClient,
  pinnedHttpsRequest,
};
