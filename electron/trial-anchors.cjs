"use strict";
/**
 * 3-Anchor Monotonic Trial Usage Persistence for PartFlow 11.0.
 *
 * Defeats the "Snapshot / AppData Copy-Paste" attack where an offline user
 * copies `%APPDATA%\PartFlow` right after activating their trial (0/30 sales)
 * and restores that copy every time they hit the cap.
 *
 * Each anchor stores a compact JSON envelope authenticated with HMAC-SHA256
 * derived from `stableCoreHash` + a compile-time domain salt (so a user cannot
 * hand-edit the Registry value or secondary file to reset counters to 0):
 *   1. SQLite `kv_store` (`__trial_high_water`)
 *   2. Windows Registry (`HKCU\Software\DarTech\PartFlowState` / `StateBlob`)
 *   3. Secondary file (`%LOCALAPPDATA%\DarTech\pf-trial-state.bin`)
 *
 * All OS interactions (reg.exe, fs) are injectable via `createAnchorStore(deps)`
 * so Red-Team tests run deterministically in Vitest without touching the host OS.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  TRIAL_HIGH_WATER_KEY,
  emptyUsage,
  mergeHighWater,
  sanitizeUsage,
  detectSnapshotRollback,
} = require("./trial-core.cjs");
const { canonicalStringify } = require("./license-core.cjs");

const ANCHOR_SALT = "partflow-11-trial-anchor-v1";
const REGISTRY_KEY_PATH = "HKCU\\Software\\DarTech\\PartFlowState";
const REGISTRY_VALUE_NAME = "StateBlob";

function deriveAnchorMacKey(stableCoreHash) {
  return crypto
    .createHash("sha256")
    .update(`${ANCHOR_SALT}:${String(stableCoreHash || "")}`)
    .digest();
}

function sealAnchorPayload(usage, trialId, stableCoreHash, updatedAtIso) {
  const cleanUsage = sanitizeUsage(usage);
  const body = {
    v: 1,
    trialId: String(trialId || ""),
    usage: cleanUsage,
    updatedAt: updatedAtIso || new Date().toISOString(),
  };
  const mac = crypto
    .createHmac("sha256", deriveAnchorMacKey(stableCoreHash))
    .update(canonicalStringify(body))
    .digest("base64url");
  return Buffer.from(JSON.stringify({ ...body, mac }), "utf8").toString("base64url");
}

function unsealAnchorPayload(blob, expectedTrialId, stableCoreHash) {
  if (!blob || typeof blob !== "string") return null;
  try {
    const parsed = JSON.parse(Buffer.from(blob.trim(), "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || parsed.v !== 1 || !parsed.mac) return null;
    if (expectedTrialId && parsed.trialId !== expectedTrialId) return null;
    const { mac, ...body } = parsed;
    const expectedMac = crypto
      .createHmac("sha256", deriveAnchorMacKey(stableCoreHash))
      .update(canonicalStringify(body))
      .digest("base64url");
    const a = Buffer.from(String(mac), "utf8");
    const b = Buffer.from(expectedMac, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return {
      trialId: parsed.trialId,
      usage: sanitizeUsage(parsed.usage),
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return null;
  }
}

function defaultReadRegistry() {
  if (process.platform !== "win32") return null;
  try {
    const out = execFileSync(
      "reg.exe",
      ["query", REGISTRY_KEY_PATH, "/v", REGISTRY_VALUE_NAME],
      { encoding: "utf8", windowsHide: true, timeout: 2000, stdio: ["ignore", "pipe", "ignore"] },
    );
    const match = out.match(/StateBlob\s+REG_SZ\s+([^\r\n]+)/i);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function defaultWriteRegistry(blob) {
  if (process.platform !== "win32") return false;
  try {
    execFileSync(
      "reg.exe",
      ["add", REGISTRY_KEY_PATH, "/v", REGISTRY_VALUE_NAME, "/t", "REG_SZ", "/d", blob, "/f"],
      { encoding: "utf8", windowsHide: true, timeout: 2000, stdio: ["ignore", "ignore", "ignore"] },
    );
    return true;
  } catch {
    return false;
  }
}

function defaultSecondaryPath() {
  const base =
    process.env.LOCALAPPDATA ||
    process.env.PROGRAMDATA ||
    path.join(require("node:os").homedir(), ".partflow-state");
  return path.join(base, "DarTech", "pf-trial-state.bin");
}

function defaultReadSecondaryFile(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8").trim() || null;
  } catch {
    return null;
  }
}

function defaultWriteSecondaryFile(filePath, blob) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, blob, "utf8");
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates a 3-anchor monotonic trial usage store.
 *
 * @param deps.stableCoreHash    Stable hardware identity (MachineGuid + SMBIOS + Disk)
 * @param deps.storageGet        (key) => string | null (SQLite kv_store)
 * @param deps.storageSet        (key, value) => void (SQLite kv_store)
 * @param deps.readRegistry      optional override for tests
 * @param deps.writeRegistry     optional override for tests
 * @param deps.secondaryPath     optional override for tests
 * @param deps.readSecondaryFile optional override for tests
 * @param deps.writeSecondaryFile optional override for tests
 */
function createAnchorStore(deps) {
  const {
    stableCoreHash,
    storageGet,
    storageSet,
    readRegistry = defaultReadRegistry,
    writeRegistry = defaultWriteRegistry,
    secondaryPath = defaultSecondaryPath(),
    readSecondaryFile = () => defaultReadSecondaryFile(secondaryPath),
    writeSecondaryFile = (blob) => defaultWriteSecondaryFile(secondaryPath, blob),
  } = deps;

  function readAll(trialId) {
    const dbDecoded = unsealAnchorPayload(storageGet(TRIAL_HIGH_WATER_KEY), trialId, stableCoreHash);
    const regDecoded = unsealAnchorPayload(readRegistry(), trialId, stableCoreHash);
    const fileDecoded = unsealAnchorPayload(readSecondaryFile(), trialId, stableCoreHash);

    const dbUsage = dbDecoded ? dbDecoded.usage : emptyUsage();
    const regUsage = regDecoded ? regDecoded.usage : emptyUsage();
    const fileUsage = fileDecoded ? fileDecoded.usage : emptyUsage();
    const externalUsage = mergeHighWater(regUsage, fileUsage);
    const mergedUsage = mergeHighWater(dbUsage, externalUsage);
    const rollbackDetected = detectSnapshotRollback(dbUsage, externalUsage);

    return {
      dbUsage,
      externalUsage,
      mergedUsage,
      rollbackDetected,
      anchorsPresent: {
        db: Boolean(dbDecoded),
        registry: Boolean(regDecoded),
        file: Boolean(fileDecoded),
      },
    };
  }

  /**
   * Advances all 3 anchors monotonically. Even if caller passes a smaller
   * usage object, the persisted value is strictly `MAX(existing, incoming)`.
   */
  function writeMonotonic(trialId, incomingUsage, serverHighWater = null, now = new Date()) {
    const current = readAll(trialId);
    const nextUsage = mergeHighWater(current.mergedUsage, incomingUsage, serverHighWater);
    const blob = sealAnchorPayload(nextUsage, trialId, stableCoreHash, now.toISOString());

    storageSet(TRIAL_HIGH_WATER_KEY, blob);
    writeRegistry(blob);
    writeSecondaryFile(blob);

    return {
      usage: nextUsage,
      rollbackDetected: current.rollbackDetected,
    };
  }

  return {
    readAll,
    writeMonotonic,
  };
}

module.exports = {
  ANCHOR_SALT,
  REGISTRY_KEY_PATH,
  REGISTRY_VALUE_NAME,
  sealAnchorPayload,
  unsealAnchorPayload,
  createAnchorStore,
};
