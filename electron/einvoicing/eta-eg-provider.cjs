"use strict";

// Egypt — Egyptian Tax Authority (ETA) Provider.
// Supports:
// - OAuth2 client_credentials authentication with in-memory token cache & auto-refresh
// - e-Invoicing JSON v1.0 (Invoice "I", Credit Note "C" for salesReturns)
// - e-Receipt v1.2 (Sale Receipt "S", Return Receipt "R") for POS / B2C
// - GS1 & EGS item codes, taxType/subType, taxpayerActivityCode
// - Flexible EtaSigner bridge (mock / local-signer-service on loopback)
// - Single & batch submission, status polling, cancellation within deadline

const crypto = require("node:crypto");
const { defineProvider } = require("./provider-interface.cjs");
const { etaConfigSchema } = require("./schemas.cjs");
const { calculateInvoiceTaxBreakdown, toFixedMoney } = require("./tax-math.cjs");
const { createHttpClient } = require("./http-client.cjs");
const { createEtaSigner } = require("./eta/eta-signer.cjs");
const { computeEtaReceiptUuid } = require("./eta/eta-serializer.cjs");

const ETA_ENDPOINTS = {
  sandbox: {
    identity: "https://id.preprod.eta.gov.eg/connect/token",
    api: "https://api.preprod.invoicing.eta.gov.eg/api/v1",
    portal: "https://preprod.invoicing.eta.gov.eg",
  },
  simulation: {
    identity: "https://id.preprod.eta.gov.eg/connect/token",
    api: "https://api.preprod.invoicing.eta.gov.eg/api/v1",
    portal: "https://preprod.invoicing.eta.gov.eg",
  },
  production: {
    identity: "https://id.eta.gov.eg/connect/token",
    api: "https://api.invoicing.eta.gov.eg/api/v1",
    portal: "https://invoicing.eta.gov.eg",
  },
};

const ETA_PAYMENT_METHOD = {
  cash: "C",
  card: "V",
  bank: "B",
  instapay: "B",
  vodafone: "O",
  account: "O",
};

function getEtaEndpoints(environment) {
  const ep = ETA_ENDPOINTS[environment];
  if (!ep) throw new Error(`eta_invalid_environment:${environment}`);
  return ep;
}

function formatEtaIsoUtc(source) {
  const raw = source?.createdAt || (source?.date ? `${source.date}T12:00:00Z` : new Date().toISOString());
  const d = new Date(raw);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return safe.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function resolveItemCoding(line, product, config) {
  const itemType = product?.einvoicingItemType || config.defaultItemType || "EGS";
  const explicitCode = String(product?.einvoicingItemCode || "").trim();
  if (explicitCode) {
    return { itemType, itemCode: explicitCode };
  }
  const suffix = String(product?.barcode || product?.code || line.productId || "ITEM")
    .replace(/[^A-Za-z0-9-]/g, "")
    .slice(0, 40) || "ITEM";
  if (itemType === "GS1") {
    return { itemType: "GS1", itemCode: suffix };
  }
  const prefix = config.defaultItemCodePrefix || `EG-${config.taxRegistrationNumber || "000000000"}`;
  return { itemType: "EGS", itemCode: `${prefix}-${suffix}` };
}

function createEtaProvider({ fetchImpl } = {}) {
  const http = createHttpClient({ fetchImpl });
  const signer = createEtaSigner({ fetchImpl });
  // In-memory OAuth token cache keyed by `${branchId}::${environment}::${scope}`
  const tokenCache = new Map();

  function validateConfig(rawConfig, scope, vault) {
    const parsed = etaConfigSchema.safeParse(rawConfig || {});
    if (!parsed.success) {
      return {
        valid: false,
        errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      };
    }
    const cfg = parsed.data;
    const errors = [];
    if (!cfg.issuerName.trim()) errors.push("issuerName_required");
    if (!/^\d{9}$/.test(cfg.taxRegistrationNumber.trim())) {
      errors.push("taxRegistrationNumber_must_be_9_digits");
    }
    if (!cfg.taxpayerActivityCode.trim()) errors.push("taxpayerActivityCode_required");
    if (!cfg.clientId.trim()) errors.push("clientId_required");
    if (vault && cfg.enabled && !vault.has(scope, "clientSecret")) {
      errors.push("clientSecret_missing");
    }
    if (scope?.environment === "production" && cfg.signerMode === "mock" && cfg.documentVersion === "1.0") {
      errors.push("production_v1_requires_local_signer_service");
    }
    if (cfg.signerMode === "local-signer-service") {
      try { signer.assertLoopbackUrl(cfg.signerUrl); } catch (e) { errors.push(e.message); }
    }
    return { valid: errors.length === 0, errors, config: cfg };
  }

  async function getAccessToken({ scope, config, vault, oauthScope = "InvoicingAPI", forceRefresh = false }) {
    const cacheKey = `${scope.branchId}::${scope.environment}::${oauthScope}`;
    const cached = tokenCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAtMs > Date.now() + 60_000) {
      return { ok: true, accessToken: cached.accessToken };
    }

    const clientId = String(config?.clientId || "").trim();
    const clientSecret = vault.get(scope, "clientSecret");
    if (!clientId || !clientSecret) {
      return { ok: false, kind: "auth", error: "eta_oauth_credentials_missing" };
    }

    const endpoints = getEtaEndpoints(scope.environment);
    const form = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      scope: oauthScope,
    });

    const headers = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
    if (oauthScope === "InvoicingAPI" && config.enableEReceipt && config.posSerial) {
      headers.posserial = config.posSerial;
      headers.pososversion = config.posOsVersion || "Windows";
    }

    const res = await http.requestJson(endpoints.identity, {
      method: "POST",
      headers,
      body: form.toString(),
      knownSecrets: [clientSecret, ...vault.collectKnownSecrets(scope)],
    });

    if (!res.ok || !res.data?.access_token) {
      return { ok: false, kind: res.kind || "auth", error: res.error || "eta_oauth_failed", status: res.status };
    }

    const expiresInSec = Number(res.data.expires_in) || 3600;
    tokenCache.set(cacheKey, {
      accessToken: res.data.access_token,
      expiresAtMs: Date.now() + expiresInSec * 1000,
    });
    return { ok: true, accessToken: res.data.access_token };
  }

  async function testConnection({ scope, config, vault }) {
    const check = validateConfig(config, scope, vault);
    if (!check.valid) return { ok: false, error: check.errors.join(", ") };
    const auth = await getAccessToken({ scope, config: check.config, vault, forceRefresh: true });
    if (!auth.ok) return { ok: false, error: auth.error };
    return { ok: true, message: "ETA OAuth2 authenticated successfully" };
  }

  function buildEInvoiceJson({ source, customer = {}, productsById = {}, config, docType = "invoice", originalUuid }) {
    const cfg = etaConfigSchema.parse(config || {});
    const tax = calculateInvoiceTaxBreakdown(source, {
      vatRate: cfg.vatRate,
      taxInclusive: cfg.taxInclusive,
      decimals: 2,
      unitDecimals: 5,
    });
    const dateTimeIssued = formatEtaIsoUtc(source);
    const currency = (cfg.currency || "EGP").toUpperCase();
    const internalId = String(source.invoiceNumber || source.returnNumber || source.id);

    const hasReceiverTaxId = Boolean(customer?.taxId && String(customer.taxId).trim());
    const receiverAddr = customer?.taxAddress || customer?.addresses?.[0] || {};
    const receiver = {
      type: hasReceiverTaxId ? "B" : "P",
      id: hasReceiverTaxId ? String(customer.taxId).trim() : "",
      name: String(customer?.name || "Cash Customer"),
      address: {
        country: (receiverAddr.country || "EG").toUpperCase().slice(0, 2),
        governate: receiverAddr.governorate || "Cairo",
        regionCity: receiverAddr.city || "Cairo",
        street: receiverAddr.street || receiverAddr.addressLine || "N/A",
        buildingNumber: receiverAddr.buildingNumber || "0",
        postalCode: receiverAddr.postalCode || "",
        floor: receiverAddr.floor || "",
        room: receiverAddr.room || "",
        landmark: receiverAddr.landmark || "",
      },
    };

    const invoiceLines = tax.lines.map((line) => {
      const product = productsById[line.productId] || {};
      const { itemType, itemCode } = resolveItemCoding(line, product, cfg);
      return {
        description: line.productName,
        itemType,
        itemCode,
        unitType: "EA",
        quantity: Number(toFixedMoney(line.quantity, 4)),
        internalCode: String(product.code || line.productId),
        salesTotal: line.netBeforeDiscount,
        total: line.lineTotalWithTax,
        valueDifference: 0,
        totalTaxableFees: 0,
        netTotal: line.taxableAmount,
        itemsDiscount: 0,
        unitValue: {
          currencySold: currency,
          amountEGP: line.netUnitPrice,
        },
        discount: {
          rate: 0,
          amount: line.discountNet,
        },
        taxableItems: [
          {
            taxType: cfg.taxType || "T1",
            amount: line.taxAmount,
            subType: cfg.taxSubType || "V009",
            rate: line.vatRate,
          },
        ],
      };
    });

    if (tax.shippingGross > 0) {
      invoiceLines.push({
        description: "Shipping Fee",
        itemType: cfg.defaultItemType || "EGS",
        itemCode: `${cfg.defaultItemCodePrefix || `EG-${cfg.taxRegistrationNumber}`}-SHIPPING`,
        unitType: "EA",
        quantity: 1,
        internalCode: "SHIPPING",
        salesTotal: tax.shippingNet,
        total: tax.shippingGross,
        valueDifference: 0,
        totalTaxableFees: 0,
        netTotal: tax.shippingNet,
        itemsDiscount: 0,
        unitValue: { currencySold: currency, amountEGP: tax.shippingNet },
        discount: { rate: 0, amount: 0 },
        taxableItems: [
          {
            taxType: cfg.taxType || "T1",
            amount: tax.shippingTax,
            subType: cfg.taxSubType || "V009",
            rate: tax.vatRate,
          },
        ],
      });
    }

    const etaDocType = docType === "credit_note" ? "C" : docType === "debit_note" ? "D" : "I";
    const document = {
      issuer: {
        type: cfg.issuerType || "B",
        id: cfg.taxRegistrationNumber,
        name: cfg.issuerName,
        address: {
          branchID: cfg.branchCode || "0",
          country: (cfg.address?.country || "EG").toUpperCase().slice(0, 2),
          governate: cfg.address?.governorate || "Cairo",
          regionCity: cfg.address?.city || "Cairo",
          street: cfg.address?.street || "Main Street",
          buildingNumber: cfg.address?.buildingNumber || "1",
          postalCode: cfg.address?.postalCode || "",
          floor: cfg.address?.floor || "",
          room: cfg.address?.room || "",
          landmark: cfg.address?.landmark || "",
        },
      },
      receiver,
      documentType: etaDocType,
      documentTypeVersion: cfg.documentVersion || "1.0",
      dateTimeIssued,
      taxpayerActivityCode: cfg.taxpayerActivityCode,
      internalID: internalId,
      invoiceLines,
      totalDiscountAmount: tax.totalDiscountNet,
      totalSalesAmount: Number(toFixedMoney(tax.sumNetBeforeDiscount + tax.shippingNet, 2)),
      netAmount: tax.taxExclusiveAmount,
      taxTotals: [
        {
          taxType: cfg.taxType || "T1",
          amount: tax.taxAmount,
        },
      ],
      totalAmount: tax.payableAmount,
      extraDiscountAmount: 0,
      totalItemsDiscountAmount: 0,
    };

    if ((etaDocType === "C" || etaDocType === "D") && originalUuid) {
      document.references = [String(originalUuid)];
    }

    return { document, tax, dateTimeIssued, internalId };
  }

  function buildEReceiptJson({ source, customer = {}, productsById = {}, config, docType = "invoice", pih = "", originalUuid }) {
    const cfg = etaConfigSchema.parse(config || {});
    const tax = calculateInvoiceTaxBreakdown(source, {
      vatRate: cfg.vatRate,
      taxInclusive: cfg.taxInclusive,
      decimals: 2,
      unitDecimals: 5,
    });
    const dateTimeIssued = formatEtaIsoUtc(source);
    const receiptNumber = String(source.invoiceNumber || source.returnNumber || source.id);
    const isReturn = docType === "credit_note";

    const itemData = tax.lines.map((line) => {
      const product = productsById[line.productId] || {};
      const { itemType, itemCode } = resolveItemCoding(line, product, cfg);
      return {
        internalCode: String(product.code || line.productId),
        description: line.productName,
        itemType,
        itemCode,
        unitType: "EA",
        quantity: Number(toFixedMoney(line.quantity, 4)),
        unitPrice: line.netUnitPrice,
        netSale: line.taxableAmount,
        totalSale: line.netBeforeDiscount,
        total: line.lineTotalWithTax,
        commercialDiscountData: line.discountNet > 0 ? [{ amount: line.discountNet, description: "Discount" }] : [],
        taxableItems: [
          {
            taxType: cfg.taxType || "T1",
            amount: line.taxAmount,
            subType: cfg.taxSubType || "V009",
            rate: line.vatRate,
          },
        ],
      };
    });

    const receipt = {
      header: {
        dateTimeIssued,
        receiptNumber,
        uuid: "",
        previousUUID: pih || "",
        referenceOldUUID: isReturn ? (originalUuid || "") : "",
        currency: (cfg.currency || "EGP").toUpperCase(),
        exchangeRate: 0,
      },
      documentType: {
        receiptType: isReturn ? "R" : "S",
        typeVersion: "1.2",
      },
      seller: {
        rin: cfg.taxRegistrationNumber,
        companyTradeName: cfg.issuerName,
        branchCode: cfg.branchCode || "0",
        branchAddress: {
          country: (cfg.address?.country || "EG").toUpperCase().slice(0, 2),
          governate: cfg.address?.governorate || "Cairo",
          regionCity: cfg.address?.city || "Cairo",
          street: cfg.address?.street || "Main Street",
          buildingNumber: cfg.address?.buildingNumber || "1",
        },
        deviceSerialNumber: cfg.posSerial || "PARTFLOW-POS-1",
        activityCode: cfg.taxpayerActivityCode,
      },
      buyer: {
        type: customer?.taxId ? "B" : "P",
        id: customer?.taxId ? String(customer.taxId).trim() : "",
        name: String(customer?.name || "Walk-in Customer"),
      },
      itemData,
      totalSales: tax.sumNetBeforeDiscount,
      totalCommercialDiscount: tax.totalDiscountNet,
      netAmount: tax.taxExclusiveAmount,
      totalAmount: tax.payableAmount,
      taxTotals: [{ taxType: cfg.taxType || "T1", amount: tax.taxAmount }],
      paymentMethod: ETA_PAYMENT_METHOD[source.paymentMethod || "cash"] || "C",
    };

    receipt.header.uuid = computeEtaReceiptUuid(receipt);
    return { receipt, uuid: receipt.header.uuid, tax, dateTimeIssued };
  }

  function buildDocument({ source, customer, productsById, config, docType = "invoice", docSubtype = "invoice", pih = "", originalUuid, scope }) {
    const cfg = etaConfigSchema.parse(config || {});
    const isReceipt = docSubtype === "receipt" || (docSubtype === "auto" && cfg.enableEReceipt && !customer?.taxId);

    if (isReceipt) {
      const built = buildEReceiptJson({ source, customer, productsById, config: cfg, docType, pih, originalUuid });
      const portal = getEtaEndpoints(scope?.environment || "sandbox").portal;
      const qrUrl = `${portal}/receipts/search/${built.uuid}/share/${built.dateTimeIssued}`;
      return {
        kind: "ereceipt",
        docType,
        docSubtype: "receipt",
        uuid: built.uuid,
        invoiceHash: built.uuid,
        payload: built.receipt,
        qr: qrUrl,
        verificationUrl: qrUrl,
        tax: built.tax,
      };
    }

    const built = buildEInvoiceJson({ source, customer, productsById, config: cfg, docType, originalUuid });
    const hash = crypto.createHash("sha256").update(JSON.stringify(built.document)).digest("hex");
    return {
      kind: "einvoice",
      docType,
      docSubtype: customer?.taxId ? "standard" : "simplified",
      uuid: null,
      invoiceHash: hash,
      payload: built.document,
      qr: null,
      verificationUrl: null,
      tax: built.tax,
    };
  }

  async function signDocument({ builtDocument, scope, config, vault }) {
    if (builtDocument.kind === "ereceipt") {
      return {
        signedPayload: JSON.stringify(builtDocument.payload),
        invoiceHash: builtDocument.uuid,
        uuid: builtDocument.uuid,
        qr: builtDocument.qr,
        verificationUrl: builtDocument.verificationUrl,
      };
    }

    const signed = await signer.sign({
      document: builtDocument.payload,
      config,
      scope,
      vault,
    });

    const finalDoc = {
      ...builtDocument.payload,
      ...(signed.signatures.length ? { signatures: signed.signatures } : {}),
    };
    return {
      signedPayload: JSON.stringify(finalDoc),
      invoiceHash: builtDocument.invoiceHash,
      uuid: null,
      qr: null,
      verificationUrl: null,
    };
  }

  async function submitBatch({ documents, scope, config, vault }) {
    const cfg = etaConfigSchema.parse(config || {});
    if (!Array.isArray(documents) || !documents.length) {
      return { ok: false, error: "empty_batch", results: [] };
    }
    if (documents.length > 500) {
      return { ok: false, error: "eta_batch_max_500_exceeded", results: [] };
    }

    const isReceiptBatch = documents[0].docSubtype === "receipt";
    const auth = await getAccessToken({ scope, config: cfg, vault });
    if (!auth.ok) {
      const retryable = auth.kind === "network" || auth.kind === "server";
      return {
        ok: false,
        retryable,
        error: auth.error,
        results: documents.map((d) => ({ documentId: d.id, ok: false, retryable, error: auth.error })),
      };
    }

    const endpoints = getEtaEndpoints(scope.environment);
    const url = isReceiptBatch
      ? `${endpoints.api}/receiptsubmissions`
      : `${endpoints.api}/documentsubmissions`;
    const bodyObj = isReceiptBatch
      ? { receipts: documents.map((d) => JSON.parse(d.signedPayload)) }
      : { documents: documents.map((d) => JSON.parse(d.signedPayload)) };

    const res = await http.requestJson(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${auth.accessToken}`,
      },
      body: JSON.stringify(bodyObj),
      knownSecrets: [auth.accessToken, ...vault.collectKnownSecrets(scope)],
    });

    if (res.kind === "network" || res.kind === "server") {
      return {
        ok: false,
        retryable: true,
        error: res.error,
        results: documents.map((d) => ({ documentId: d.id, ok: false, retryable: true, error: res.error })),
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        retryable: false,
        error: res.error,
        results: documents.map((d) => ({
          documentId: d.id,
          ok: false,
          retryable: false,
          status: "rejected",
          error: res.error,
        })),
      };
    }

    const submissionId = String(res.data?.submissionId || res.data?.submissionUuid || "");
    const accepted = Array.isArray(res.data?.acceptedDocuments) ? res.data.acceptedDocuments : [];
    const rejected = Array.isArray(res.data?.rejectedDocuments) ? res.data.rejectedDocuments : [];

    const acceptedByInternal = new Map(accepted.map((a) => [String(a.internalId || a.receiptNumber || a.uuid), a]));
    const rejectedByInternal = new Map(rejected.map((r) => [String(r.internalId || r.receiptNumber || r.uuid), r]));

    const results = documents.map((doc) => {
      const lookupKey = String(doc.sourceNumber || doc.uuid || doc.sourceId);
      const acc = acceptedByInternal.get(lookupKey) || acceptedByInternal.get(String(doc.uuid || ""));
      if (acc) {
        const uuid = String(acc.uuid || doc.uuid || "");
        const longId = String(acc.longId || "");
        const verificationUrl = isReceiptBatch
          ? (doc.verificationUrl || `${endpoints.portal}/receipts/search/${uuid}/share/${new Date().toISOString()}`)
          : (uuid && longId ? `${endpoints.portal}/documents/${uuid}/share/${longId}` : `${endpoints.portal}/documents/${uuid}`);
        return {
          documentId: doc.id,
          ok: true,
          status: "valid",
          patch: {
            uuid,
            longId,
            submissionId,
            qr: verificationUrl,
            verificationUrl,
          },
        };
      }
      const rej = rejectedByInternal.get(lookupKey);
      const details = Array.isArray(rej?.error?.details)
        ? rej.error.details.map((e) => ({ code: e.code || "ETA_ERR", target: e.target, message: e.message || String(e) }))
        : [{ code: rej?.error?.code || "ETA_REJECTED", message: rej?.error?.message || "Document rejected by ETA" }];
      return {
        documentId: doc.id,
        ok: false,
        retryable: false,
        status: "rejected",
        error: details[0]?.message || "eta_rejected",
        errors: details,
        patch: { submissionId },
      };
    });

    return { ok: true, submissionId, results };
  }

  async function submitDocument({ document, scope, config, vault }) {
    const batch = await submitBatch({ documents: [document], scope, config, vault });
    const first = batch.results?.[0];
    if (!first) {
      return { ok: false, retryable: Boolean(batch.retryable), error: batch.error || "eta_submission_failed" };
    }
    return {
      ok: first.ok,
      retryable: Boolean(first.retryable),
      status: first.status,
      error: first.error,
      errors: first.errors,
      patch: first.patch || {},
      knownSecrets: vault.collectKnownSecrets(scope),
    };
  }

  async function checkStatus({ document, scope, config, vault }) {
    if (!document?.uuid) return { ok: false, error: "eta_document_uuid_missing" };
    const cfg = etaConfigSchema.parse(config || {});
    const auth = await getAccessToken({ scope, config: cfg, vault });
    if (!auth.ok) return { ok: false, error: auth.error };

    const endpoints = getEtaEndpoints(scope.environment);
    const url = `${endpoints.api}/documents/${encodeURIComponent(document.uuid)}/details`;
    const res = await http.requestJson(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${auth.accessToken}`,
      },
      knownSecrets: [auth.accessToken, ...vault.collectKnownSecrets(scope)],
    });

    if (!res.ok) return { ok: false, kind: res.kind, error: res.error };

    const rawStatus = String(res.data?.status || "").toLowerCase();
    const statusMap = {
      valid: "valid",
      invalid: "invalid",
      rejected: "rejected",
      cancelled: "cancelled",
      submitted: "submitting",
    };
    const mappedStatus = statusMap[rawStatus] || document.status;
    const validationSteps = Array.isArray(res.data?.validationResults?.validationSteps)
      ? res.data.validationResults.validationSteps
      : [];
    const errors = validationSteps
      .filter((s) => String(s.status || "").toLowerCase() === "invalid")
      .map((s) => ({ code: s.name || "ETA_VALIDATION", message: s.error?.message || s.error?.error || "Invalid step" }));

    const longId = String(res.data?.longId || document.longId || "");
    const verificationUrl = longId
      ? `${endpoints.portal}/documents/${document.uuid}/share/${longId}`
      : document.verificationUrl;

    return {
      ok: true,
      status: mappedStatus,
      patch: {
        longId: longId || document.longId,
        verificationUrl,
        qr: verificationUrl || document.qr,
      },
      errors,
    };
  }

  async function cancelOrCreditNote({ document, reason, scope, config, vault }) {
    if (!document?.uuid) return { ok: false, error: "eta_document_uuid_missing" };
    const cfg = etaConfigSchema.parse(config || {});
    const auth = await getAccessToken({ scope, config: cfg, vault });
    if (!auth.ok) return { ok: false, error: auth.error };

    const endpoints = getEtaEndpoints(scope.environment);
    const url = `${endpoints.api}/documents/state/${encodeURIComponent(document.uuid)}/state`;
    const res = await http.requestJson(url, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${auth.accessToken}`,
      },
      body: JSON.stringify({
        status: "cancelled",
        reason: String(reason || "Cancelled by seller").slice(0, 500),
      }),
      knownSecrets: [auth.accessToken, ...vault.collectKnownSecrets(scope)],
    });

    if (!res.ok) {
      return { ok: false, kind: res.kind, error: res.error };
    }
    return {
      ok: true,
      status: "cancelled",
      cancelledAt: new Date().toISOString(),
    };
  }

  return defineProvider("eta", {
    validateConfig,
    testConnection,
    buildDocument,
    signDocument,
    submitDocument,
    submitBatch,
    checkStatus,
    cancelOrCreditNote,
    getAccessToken,
    getEtaEndpoints,
  });
}

module.exports = {
  ETA_ENDPOINTS,
  getEtaEndpoints,
  createEtaProvider,
};
