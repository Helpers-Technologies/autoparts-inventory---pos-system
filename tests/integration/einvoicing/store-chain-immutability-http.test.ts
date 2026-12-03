import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { createEInvoicingStore, ZATCA_GENESIS_PIH } = require("../../../electron/einvoicing/einvoicing-store.cjs");
const { createSecretVault, redactText, secretKey } = require("../../../electron/einvoicing/secrets.cjs");
const { createEInvoicingService } = require("../../../electron/einvoicing/service.cjs");
const secp256k1 = require("../../../electron/einvoicing/crypto/secp256k1.cjs");
const policy = require("../../../electron/storage-mutation-policy.cjs");
const storageSecurity = require("../../../electron/storage-security.cjs");

function makeVault() {
  const map = new Map<string, string>();
  const vault = createSecretVault({
    storeSecret: (key: string, val: string) => { map.set(key, `safe:${Buffer.from(val).toString("base64")}`); return true; },
    readSecret: (key: string) => {
      const raw = map.get(key);
      if (!raw) return "";
      return Buffer.from(raw.slice(5), "base64").toString("utf8");
    },
    deleteSecret: (key: string) => { map.delete(key); },
  });
  return { vault, rawMap: map };
}

function makeJsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

describe("E-Invoicing Store, ICV/PIH Chaining, Branch/Env Isolation & Fiscal Immutability", () => {
  it("maintains atomic ICV/PIH chaining with rollback safety and isolates branch & environment", () => {
    const db = new DatabaseSync(":memory:");
    const store = createEInvoicingStore(db);

    const initial = store.getChainState("branch-a", "zatca", "sandbox");
    expect(initial.icv).toBe(0);
    expect(initial.pih).toBe(ZATCA_GENESIS_PIH);

    const s1 = store.allocateChainSlotAndSeal("branch-a", "zatca", "sandbox", ({ icv, pih }: { icv: number; pih: string }) => {
      expect(icv).toBe(1);
      expect(pih).toBe(ZATCA_GENESIS_PIH);
      return { invoiceHash: "HASH_INV_1" };
    });
    expect(s1.icv).toBe(1);

    expect(() =>
      store.allocateChainSlotAndSeal("branch-a", "zatca", "sandbox", () => {
        throw new Error("sign_failed");
      }),
    ).toThrow("sign_failed");
    expect(store.getChainState("branch-a", "zatca", "sandbox").icv).toBe(1);
    expect(store.getChainState("branch-a", "zatca", "sandbox").pih).toBe("HASH_INV_1");

    const s2 = store.allocateChainSlotAndSeal("branch-a", "zatca", "sandbox", ({ icv, pih }: { icv: number; pih: string }) => {
      expect(icv).toBe(2);
      expect(pih).toBe("HASH_INV_1");
      return { invoiceHash: "HASH_INV_2" };
    });
    expect(s2.icv).toBe(2);

    expect(store.getChainState("branch-a", "zatca", "production").icv).toBe(0);
    expect(store.getChainState("branch-b", "zatca", "sandbox").icv).toBe(0);
  });

  it("blocks editing or deleting a fiscally locked invoice even for Owner, while allowing payment settlement", () => {
    const db = new DatabaseSync(":memory:");
    const store = createEInvoicingStore(db);
    store.upsertDocument({
      sourceType: "salesInvoice",
      sourceId: "inv_locked_1",
      sourceNumber: "INV-1001",
      branchId: "main",
      platform: "zatca",
      environment: "production",
      status: "cleared",
    });

    expect(store.isFiscallyLocked("inv_locked_1")).toBe(true);

    const owner = { id: "owner-1", role: "owner" };
    const inv = {
      id: "inv_locked_1",
      invoiceNumber: "INV-1001",
      customerId: "c1",
      customerName: "Customer",
      date: "2026-12-02",
      total: 115,
      amountReceived: 50,
      remaining: 65,
      status: "partial",
      lines: [{ id: "l1", productId: "p1", productName: "Filter", quantity: 1, price: 115 }],
    };
    const P = policy.PREFIX as string;
    const beforeMap = new Map([[P + "salesInvoices", JSON.stringify([inv])]]);
    const read = (k: string) => beforeMap.get(k) ?? null;

    expect(() =>
      policy.authorizeStorageBatch(
        { [P + "salesInvoices"]: JSON.stringify([{ ...inv, total: 200 }]) },
        { user: owner, read, isFiscallyLocked: (id: string) => store.isFiscallyLocked(id) },
      ),
    ).toThrow("einvoice_locked_use_credit_note");

    expect(() =>
      policy.authorizeStorageBatch(
        { [P + "salesInvoices"]: JSON.stringify([]) },
        { user: owner, read, isFiscallyLocked: (id: string) => store.isFiscallyLocked(id) },
      ),
    ).toThrow("einvoice_locked_use_credit_note");

    const allowed = policy.authorizeStorageBatch(
      {
        [P + "salesInvoices"]: JSON.stringify([
          { ...inv, amountReceived: 115, remaining: 0, status: "paid" },
        ]),
      },
      { user: owner, read, isFiscallyLocked: (id: string) => store.isFiscallyLocked(id) },
    );
    expect(allowed[P + "salesInvoices"]).toBeTruthy();
  });
});

describe("ZATCA & ETA mocked HTTP workflows, offline retry queue, and secret redaction", () => {
  it("runs ZATCA onboarding (CSR -> OTP Compliance -> Checks -> Production CSID) + Reporting + Offline retry", async () => {
    const db = new DatabaseSync(":memory:");
    const { vault } = makeVault();
    const audits: Array<{ action: string }> = [];

    const kp = secp256k1.generateKeyPair();
    const cert = secp256k1.createSelfSignedCertificate({
      privateKeyBytes: kp.privateKeyBytes,
      commonName: "ZATCA-Mock-CSID",
      organization: "PartFlow",
    });

    let reportingCalls = 0;
    const fetchImpl = async (url: string) => {
      if (url.endsWith("/compliance")) {
        return makeJsonResponse(200, {
          requestID: "req_comp_1",
          binarySecurityToken: cert.base64,
          secret: "TOP_SECRET_COMP_PASS_999",
        });
      }
      if (url.endsWith("/compliance/invoices")) {
        return makeJsonResponse(200, { reportingStatus: "REPORTED", validationResults: { errorMessages: [], warningMessages: [] } });
      }
      if (url.endsWith("/production/csids")) {
        return makeJsonResponse(200, {
          requestID: "req_prod_1",
          binarySecurityToken: cert.base64,
          secret: "TOP_SECRET_PROD_PASS_888",
        });
      }
      if (url.endsWith("/invoices/reporting/single")) {
        reportingCalls += 1;
        if (reportingCalls === 1) {
          throw new Error("ECONNRESET network down with TOP_SECRET_PROD_PASS_888");
        }
        return makeJsonResponse(200, {
          reportingStatus: "REPORTED",
          validationResults: { errorMessages: [], warningMessages: [] },
        });
      }
      return makeJsonResponse(404, { message: "not_found" });
    };

    const invoice = {
      id: "sale_sa_1",
      invoiceNumber: "INV-3001",
      branchId: "riyadh",
      date: "2026-12-02",
      createdAt: "2026-12-02T10:00:00Z",
      paymentMethod: "cash",
      paymentType: "cash",
      total: 115,
      lines: [{ id: "l1", productId: "p1", productName: "Air Filter", quantity: 1, price: 115 }],
    };

    const service = createEInvoicingService({
      db,
      vault,
      fetchImpl,
      resolveSource: () => ({ source: invoice, customer: { name: "Omar" }, productsById: {} }),
      appendAudit: (a: { action: string }) => audits.push(a),
    });

    const actor = { id: "u1", name: "Owner" };
    const saved = service.saveConfig({
      branchId: "riyadh",
      platform: "zatca",
      environment: "sandbox",
      config: {
        enabled: true,
        phase: "phase2",
        sellerName: "PartFlow KSA",
        vatNumber: "300000000000003",
        crNumber: "1010123456",
        vatRate: 15,
        taxInclusive: true,
      },
      actor,
    });
    expect(saved.ok).toBe(true);

    expect((await service.zatcaGenerateCsr({ branchId: "riyadh", environment: "sandbox", actor })).ok).toBe(true);
    expect((await service.zatcaOnboardCompliance({ branchId: "riyadh", environment: "sandbox", otp: "123456", actor })).ok).toBe(true);
    expect((await service.zatcaRunComplianceChecks({ branchId: "riyadh", environment: "sandbox" })).ok).toBe(true);
    expect((await service.zatcaOnboardProduction({ branchId: "riyadh", environment: "sandbox", actor })).ok).toBe(true);

    const rendererView = JSON.stringify(service.sanitizeConfigForRenderer("riyadh", "zatca", "sandbox"));
    expect(rendererView).not.toContain("TOP_SECRET_COMP_PASS_999");
    expect(rendererView).not.toContain("TOP_SECRET_PROD_PASS_888");
    expect(rendererView).not.toContain("BEGIN EC PRIVATE KEY");

    const first = await service.submitSource({ sourceType: "salesInvoice", sourceId: "sale_sa_1", branchId: "riyadh", actor });
    expect(first.ok).toBe(false);
    expect(first.retryable).toBe(true);
    expect(first.document.status).toBe("failed_retryable");
    expect(JSON.stringify(first.document.errors)).not.toContain("TOP_SECRET_PROD_PASS_888");

    const second = await service.queue.processOne(first.document.id);
    expect(second.ok).toBe(true);
    expect(second.document.status).toBe("reported");
    expect(second.document.icv).toBe(1);
    expect(service.isFiscallyLocked("sale_sa_1")).toBe(true);
    expect(audits.some((a) => a.action === "einvoicing_configured")).toBe(true);
  });

  it("runs ETA OAuth2 caching, submit, rejection, status check, cancel, and excludes secrets from storage export", async () => {
    const db = new DatabaseSync(":memory:");
    const { vault } = makeVault();

    let oauthCalls = 0;
    const fetchImpl = async (url: string, init?: { method?: string }) => {
      if (url.includes("/connect/token")) {
        oauthCalls += 1;
        return makeJsonResponse(200, { access_token: "ACCESS_TOKEN_SECRET_XYZ", expires_in: 3600 });
      }
      if (url.endsWith("/documentsubmissions")) {
        return makeJsonResponse(202, {
          submissionId: "sub_eta_001",
          acceptedDocuments: [{ internalId: "INV-4001", uuid: "ETA-UUID-4001", longId: "ETA-LONG-4001" }],
          rejectedDocuments: [],
        });
      }
      if (url.includes("/documents/ETA-UUID-4001/details")) {
        return makeJsonResponse(200, { status: "Valid", longId: "ETA-LONG-4001" });
      }
      if (url.includes("/documents/state/ETA-UUID-4001/state") && init?.method === "PUT") {
        return makeJsonResponse(200, { status: "cancelled" });
      }
      return makeJsonResponse(400, { message: "bad_request" });
    };

    const invoice = {
      id: "sale_eg_1",
      invoiceNumber: "INV-4001",
      branchId: "cairo",
      date: "2026-12-02",
      createdAt: "2026-12-02T10:00:00Z",
      paymentMethod: "cash",
      paymentType: "cash",
      total: 114,
      lines: [{ id: "l1", productId: "p1", productName: "Oil Filter", quantity: 1, price: 114 }],
    };

    const service = createEInvoicingService({
      db,
      vault,
      fetchImpl,
      resolveSource: () => ({ source: invoice, customer: { name: "Workshop", taxId: "987654321" }, productsById: {} }),
    });

    const unconfirmedProd = service.saveConfig({
      branchId: "cairo",
      platform: "eta",
      environment: "production",
      productionConfirmed: false,
      config: { enabled: true, issuerName: "Cairo Parts", taxRegistrationNumber: "123456789", clientId: "cid" },
      secrets: { clientSecret: "ETA_SUPER_SECRET_123" },
    });
    expect(unconfirmedProd.ok).toBe(false);
    expect(unconfirmedProd.error).toBe("production_double_confirmation_required");

    const saved = service.saveConfig({
      branchId: "cairo",
      platform: "eta",
      environment: "sandbox",
      config: {
        enabled: true,
        issuerName: "Cairo Parts",
        taxRegistrationNumber: "123456789",
        taxpayerActivityCode: "4530",
        clientId: "cid_sandbox",
        signerMode: "mock",
      },
      secrets: { clientSecret: "ETA_SUPER_SECRET_123", usbPin: "998877" },
    });
    expect(saved.ok).toBe(true);
    expect(JSON.stringify(saved.data)).not.toContain("ETA_SUPER_SECRET_123");
    expect(JSON.stringify(saved.data)).not.toContain("998877");
    expect(saved.data.secrets.clientSecret.isConfigured).toBe(true);

    const sub = await service.submitSource({ sourceType: "salesInvoice", sourceId: "sale_eg_1", branchId: "cairo" });
    expect(sub.ok).toBe(true);
    expect(sub.document.uuid).toBe("ETA-UUID-4001");
    expect(sub.document.longId).toBe("ETA-LONG-4001");
    expect(sub.document.submissionId).toBe("sub_eta_001");
    expect(sub.document.verificationUrl).toContain("/documents/ETA-UUID-4001/share/ETA-LONG-4001");

    const checked = await service.checkDocumentStatus(sub.document.id);
    expect(checked.ok).toBe(true);
    expect(checked.document.status).toBe("valid");

    const cancelled = await service.cancelDocument({ documentId: sub.document.id, reason: "Customer cancelled" });
    expect(cancelled.ok).toBe(true);
    expect(cancelled.document.status).toBe("cancelled");
    expect(oauthCalls).toBe(1);

    const sk = secretKey("cairo", "eta", "sandbox", "clientSecret");
    expect(storageSecurity.isRendererStorageKey(sk)).toBe(false);
    expect(redactText('Bearer ABCDEF1234567890 {"clientSecret":"ETA_SUPER_SECRET_123"}', ["ETA_SUPER_SECRET_123"]))
      .not.toContain("ETA_SUPER_SECRET_123");
  });
});
