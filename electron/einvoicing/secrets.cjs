"use strict";

// Encrypted secret manager for E-Invoicing credentials.
// Delegates encryption to main.cjs's `storeIntegrationSecret` / `readIntegrationSecret`
// (which uses `electron.safeStorage` with AES-256-GCM machine fallback) and prefixes keys
// with `__einv_secret::` so they are NEVER exported in backups or readable via renderer storage.

const SECRET_PREFIX = "__einv_secret::";

const SECRET_NAMES = [
  "clientSecret",
  "usbPin",
  "signerSharedSecret",
  "privateKey",
  "csrPem",
  "complianceBinarySecurityToken",
  "complianceSecret",
  "productionBinarySecurityToken",
  "productionSecret",
];

const SECRET_NAME_SET = new Set(SECRET_NAMES);

function secretKey(branchId, platform, environment, name) {
  if (!SECRET_NAME_SET.has(name)) throw new Error(`unknown_einvoice_secret:${name}`);
  const cleanBranch = String(branchId || "default").trim();
  const cleanPlatform = String(platform || "").trim();
  const cleanEnv = String(environment || "").trim();
  if (!cleanPlatform || !cleanEnv) throw new Error("invalid_secret_scope");
  return `${SECRET_PREFIX}${cleanBranch}::${cleanPlatform}::${cleanEnv}::${name}`;
}

function maskSecret(value) {
  const clean = String(value || "").trim();
  if (!clean) return "";
  if (clean.length <= 6) return "••••••";
  return `${clean.slice(0, 2)}••••${clean.slice(-4)}`;
}

/**
 * Redact any known secret values or sensitive JSON fields from error messages / log payloads.
 */
function redactText(text, knownSecrets = []) {
  let out = String(text ?? "");
  for (const secret of knownSecrets) {
    const clean = String(secret || "").trim();
    if (clean.length >= 4) {
      out = out.split(clean).join("[REDACTED]");
    }
  }
  // Also scrub Bearer tokens, Basic auth headers, and PEM private key blocks.
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]");
  out = out.replace(/Basic\s+[A-Za-z0-9+/=]{8,}/gi, "Basic [REDACTED]");
  out = out.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]");
  out = out.replace(/"(client_secret|clientSecret|usbPin|privateKey|secret|complianceSecret|productionSecret|binarySecurityToken|access_token|password|pin)"\s*:\s*"[^"]*"/gi, '"$1":"[REDACTED]"');
  return out;
}

function createSecretVault({ storeSecret, readSecret, deleteSecret }) {
  if (typeof storeSecret !== "function" || typeof readSecret !== "function") {
    throw new Error("invalid_secret_vault_backend");
  }
  return {
    set(scope, name, value) {
      const key = secretKey(scope.branchId, scope.platform, scope.environment, name);
      const clean = String(value || "").trim();
      if (!clean) {
        if (typeof deleteSecret === "function") deleteSecret(key);
        return false;
      }
      return Boolean(storeSecret(key, clean));
    },
    get(scope, name) {
      const key = secretKey(scope.branchId, scope.platform, scope.environment, name);
      return String(readSecret(key) || "");
    },
    has(scope, name) {
      return Boolean(this.get(scope, name));
    },
    remove(scope, name) {
      const key = secretKey(scope.branchId, scope.platform, scope.environment, name);
      if (typeof deleteSecret === "function") deleteSecret(key);
    },
    statusForRenderer(scope, names = SECRET_NAMES) {
      const result = {};
      for (const name of names) {
        if (!SECRET_NAME_SET.has(name)) continue;
        const val = this.get(scope, name);
        result[name] = {
          isConfigured: Boolean(val),
          masked: name === "privateKey" || name.endsWith("Token") ? (val ? "••••••" : "") : maskSecret(val),
        };
      }
      return result;
    },
    collectKnownSecrets(scope) {
      const values = [];
      for (const name of SECRET_NAMES) {
        const val = this.get(scope, name);
        if (val) values.push(val);
      }
      return values;
    },
  };
}

module.exports = {
  SECRET_PREFIX,
  SECRET_NAMES,
  secretKey,
  maskSecret,
  redactText,
  createSecretVault,
};
