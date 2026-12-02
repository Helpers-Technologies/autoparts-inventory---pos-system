"use strict";

// Flexible EtaSigner Bridge for Egypt ETA e-Invoicing.
// Supports:
// 1. `mock` (sandbox-unsigned / mock signature for testing & preprod v0.9)
// 2. `local-signer-service` (HTTP bridge strictly restricted to loopback 127.0.0.1 / localhost
//    for an external signed PKCS#11 USB Token signer — keeps Electron ASAR & fuses 100% intact).

const crypto = require("node:crypto");
const { serializeEtaInvoiceForSigning } = require("./eta-serializer.cjs");
const { createHttpClient } = require("../http-client.cjs");

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function assertLoopbackUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || "").trim());
  } catch {
    throw new Error("eta_invalid_signer_url");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("eta_signer_url_invalid_protocol");
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error("eta_signer_must_be_loopback");
  }
  return parsed.toString();
}

function createEtaSigner({ fetchImpl } = {}) {
  const http = createHttpClient({ fetchImpl, timeoutMs: 20_000 });

  async function sign({ document, config, scope, vault }) {
    const mode = config?.signerMode || "mock";
    const canonical = serializeEtaInvoiceForSigning(document);

    if (mode === "mock") {
      if (scope?.environment === "production" && config?.documentVersion !== "0.9") {
        throw new Error("eta_mock_signer_forbidden_in_production");
      }
      const digestBase64 = crypto
        .createHash("sha256")
        .update(Buffer.from(canonical, "utf8"))
        .digest("base64");
      return {
        mode: "mock",
        canonical,
        signatures: config?.documentVersion === "0.9"
          ? []
          : [{ signatureType: "I", value: `MOCK_CADES_${digestBase64}` }],
      };
    }

    if (mode === "local-signer-service") {
      const url = assertLoopbackUrl(config?.signerUrl);
      const usbPin = vault?.get(scope, "usbPin") || "";
      const sharedSecret = vault?.get(scope, "signerSharedSecret") || "";
      const headers = {
        "Content-Type": "application/json",
        Accept: "application/json",
      };
      if (sharedSecret) {
        headers["X-Signer-Secret"] = sharedSecret;
      }
      const res = await http.requestJson(url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          document,
          canonical,
          tokenPin: usbPin || undefined,
          tokenLabel: config?.signerTokenPinLabel || undefined,
        }),
        knownSecrets: [usbPin, sharedSecret].filter(Boolean),
      });
      if (!res.ok) {
        throw new Error(`eta_local_signer_failed:${res.error}`);
      }
      const sigValue = res.data?.value || res.data?.signature || res.data?.cadesSignature;
      if (!sigValue || typeof sigValue !== "string") {
        throw new Error("eta_local_signer_missing_signature");
      }
      return {
        mode: "local-signer-service",
        canonical,
        signatures: [{ signatureType: "I", value: sigValue }],
      };
    }

    throw new Error(`eta_unsupported_signer_mode:${mode}`);
  }

  return { sign, assertLoopbackUrl };
}

module.exports = {
  LOOPBACK_HOSTS,
  assertLoopbackUrl,
  createEtaSigner,
};
