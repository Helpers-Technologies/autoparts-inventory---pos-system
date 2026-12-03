"use strict";

// Saudi Arabia — ZATCA (Fatoora) Phase 1 & Phase 2 E-Invoicing Provider.
// Supports:
// - Phase 1 offline TLV QR generation (5 tags)
// - Phase 2 Onboarding: ECDSA secp256k1 CSR -> Compliance CSID (OTP) -> Compliance Checks -> Production CSID
// - UBL 2.1 XML Standard (B2B Clearance) & Simplified (B2C Reporting) + Credit/Debit Notes (381/383)
// - Atomic ICV / PIH chaining and strict sandbox / simulation / production isolation

const crypto = require("node:crypto");
const { defineProvider } = require("./provider-interface.cjs");
const { zatcaConfigSchema } = require("./schemas.cjs");
const { calculateInvoiceTaxBreakdown } = require("./tax-math.cjs");
const { encodeZatcaTlvBase64 } = require("./zatca/tlv.cjs");
const { generateZatcaCsr } = require("./zatca/csr.cjs");
const { buildZatcaUblXml } = require("./zatca/ubl-builder.cjs");
const { signZatcaUblXml } = require("./zatca/xmldsig.cjs");
const { createSelfSignedCertificate, decodePrivateKeyPem, generateKeyPair } = require("./crypto/secp256k1.cjs");
const { createHttpClient } = require("./http-client.cjs");

const ZATCA_BASE_URLS = {
  sandbox: "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal",
  simulation: "https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation",
  production: "https://gw-fatoora.zatca.gov.sa/e-invoicing/core",
};

function getZatcaBaseUrl(environment) {
  const base = ZATCA_BASE_URLS[environment];
  if (!base) throw new Error(`zatca_invalid_environment:${environment}`);
  return base;
}

function basicAuthHeader(binarySecurityToken, secret) {
  return `Basic ${Buffer.from(`${binarySecurityToken}:${secret}`, "utf8").toString("base64")}`;
}

function parseZatcaValidationMessages(data) {
  const vr = data?.validationResults || {};
  const errors = Array.isArray(vr.errorMessages)
    ? vr.errorMessages.map((m) => ({ code: m.code || "ZATCA_ERR", category: m.category, message: m.message || String(m) }))
    : [];
  const warnings = Array.isArray(vr.warningMessages)
    ? vr.warningMessages.map((m) => ({ code: m.code || "ZATCA_WARN", category: m.category, message: m.message || String(m) }))
    : [];
  return { errors, warnings };
}

function createZatcaProvider({ fetchImpl } = {}) {
  const http = createHttpClient({ fetchImpl });

  function getActiveCredentials(scope, vault, preferCompliance = false) {
    if (!preferCompliance) {
      const prodToken = vault.get(scope, "productionBinarySecurityToken");
      const prodSecret = vault.get(scope, "productionSecret");
      if (prodToken && prodSecret) {
        return { mode: "production", token: prodToken, secret: prodSecret };
      }
    }
    const compToken = vault.get(scope, "complianceBinarySecurityToken");
    const compSecret = vault.get(scope, "complianceSecret");
    if (compToken && compSecret) {
      return { mode: "compliance", token: compToken, secret: compSecret };
    }
    return null;
  }

  function validateConfig(rawConfig, scope, vault) {
    const parsed = zatcaConfigSchema.safeParse(rawConfig || {});
    if (!parsed.success) {
      return {
        valid: false,
        errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      };
    }
    const cfg = parsed.data;
    const errors = [];
    if (!cfg.sellerName.trim()) errors.push("sellerName_required");
    if (!/^3\d{13}3$/.test(cfg.vatNumber.trim())) errors.push("vatNumber_must_be_15_digits_starting_ending_3");
    if (cfg.phase === "phase2" && scope?.environment === "production") {
      if (!cfg.crNumber.trim()) errors.push("crNumber_required_for_phase2");
      if (!cfg.address?.street || !cfg.address?.city || !cfg.address?.buildingNumber) {
        errors.push("seller_address_incomplete");
      }
      if (vault && cfg.enabled && !vault.has(scope, "productionBinarySecurityToken")) {
        errors.push("production_csid_not_onboarded");
      }
    }
    return { valid: errors.length === 0, errors, config: cfg };
  }

  async function generateCsrForScope({ scope, config, vault }) {
    const parsed = zatcaConfigSchema.parse(config || {});
    const egsSerialNumber = parsed.egsSerialNumber || `1-PartFlow|2-${scope.branchId}|3-${crypto.randomUUID()}`;
    const commonName = parsed.commonName || `PartFlow-${scope.branchId}-${scope.environment}`;
    const result = generateZatcaCsr({
      environment: scope.environment,
      commonName,
      organizationName: parsed.sellerName,
      organizationUnitName: parsed.organizationUnitName || scope.branchId,
      country: parsed.address?.country || "SA",
      egsSerialNumber,
      vatNumber: parsed.vatNumber,
      invoiceType: parsed.invoiceType || "1100",
      registeredAddress: parsed.address?.city || parsed.address?.street || "Riyadh",
      businessCategory: parsed.businessCategory || "Auto Parts",
    });

    // Store private key and CSR PEM securely in safeStorage vault (never returned to renderer)
    vault.set(scope, "privateKey", result.privateKeyPem);
    vault.set(scope, "csrPem", result.csrPem);

    return {
      ok: true,
      egsSerialNumber,
      commonName,
      templateName: result.templateName,
      csrGeneratedAt: new Date().toISOString(),
    };
  }

  async function onboardCompliance({ scope, otp, vault }) {
    const csrPem = vault.get(scope, "csrPem");
    if (!csrPem) return { ok: false, error: "csr_not_generated" };
    const cleanOtp = String(otp || "").trim();
    if (!/^\d{6}$/.test(cleanOtp)) return { ok: false, error: "invalid_otp_6_digits" };

    const csrBase64 = Buffer.from(csrPem, "utf8").toString("base64");
    const url = `${getZatcaBaseUrl(scope.environment)}/compliance`;
    const res = await http.requestJson(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        OTP: cleanOtp,
        "Accept-Version": "V2",
      },
      body: JSON.stringify({ csr: csrBase64 }),
      knownSecrets: [cleanOtp, ...vault.collectKnownSecrets(scope)],
    });

    if (!res.ok) {
      return { ok: false, kind: res.kind, error: res.error, status: res.status };
    }
    const { binarySecurityToken, secret, requestID } = res.data || {};
    if (!binarySecurityToken || !secret) {
      return { ok: false, error: "zatca_incomplete_csid_response" };
    }

    vault.set(scope, "complianceBinarySecurityToken", binarySecurityToken);
    vault.set(scope, "complianceSecret", secret);

    return {
      ok: true,
      requestId: String(requestID || ""),
      onboardedAt: new Date().toISOString(),
    };
  }

  async function runComplianceChecks({ scope, config, vault }) {
    const creds = getActiveCredentials(scope, vault, true);
    if (!creds) return { ok: false, error: "compliance_csid_missing" };
    const privateKeyPem = vault.get(scope, "privateKey");
    if (!privateKeyPem) return { ok: false, error: "private_key_missing" };

    const baseUrl = getZatcaBaseUrl(scope.environment);
    const genesisPih = Buffer.from(crypto.createHash("sha256").update("0").digest("hex"), "utf8").toString("base64");

    // Sample Simplified B2C + Standard B2B compliance check invoices
    const sampleInvoice = {
      id: "compliance_sample_1",
      invoiceNumber: "COMP-0001",
      date: new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString(),
      paymentMethod: "cash",
      paymentType: "cash",
      total: 115,
      lines: [{ id: "l1", productId: "p1", productName: "Brake Pad Set", quantity: 1, price: 115, subtotal: 115 }],
    };

    const built = buildZatcaUblXml({
      source: sampleInvoice,
      customer: { name: "Compliance Test Customer" },
      config,
      docType: "invoice",
      docSubtype: "simplified",
      icv: 1,
      pih: genesisPih,
    });
    const signed = signZatcaUblXml({
      ublXml: built.xml,
      privateKeyPem,
      certificatePemOrBase64: creds.token,
      sellerName: config.sellerName,
      vatNumber: config.vatNumber,
      qrTimestamp: built.qrTimestamp,
      invoiceTotal: built.tax.payableAmountText,
      vatTotal: built.tax.taxAmountText,
      docSubtype: "simplified",
    });

    const res = await http.requestJson(`${baseUrl}/compliance/invoices`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Accept-Language": "en",
        "Accept-Version": "V2",
        Authorization: basicAuthHeader(creds.token, creds.secret),
      },
      body: JSON.stringify({
        invoiceHash: signed.invoiceHash,
        uuid: built.uuid,
        invoice: Buffer.from(signed.signedXml, "utf8").toString("base64"),
      }),
      knownSecrets: vault.collectKnownSecrets(scope),
    });

    const { errors, warnings } = parseZatcaValidationMessages(res.data);
    if (!res.ok) {
      return { ok: false, kind: res.kind, error: res.error, errors, warnings };
    }
    return {
      ok: true,
      reportingStatus: res.data?.reportingStatus || res.data?.clearanceStatus || "PASSED",
      warnings,
      checkedAt: new Date().toISOString(),
    };
  }

  async function onboardProduction({ scope, complianceRequestId, vault }) {
    const creds = getActiveCredentials(scope, vault, true);
    if (!creds) return { ok: false, error: "compliance_csid_missing" };
    if (!complianceRequestId) return { ok: false, error: "compliance_request_id_missing" };

    const url = `${getZatcaBaseUrl(scope.environment)}/production/csids`;
    const res = await http.requestJson(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Accept-Version": "V2",
        Authorization: basicAuthHeader(creds.token, creds.secret),
      },
      body: JSON.stringify({ compliance_request_id: String(complianceRequestId) }),
      knownSecrets: vault.collectKnownSecrets(scope),
    });

    if (!res.ok) {
      return { ok: false, kind: res.kind, error: res.error, status: res.status };
    }
    const { binarySecurityToken, secret, requestID } = res.data || {};
    if (!binarySecurityToken || !secret) {
      return { ok: false, error: "zatca_incomplete_production_csid_response" };
    }

    vault.set(scope, "productionBinarySecurityToken", binarySecurityToken);
    vault.set(scope, "productionSecret", secret);

    return {
      ok: true,
      requestId: String(requestID || ""),
      onboardedAt: new Date().toISOString(),
    };
  }

  async function testConnection({ scope, config, vault }) {
    const check = validateConfig(config, scope, vault);
    if (!check.valid) return { ok: false, error: check.errors.join(", ") };
    if (check.config.phase === "phase1") {
      return { ok: true, mode: "phase1_offline_tlv", message: "ZATCA Phase 1 QR ready (offline)" };
    }
    const creds = getActiveCredentials(scope, vault, false);
    if (!creds) {
      return { ok: false, error: "csid_not_onboarded" };
    }
    return runComplianceChecks({ scope, config: check.config, vault });
  }

  function buildDocument({ source, customer, config, docType = "invoice", docSubtype = "simplified", icv, pih, uuid, originalInvoiceNumber, instructionNote }) {
    const cfg = zatcaConfigSchema.parse(config || {});
    const resolvedSubtype = docSubtype === "auto"
      ? (customer?.taxId && /^3\d{13}3$/.test(String(customer.taxId).trim()) ? "standard" : "simplified")
      : docSubtype;

    if (cfg.phase === "phase1") {
      const tax = calculateInvoiceTaxBreakdown(source, {
        vatRate: cfg.vatRate,
        taxInclusive: cfg.taxInclusive,
        decimals: 2,
      });
      const ts = source.createdAt || `${source.date || new Date().toISOString().slice(0, 10)}T12:00:00Z`;
      const qr = encodeZatcaTlvBase64({
        sellerName: cfg.sellerName,
        vatNumber: cfg.vatNumber,
        timestamp: ts,
        invoiceTotal: tax.payableAmountText,
        vatTotal: tax.taxAmountText,
      });
      const phase1Hash = crypto.createHash("sha256").update(qr).digest("base64");
      return {
        phase: "phase1",
        uuid: uuid || crypto.randomUUID(),
        docType,
        docSubtype: resolvedSubtype,
        icv,
        pih,
        qr,
        invoiceHash: phase1Hash,
        xml: null,
        tax,
      };
    }

    const built = buildZatcaUblXml({
      source,
      customer,
      config: cfg,
      docType,
      docSubtype: resolvedSubtype,
      icv,
      pih,
      uuid,
      originalInvoiceNumber,
      instructionNote,
    });
    return {
      phase: "phase2",
      ...built,
      docType,
      docSubtype: resolvedSubtype,
    };
  }

  function signDocument({ builtDocument, scope, config, vault }) {
    if (builtDocument.phase === "phase1") {
      return {
        signedPayload: builtDocument.qr,
        invoiceHash: builtDocument.invoiceHash,
        qr: builtDocument.qr,
        uuid: builtDocument.uuid,
      };
    }

    let privateKeyPem = vault.get(scope, "privateKey");
    const creds = getActiveCredentials(scope, vault, false);
    let certToken = creds?.token || "";

    // Sandbox offline self-sign fallback when CSID isn't provisioned yet (never allowed in production!)
    if (!privateKeyPem || !certToken) {
      if (scope.environment === "production") {
        throw new Error("zatca_production_credentials_missing");
      }
      if (!privateKeyPem) {
        const kp = generateKeyPair();
        privateKeyPem = kp.privateKeyPem;
        vault.set(scope, "privateKey", privateKeyPem);
      }
      if (!certToken) {
        const privBytes = decodePrivateKeyPem(privateKeyPem);
        certToken = createSelfSignedCertificate({
          privateKeyBytes: privBytes,
          commonName: config.commonName || "PartFlow-Sandbox",
          organization: config.sellerName || "PartFlow",
        }).base64;
      }
    }

    const signed = signZatcaUblXml({
      ublXml: builtDocument.xml,
      privateKeyPem,
      certificatePemOrBase64: certToken,
      sellerName: config.sellerName,
      vatNumber: config.vatNumber,
      qrTimestamp: builtDocument.qrTimestamp,
      invoiceTotal: builtDocument.tax.payableAmountText,
      vatTotal: builtDocument.tax.taxAmountText,
      docSubtype: builtDocument.docSubtype,
    });

    return {
      signedPayload: signed.signedXml,
      invoiceHash: signed.invoiceHash,
      qr: signed.qrBase64,
      uuid: builtDocument.uuid,
      signatureBase64: signed.signatureBase64,
    };
  }

  async function submitDocument({ document, scope, config, vault }) {
    const cfg = zatcaConfigSchema.parse(config || {});
    if (cfg.phase === "phase1") {
      return {
        ok: true,
        status: "reported",
        patch: { qr: document.qr, invoiceHash: document.invoiceHash },
      };
    }

    const creds = getActiveCredentials(scope, vault, false);
    if (!creds) {
      return { ok: false, retryable: false, status: "rejected", error: "zatca_csid_not_configured" };
    }

    const isStandard = document.docSubtype === "standard";
    const endpoint = isStandard ? "/invoices/clearance/single" : "/invoices/reporting/single";
    const url = `${getZatcaBaseUrl(scope.environment)}${endpoint}`;

    const res = await http.requestJson(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Accept-Language": "en",
        "Accept-Version": "V2",
        "Clearance-Status": isStandard ? "1" : "0",
        Authorization: basicAuthHeader(creds.token, creds.secret),
      },
      body: JSON.stringify({
        invoiceHash: document.invoiceHash,
        uuid: document.uuid,
        invoice: Buffer.from(String(document.signedPayload || ""), "utf8").toString("base64"),
      }),
      knownSecrets: vault.collectKnownSecrets(scope),
    });

    const { errors, warnings } = parseZatcaValidationMessages(res.data);

    if (res.kind === "network" || res.kind === "server") {
      return {
        ok: false,
        retryable: true,
        error: res.error,
        errors: errors.length ? errors : [{ code: res.kind, message: res.error }],
        knownSecrets: vault.collectKnownSecrets(scope),
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        retryable: false,
        status: "rejected",
        error: res.error,
        errors: errors.length ? errors : [{ code: `HTTP_${res.status}`, message: res.error }],
        warnings,
        knownSecrets: vault.collectKnownSecrets(scope),
      };
    }

    if (isStandard) {
      const cleared = res.data?.clearanceStatus === "CLEARED";
      let clearedXml = document.signedPayload;
      let updatedQr = document.qr;
      if (res.data?.clearedInvoice) {
        clearedXml = Buffer.from(res.data.clearedInvoice, "base64").toString("utf8");
        const qrMatch = clearedXml.match(/<cbc:ID>QR<\/cbc:ID>[\s\S]*?<cbc:EmbeddedDocumentBinaryObject[^>]*>([^<]+)<\/cbc:EmbeddedDocumentBinaryObject>/);
        if (qrMatch) updatedQr = qrMatch[1].trim();
      }
      return {
        ok: cleared,
        status: cleared ? "cleared" : "rejected",
        error: cleared ? undefined : (errors[0]?.message || "zatca_not_cleared"),
        errors,
        warnings,
        patch: {
          signedPayload: clearedXml,
          qr: updatedQr,
        },
        knownSecrets: vault.collectKnownSecrets(scope),
      };
    }

    const reported = res.data?.reportingStatus === "REPORTED";
    return {
      ok: reported,
      status: reported ? "reported" : "rejected",
      error: reported ? undefined : (errors[0]?.message || "zatca_not_reported"),
      errors,
      warnings,
      patch: {},
      knownSecrets: vault.collectKnownSecrets(scope),
    };
  }

  async function checkStatus({ document }) {
    // ZATCA Clearance/Reporting responses are synchronous; return current stored status
    return {
      ok: ["cleared", "reported"].includes(document.status),
      status: document.status,
      document,
    };
  }

  async function cancelOrCreditNote() {
    // ZATCA does not allow cancelling accepted invoices directly; a Credit Note (381) must be issued
    return {
      ok: false,
      error: "zatca_requires_credit_note_381",
      requiresCreditNote: true,
    };
  }

  return defineProvider("zatca", {
    validateConfig,
    testConnection,
    buildDocument,
    signDocument,
    submitDocument,
    checkStatus,
    cancelOrCreditNote,
    // ZATCA-specific onboarding workflow
    generateCsrForScope,
    onboardCompliance,
    runComplianceChecks,
    onboardProduction,
    getZatcaBaseUrl,
  });
}

module.exports = {
  ZATCA_BASE_URLS,
  getZatcaBaseUrl,
  createZatcaProvider,
};
