import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TRIAL_TOKEN_PREFIX = "APTRL.";

export const DEFAULT_TRIAL_QUOTAS = Object.freeze({
  salesInvoices: 30,
  products: 60,
  purchaseInvoices: 10,
  parties: 20,
  returns: 8,
  quotations: 10,
});

export function canonicalStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

let cachedPrivateKey = null;
let cachedPublicKey = null;

export function getTrialSigningKeys() {
  if (cachedPrivateKey && cachedPublicKey) {
    return { privateKey: cachedPrivateKey, publicKey: cachedPublicKey };
  }

  let pem = null;
  if (process.env.TRIAL_PRIVATE_KEY_B64) {
    pem = Buffer.from(process.env.TRIAL_PRIVATE_KEY_B64, "base64").toString("utf8");
  } else {
    // Development convenience: read from repo `.license/trial-private.pem`
    const devPath = path.resolve(__dirname, "..", "..", "..", ".license", "trial-private.pem");
    if (fs.existsSync(devPath)) {
      pem = fs.readFileSync(devPath, "utf8");
    }
  }

  if (!pem) {
    throw new Error("Missing TRIAL_PRIVATE_KEY_B64 (run scripts/generate-trial-keypair.cjs first)");
  }

  cachedPrivateKey = crypto.createPrivateKey(pem);
  cachedPublicKey = crypto.createPublicKey(cachedPrivateKey);
  return { privateKey: cachedPrivateKey, publicKey: cachedPublicKey };
}

export function signTrialToken(unsignedPayload) {
  const { privateKey } = getTrialSigningKeys();
  const { signature: _ignored, ...clean } = unsignedPayload;
  const sig = crypto
    .sign(null, Buffer.from(canonicalStringify(clean)), privateKey)
    .toString("base64url");
  const full = { ...clean, signature: sig };
  return `${TRIAL_TOKEN_PREFIX}${Buffer.from(JSON.stringify(full), "utf8").toString("base64url")}`;
}

export function verifyTrialToken(token) {
  const normalized = String(token || "").replace(/\s+/g, "").trim();
  if (!normalized.startsWith(TRIAL_TOKEN_PREFIX)) {
    throw new Error("Invalid trial token prefix");
  }
  const decoded = JSON.parse(
    Buffer.from(normalized.slice(TRIAL_TOKEN_PREFIX.length), "base64url").toString("utf8"),
  );
  const { signature, ...unsignedPayload } = decoded;
  const { publicKey } = getTrialSigningKeys();
  const ok = crypto.verify(
    null,
    Buffer.from(canonicalStringify(unsignedPayload)),
    publicKey,
    Buffer.from(signature, "base64url"),
  );
  if (!ok) throw new Error("Invalid trial token signature");
  return decoded;
}

export function generateTrialCode() {
  const num = crypto.randomInt(1000, 9999);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const suffix = chars[crypto.randomInt(0, chars.length)] + chars[crypto.randomInt(0, chars.length)];
  return `PF-TRY-${num}${suffix}`;
}

export function hashPhone(phone) {
  return crypto.createHash("sha256").update(`pf-phone:${String(phone || "").trim()}`).digest("hex").slice(0, 32);
}

export function mergeHighWater(a = {}, b = {}) {
  const keys = ["salesInvoices", "products", "purchaseInvoices", "parties", "returns", "quotations"];
  const out = {};
  for (const k of keys) {
    const va = Number(a?.[k]) || 0;
    const vb = Number(b?.[k]) || 0;
    out[k] = Math.max(0, Math.floor(Math.max(va, vb)));
  }
  return out;
}
