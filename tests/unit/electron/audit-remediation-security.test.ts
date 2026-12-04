import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const policy = require("../../../electron/storage-mutation-policy.cjs");
const {
  LAN_ALLOWED_CHANNELS,
  LAN_MUTATING_CHANNELS,
  createLanHostController,
  pairWithLanHost,
  createLanClient,
  pinnedHttpsRequest,
} = require("../../../electron/lan-network.cjs");
const { registerEInvoicingIpc } = require("../../../electron/einvoicing/ipc.cjs");
const {
  licenseSchema,
  canonicalStringify,
  evaluateLicense,
  LICENSE_LAST_SEEN_KEY,
  CLOCK_SKEW_MS,
} = require("../../../electron/license-core.cjs");
const {
  encryptBackupContent,
  decryptBackupContent,
  encryptBackupWithPassphrase,
  decryptBackupWithPassphrase,
  deriveScryptKey,
} = require("../../../electron/backup-crypto.cjs");
const { invoiceEditLock } = require("../../../electron/invoice-edit-protection.cjs");
const { generateEqualInstallments } = require("../../../electron/installments-cheques.cjs");
const { moneySum } = require("../../../electron/decimal-money.cjs");
const { transformSahlMysqlRowsToSheets } = require("../../../electron/sahl-mysql.cjs");
const { reconcileSahlCatalog } = require("../../../electron/sahl-catalog-reconciliation.cjs");

const P = policy.PREFIX as string;
const owner = { id: "owner-1", role: "owner" as const };
const employee = (permissions: Record<string, Record<string, boolean>> = {}, branchId?: string) => ({
  id: "emp-1",
  role: "employee" as const,
  branchId,
  permissions,
});

const tempDirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop()!;
    await fn();
  }
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function authorize(
  entries: Record<string, unknown>,
  user: Record<string, unknown>,
  before: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) {
  const map = new Map(Object.entries(before).map(([k, v]) => [P + k, JSON.stringify(v)]));
  return policy.authorizeStorageBatch(
    Object.fromEntries(Object.entries(entries).map(([k, v]) => [P + k, JSON.stringify(v)])),
    { user, read: (key: string) => map.get(key) ?? null, ...extra },
  );
}

describe("P0-1: cashEntries sign-by-type validation", () => {
  const date = "2026-12-04";

  it("rejects negative or zero amounts for inflow cash entry types", () => {
    for (const type of ["sales-receipt", "manual-add", "opening-settlement-in", "cheque-clear-in"]) {
      for (const badAmount of [0, -1, -250.5]) {
        expect(() =>
          authorize({ cashEntries: [{ id: "c1", type, amount: badAmount, date }] }, owner),
        ).toThrow("invalid_cash_entry_sign");
      }
      expect(
        authorize({ cashEntries: [{ id: "c1", type, amount: 50, date }] }, owner)[P + "cashEntries"],
      ).toBeTruthy();
    }
  });

  it("rejects positive or zero amounts for outflow cash entry types", () => {
    for (const type of ["purchase-payment", "manual-remove", "sales-return-refund", "expense"]) {
      for (const badAmount of [0, 1, 500]) {
        expect(() =>
          authorize({ cashEntries: [{ id: "c1", type, amount: badAmount, date }] }, owner),
        ).toThrow("invalid_cash_entry_sign");
      }
      expect(
        authorize({ cashEntries: [{ id: "c1", type, amount: -50, date }] }, owner)[P + "cashEntries"],
      ).toBeTruthy();
    }
  });

  it("blocks cashbox:add employee from smuggling a withdrawal via negative manual-add", () => {
    const addOnly = employee({ cashbox: { add: true } });
    expect(() =>
      authorize({ cashEntries: [{ id: "c-bad", type: "manual-add", amount: -1000, date }] }, addOnly),
    ).toThrow("invalid_cash_entry_sign");
  });

  it("permits both positive and negative amounts for adjustment and opening-balance", () => {
    for (const type of ["adjustment", "opening-balance"]) {
      expect(authorize({ cashEntries: [{ id: "c-pos", type, amount: 25, date }] }, owner)[P + "cashEntries"]).toBeTruthy();
      expect(authorize({ cashEntries: [{ id: "c-neg", type, amount: -25, date }] }, owner)[P + "cashEntries"]).toBeTruthy();
    }
  });
});

describe("P0-2, P2-2, P3-1: LAN channel allowlist, session TTL/revocation, and minimal health endpoint", () => {
  it("excludes storage:remove from LAN_ALLOWED_CHANNELS and LAN_MUTATING_CHANNELS", () => {
    expect(LAN_ALLOWED_CHANNELS.has("storage:remove")).toBe(false);
    expect(LAN_MUTATING_CHANNELS.has("storage:remove")).toBe(false);
  });

  it("enforces minimal /api/lan/health, session TTL, and revokeUserSessions(userId)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-lan-sec-"));
    tempDirs.push(dir);
    let terminals: unknown[] = [];
    const sessions = new Map<string, { userId: string }>();
    const users = [
      { id: "u-owner", username: "owner", name: "Owner", role: "owner" },
      { id: "u-emp", username: "emp", name: "Emp", role: "employee" },
    ];
    let currentTime = 1_700_000_000_000;

    const host = createLanHostController({
      certPath: path.join(dir, "cert.json"),
      readTerminals: () => terminals,
      writeTerminals: (list: unknown[]) => { terminals = list; },
      invokeHandler: async (channel: string, event: { sender: { id: string } }, args: unknown[]) => {
        if (channel === "auth:login") {
          const creds = args[0] as { username: string };
          const user = users.find((u) => u.username === creds.username);
          if (!user) return { ok: false, error: "invalid_credentials" };
          sessions.set(event.sender.id, { userId: user.id });
          return { ok: true, user };
        }
        if (channel === "storage:get-batch") {
          if (!sessions.has(event.sender.id)) throw new Error("not_authenticated");
          return { ok: true };
        }
        throw new Error(`unexpected_channel:${channel}`);
      },
      getSessionUserBySenderId: (senderId: string) => {
        const s = sessions.get(senderId);
        return s ? users.find((u) => u.id === s.userId) || null : null;
      },
      clearSenderSession: (senderId: string) => { sessions.delete(senderId); },
      getFinancialRevision: () => 42,
      getShopName: () => "Secret Shop Name",
      getAppVersion: () => "99.9.9",
      sessionIdleTtlMs: 4 * 60 * 60 * 1000,
      sessionAbsoluteTtlMs: 12 * 60 * 60 * 1000,
      now: () => currentTime,
    });

    const started = await host.start({ port: 0, bindAddress: "127.0.0.1" });
    cleanups.push(() => host.stop());

    // P3-1: /api/lan/health must only return { ok: true }
    const health = await pinnedHttpsRequest({
      host: "127.0.0.1",
      port: started.port,
      method: "GET",
      reqPath: "/api/lan/health",
      expectedFingerprint: started.fingerprint,
    });
    expect(health.statusCode).toBe(200);
    expect(health.body).toEqual({ ok: true });

    const pairing = host.createPairing({ label: "T1", advertiseHost: "127.0.0.1", createdByUserId: "u-owner" });
    const paired = await pairWithLanHost({ pairingToken: pairing.pairingToken });
    const client = createLanClient(paired);
    cleanups.push(() => client.stop());

    await client.invoke("auth:login", [{ username: "emp" }]);
    expect(await client.invoke("storage:get-batch", [])).toEqual({ ok: true });

    // P0-2: storage:remove rejected over LAN RPC
    await expect(client.invoke("storage:remove", ["autoparts_inventory_v1::salesInvoices"])).rejects.toThrow("lan_channel_forbidden");

    // P2-2: revokeUserSessions immediately invalidates target user's LAN sessions
    expect(host.revokeUserSessions("u-emp")).toBe(1);
    await expect(client.invoke("storage:get-batch", [])).rejects.toThrow("not_authenticated");

    // Re-login and verify idle TTL expiration (> 4h)
    await client.invoke("auth:login", [{ username: "emp" }]);
    currentTime += 4 * 60 * 60 * 1000 + 1000;
    await expect(client.invoke("storage:get-batch", [])).rejects.toThrow("not_authenticated");

    // Re-login and verify absolute TTL expiration (> 12h even with periodic activity)
    await client.invoke("auth:login", [{ username: "emp" }]);
    for (let i = 0; i < 4; i++) {
      currentTime += 3 * 60 * 60 * 1000;
      expect(await client.invoke("storage:get-batch", [])).toEqual({ ok: true });
    }
    currentTime += 1000; // > 12h since login
    await expect(client.invoke("storage:get-batch", [])).rejects.toThrow("not_authenticated");
  });
});

describe("P0-3: auditLogs append-only & oldest-overflow-tail trimming", () => {
  const emp = employee({ inventory: { adjust: true } });
  const makeLog = (index: number, timestamp?: string) => ({
    id: `a-${index}`,
    action: "stock_adjusted",
    entityLabel: `Item ${index}`,
    userId: "emp-1",
    timestamp: timestamp ?? new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
  });

  it("blocks selective deletion of an audit log when below the 1000-row retention cap", () => {
    const before = [makeLog(3), makeLog(2), makeLog(1)];
    const after = [makeLog(4), makeLog(3), makeLog(2)]; // dropped oldest makeLog(1) while only 3 rows exist
    expect(() => authorize({ auditLogs: after }, emp, { auditLogs: before })).toThrow("audit_history_immutable");
  });

  it("blocks selective deletion of a middle or newest row even at the 1000-row retention cap", () => {
    // Newest-first 1000 rows: index 0 is newest (makeLog(1000)), index 999 is oldest (makeLog(1))
    const before = Array.from({ length: 1000 }, (_, i) => makeLog(1000 - i));
    const added = makeLog(1001);

    // Try deleting middle row (index 500) instead of oldest tail (index 999)
    const middleDeleted = [added, ...before.slice(0, 500), ...before.slice(501)];
    expect(() => authorize({ auditLogs: middleDeleted }, emp, { auditLogs: before })).toThrow("audit_history_immutable");

    // Try deleting newest row (index 0) instead of oldest tail
    const newestDeleted = [added, ...before.slice(1)];
    expect(() => authorize({ auditLogs: newestDeleted }, emp, { auditLogs: before })).toThrow("audit_history_immutable");

    // Try deleting a middle row when all rows share the exact same timestamp
    const sameTs = "2026-06-01T12:00:00.000Z";
    const beforeSameTs = Array.from({ length: 1000 }, (_, i) => makeLog(1000 - i, sameTs));
    const middleSameTs = [makeLog(1001, sameTs), ...beforeSameTs.slice(0, 500), ...beforeSameTs.slice(501)];
    expect(() => authorize({ auditLogs: middleSameTs }, emp, { auditLogs: beforeSameTs })).toThrow("audit_history_immutable");
  });

  it("allows trimming strictly the oldest overflow tail when exceeding 1000 rows", () => {
    const before = Array.from({ length: 1000 }, (_, i) => makeLog(1000 - i));
    const added = makeLog(1001);
    const trimmed = [added, ...before].slice(0, 1000);
    expect(authorize({ auditLogs: trimmed }, emp, { auditLogs: before })[P + "auditLogs"]).toBeTruthy();
  });
});

describe("P0-7: fiscally locked invoice paymentDueDate clearing", () => {
  const lockedInvoice = {
    id: "inv-fiscal-1",
    invoiceNumber: "INV-1",
    customerId: "c1",
    customerName: "Customer",
    date: "2026-12-01",
    total: 100,
    amountReceived: 40,
    remaining: 60,
    status: "partial",
    paymentDueDate: "2026-12-31",
    lines: [{ id: "l1", productId: "p1", productName: "Filter", quantity: 1, price: 100 }],
  };

  it("allows clearing paymentDueDate to undefined when remaining reaches 0", () => {
    const settled = { ...lockedInvoice, amountReceived: 100, remaining: 0, status: "paid", paymentDueDate: undefined };
    const result = authorize(
      { salesInvoices: [settled] },
      owner,
      { salesInvoices: [lockedInvoice] },
      { isFiscallyLocked: (id: string) => id === lockedInvoice.id },
    );
    expect(result[P + "salesInvoices"]).toBeTruthy();
  });

  it("still blocks changing paymentDueDate to another date or clearing it while remaining > 0", () => {
    expect(() =>
      authorize(
        { salesInvoices: [{ ...lockedInvoice, paymentDueDate: "2027-01-15" }] },
        owner,
        { salesInvoices: [lockedInvoice] },
        { isFiscallyLocked: (id: string) => id === lockedInvoice.id },
      ),
    ).toThrow("einvoice_locked_use_credit_note");

    expect(() =>
      authorize(
        { salesInvoices: [{ ...lockedInvoice, remaining: 10, paymentDueDate: undefined }] },
        owner,
        { salesInvoices: [lockedInvoice] },
        { isFiscallyLocked: (id: string) => id === lockedInvoice.id },
      ),
    ).toThrow("einvoice_locked_use_credit_note");
  });
});

describe("P0-8: license clock-tampering hardening (366d rollback, 23h ratchet, pre-issue clock)", () => {
  const vendor = crypto.generateKeyPairSync("ed25519");
  const MACHINE = "a".repeat(64);
  const mint = (payload: Record<string, unknown>) => {
    const sig = crypto.sign(null, Buffer.from(canonicalStringify(payload)), vendor.privateKey).toString("base64url");
    return "APLIC." + Buffer.from(JSON.stringify({ ...payload, signature: sig }), "utf8").toString("base64url");
  };
  const token = mint({
    licenseId: "LIC-SEC-1",
    machineHash: MACHINE,
    subscriptionType: "limited",
    subscriptionStartDate: "2026-06-01T00:00:00.000Z",
    subscriptionExpiresAt: "2026-12-31T00:00:00.000Z",
    warrantyStartDate: null,
    warrantyExpiresAt: null,
    issuedAt: "2026-06-01T00:00:00.000Z",
  });

  function makeDeps(storage: Map<string, string>, now: Date, persistSeen = true) {
    return {
      publicKey: vendor.publicKey,
      schema: licenseSchema,
      isMachineHashAccepted: (h: string) => h === MACHINE,
      storageGet: (k: string) => storage.get(k) ?? null,
      storageSet: (k: string, v: string) => void storage.set(k, v),
      buildStatus: (state: string, extra: Record<string, unknown> = {}) => ({ state, ...extra }),
      now,
      persistSeen,
    };
  }

  it("blocks 366-day clock rollback instead of self-healing", () => {
    const storage = new Map<string, string>();
    const day1 = new Date("2027-07-01T12:00:00.000Z");
    storage.set(LICENSE_LAST_SEEN_KEY, day1.toISOString());
    const rolledBack366d = new Date(day1.getTime() - 366 * 24 * 60 * 60 * 1000);
    const res = evaluateLicense(token, makeDeps(storage, rolledBack366d));
    expect(res.state).toBe("clock_tampered");
    expect(storage.get(LICENSE_LAST_SEEN_KEY)).toBe(day1.toISOString());
  });

  it("blocks the 23-hour repeated ratchet rollback by keeping a monotonic high-water mark", () => {
    const storage = new Map<string, string>();
    const t0 = new Date("2026-08-10T12:00:00.000Z");
    expect(evaluateLicense(token, makeDeps(storage, t0, true)).state).toBe("active");
    expect(storage.get(LICENSE_LAST_SEEN_KEY)).toBe(t0.toISOString());

    // Roll back 23 hours (within 24h skew): still active, but high-water mark MUST NOT regress!
    const t1 = new Date(t0.getTime() - 23 * 60 * 60 * 1000);
    expect(evaluateLicense(token, makeDeps(storage, t1, true)).state).toBe("active");
    expect(storage.get(LICENSE_LAST_SEEN_KEY)).toBe(t0.toISOString());

    // Roll back another 23 hours (total 46h behind t0): now caught as clock_tampered!
    const t2 = new Date(t1.getTime() - 23 * 60 * 60 * 1000);
    expect(evaluateLicense(token, makeDeps(storage, t2, true)).state).toBe("clock_tampered");
  });

  it("rejects clock rolled back before license issuedAt / subscriptionStartDate", () => {
    const storage = new Map<string, string>();
    const beforeIssued = new Date(Date.parse("2026-06-01T00:00:00.000Z") - CLOCK_SKEW_MS - 60_000);
    expect(evaluateLicense(token, makeDeps(storage, beforeIssued, true)).state).toBe("clock_tampered");
  });
});

describe("P1-3 & P1-4: E-Invoicing IPC permission & branch fail-closed enforcement", () => {
  function setupEInvIpc(
    currentUserRef: { user: Record<string, unknown> | null },
    sources: Record<string, { source: Record<string, unknown>; originalInvoice?: Record<string, unknown> }>,
  ) {
    const db = new DatabaseSync(":memory:");
    const handlers = new Map<string, (event: unknown, payload?: unknown) => unknown>();
    const ipcMain = {
      handle: (channel: string, fn: (event: unknown, payload?: unknown) => unknown) => {
        handlers.set(channel, fn);
      },
    };
    const secrets = new Map<string, string>();
    const ctrl = registerEInvoicingIpc({
      ipcMain,
      openDatabase: () => db,
      getSessionUser: () => currentUserRef.user,
      storeIntegrationSecret: (k: string, v: string) => { secrets.set(k, v); return true; },
      readIntegrationSecret: (k: string) => secrets.get(k) || "",
      deleteIntegrationSecret: (k: string) => { secrets.delete(k); },
      resolveSource: (sourceType: string, sourceId: string) => sources[`${sourceType}:${sourceId}`] || null,
      appendAudit: () => {},
      fetchImpl: async () => ({ ok: false, status: 500, text: async () => "{}" }),
    });
    cleanups.push(() => { ctrl.stop(); db.close(); });
    return { handlers, ctrl };
  }

  it("enforces permissions and branch scope on get-source-status, config, submit, and drain-queue", async () => {
    const session: { user: Record<string, unknown> | null } = { user: null };
    const { handlers, ctrl } = setupEInvIpc(session, {
      "salesInvoice:inv-b1": { source: { id: "inv-b1", branchId: "branch-1", invoiceNumber: "S-1", total: 100, lines: [] } },
      "salesInvoice:inv-b2": { source: { id: "inv-b2", branchId: "branch-2", invoiceNumber: "S-2", total: 100, lines: [] } },
      "salesReturn:ret-b2": {
        source: { id: "ret-b2", returnNumber: "R-2", total: 50, lines: [] },
        originalInvoice: { id: "inv-b2", branchId: "branch-2" },
      },
      "salesInvoice:inv-default": { source: { id: "inv-default", invoiceNumber: "S-D", total: 100, lines: [] } },
    });

    // Seed queued documents in branch-1 and branch-2
    const svc = ctrl.getService();
    svc.store.upsertDocument({ sourceType: "salesInvoice", sourceId: "inv-b1", branchId: "branch-1", platform: "eta", environment: "sandbox", status: "queued" });
    svc.store.upsertDocument({ sourceType: "salesInvoice", sourceId: "inv-b2", branchId: "branch-2", platform: "eta", environment: "sandbox", status: "queued" });

    // User with neither einvoicing:view nor salesInvoices:view is denied
    session.user = employee({ products: { view: true } }, "branch-1");
    expect(await handlers.get("einvoicing:get-source-status")!({}, { sourceType: "salesInvoice", sourceId: "inv-b1" }))
      .toEqual({ ok: false, error: "not_authorized" });

    // User with salesInvoices:view can check own branch, denied on foreign branch & return whose originalInvoice is foreign
    session.user = employee({ salesInvoices: { view: true } }, "branch-1");
    expect((await handlers.get("einvoicing:get-source-status")!({}, { sourceType: "salesInvoice", sourceId: "inv-b1" }) as { ok: boolean }).ok).toBe(true);
    expect(await handlers.get("einvoicing:get-source-status")!({}, { sourceType: "salesInvoice", sourceId: "inv-b2" }))
      .toEqual({ ok: false, error: "branch_access_denied" });
    expect(await handlers.get("einvoicing:get-source-status")!({}, { sourceType: "salesReturn", sourceId: "ret-b2" }))
      .toEqual({ ok: false, error: "branch_access_denied" });
    expect(await handlers.get("einvoicing:get-source-status")!({}, { sourceType: "salesInvoice", sourceId: "inv-default" }))
      .toEqual({ ok: false, error: "branch_access_denied" });

    // assertAccess fails closed on "default" branch for branch-scoped user
    session.user = employee({ einvoicing: { view: true, submit: true } }, "branch-1");
    expect(await handlers.get("einvoicing:get-config")!({}, { branchId: "default", platform: "eta", environment: "sandbox" }))
      .toEqual({ ok: false, error: "branch_access_denied" });

    // submit fails closed on "default" branch and foreign originalInvoice branch
    expect(await handlers.get("einvoicing:submit")!({}, { sourceType: "salesInvoice", sourceId: "inv-default" }))
      .toEqual({ ok: false, error: "branch_access_denied" });
    expect(await handlers.get("einvoicing:submit")!({}, { sourceType: "salesReturn", sourceId: "ret-b2" }))
      .toEqual({ ok: false, error: "branch_access_denied" });

    // drain-queue drains ONLY branch-1 documents and leaves branch-2 untouched
    const drained = await handlers.get("einvoicing:drain-queue")!({}) as { ok: boolean; processed: number };
    expect(drained.ok).toBe(true);
    expect(drained.processed).toBe(1);
    expect(svc.store.getDocumentBySource("salesInvoice", "inv-b2", "eta", "sandbox").status).toBe("queued");
  });
});

describe("P1-6: invoiceEditLock protects invoices linked to installment schedules or cheques", () => {
  const baseInv = {
    id: "inv-1",
    invoiceNumber: "INV-1",
    customerId: "c1",
    customerName: "Cust",
    date: "2026-12-01",
    total: 300,
    amountReceived: 0,
    remaining: 300,
    paymentType: "account",
    lines: [{ id: "l1", productId: "p1", productName: "Filter", quantity: 1, price: 300 }],
  };

  it("locks on active installment schedule and non-cancelled cheque, ignores cancelled ones", () => {
    expect(invoiceEditLock(baseInv, [], [], "sale", [], true, [], [])).toBeUndefined();

    const activeSched = { id: "sched-1", invoiceId: "inv-1", items: [{ id: "i1", status: "pending" }] };
    const cancelledSched = { id: "sched-2", invoiceId: "inv-1", items: [{ id: "i1", status: "cancelled" }] };
    expect(invoiceEditLock(baseInv, [], [], "sale", [], true, [activeSched], [])).toBe("installment");
    expect(invoiceEditLock(baseInv, [], [], "sale", [], true, [cancelledSched], [])).toBeUndefined();

    const activeCheque = { id: "chq-1", invoiceId: "inv-1", status: "received" };
    const cancelledCheque = { id: "chq-2", invoiceId: "inv-1", status: "cancelled" };
    expect(invoiceEditLock(baseInv, [], [], "sale", [], true, [], [activeCheque])).toBe("cheque");
    expect(invoiceEditLock(baseInv, [], [], "sale", [], true, [], [cancelledCheque])).toBeUndefined();
  });

  it("blocks non-notes edits in authorizeStorageBatch while allowing notes-only edits", () => {
    const activeCheque = { id: "chq-1", invoiceId: "inv-1", status: "deposited" };
    expect(() =>
      authorize(
        { salesInvoices: [{ ...baseInv, total: 250 }] },
        owner,
        { salesInvoices: [baseInv], cheques: [activeCheque] },
      ),
    ).toThrow("linked_invoice_edit_locked:cheque");

    expect(
      authorize(
        { salesInvoices: [{ ...baseInv, notes: "Updated note" }] },
        owner,
        { salesInvoices: [baseInv], cheques: [activeCheque] },
      )[P + "salesInvoices"],
    ).toBeTruthy();
  });
});

describe("P1-12: generateEqualInstallments exact BigInt decimal scaling", () => {
  it("splits 3-decimal totals (100.125 and 1.005) without throwing installment_sum_mismatch", () => {
    for (const [totalAmount, count] of [
      [100.125, 3],
      [100.125, 4],
      [1.005, 2],
      [1.005, 3],
      [100.1234, 3],
    ] as const) {
      const items = generateEqualInstallments({
        totalAmount,
        count,
        firstDueDate: "2026-12-10",
        intervalDays: 30,
      });
      expect(items).toHaveLength(count);
      expect(moneySum(items.map((item: { amount: number }) => item.amount))).toBe(totalAmount);
    }
  });
});

describe("P2-2: backup-crypto scrypt kdfParams bounds and GCM iv/tag length validation", () => {
  it("rejects out-of-bounds or invalid kdfParams before invoking scryptSync", () => {
    const salt = crypto.randomBytes(16);
    const badParamsList = [
      { N: 1024, r: 8, p: 1, keylen: 32 },       // N too low
      { N: 262144, r: 8, p: 1, keylen: 32 },     // N too high (DoS)
      { N: 20000, r: 8, p: 1, keylen: 32 },      // N not a power of 2
      { N: 16384, r: 16, p: 1, keylen: 32 },     // r !== 8
      { N: 16384, r: 8, p: 0, keylen: 32 },      // p < 1
      { N: 16384, r: 8, p: 5, keylen: 32 },      // p > 4
      { N: 16384, r: 8, p: 1, keylen: 16 },      // keylen !== 32
    ];
    for (const bad of badParamsList) {
      expect(() => deriveScryptKey("pass", salt, bad)).toThrow("invalid_kdf_params");
    }

    // Valid params inside bounds succeed
    expect(deriveScryptKey("pass", salt, { N: 16384, r: 8, p: 1, keylen: 32 })).toHaveLength(32);
    expect(deriveScryptKey("pass", salt, { N: 32768, r: 8, p: 2, keylen: 32 })).toHaveLength(32);
  });

  it("rejects invalid IV or auth tag lengths before deciphering", () => {
    const key = crypto.randomBytes(32);
    const env1 = JSON.parse(encryptBackupContent('{"ok":true}', key));
    expect(() => decryptBackupContent(JSON.stringify({ ...env1, iv: crypto.randomBytes(8).toString("base64") }), key))
      .toThrow("invalid iv length");
    expect(() => decryptBackupContent(JSON.stringify({ ...env1, tag: crypto.randomBytes(12).toString("base64") }), key))
      .toThrow("invalid tag length");

    const env3 = JSON.parse(encryptBackupWithPassphrase('{"ok":true}', "secret-pass"));
    expect(() => decryptBackupWithPassphrase(JSON.stringify({ ...env3, iv: crypto.randomBytes(16).toString("base64") }), "secret-pass"))
      .toThrow("invalid iv length");
    expect(() => decryptBackupWithPassphrase(JSON.stringify({ ...env3, tag: crypto.randomBytes(8).toString("base64") }), "secret-pass"))
      .toThrow("invalid tag length");
    expect(() => decryptBackupWithPassphrase(JSON.stringify({ ...env3, kdfParams: { N: 1048576, r: 8, p: 1, keylen: 32 } }), "secret-pass"))
      .toThrow("invalid_kdf_params");
  });
});

describe("P2-4: SAHL catalog reconciliation synthesizes SAHL-<id> when code1 is empty", () => {
  it("reconciles migrated products that lacked code1 cleanly without missing_code", () => {
    const pulled = transformSahlMysqlRowsToSheets({
      items: [
        { id: 42, code1: "", title: "بوجيه أصلي محدّث", price1: 180 },
        { id: 43, code1: "", title: "فلتر جديد بدون كود", price1: 95 },
      ],
      accounts: [],
    }, { catalogReconciliation: true });

    const state = {
      products: [
        { id: "p-42", code: "SAHL-42", externalId: "42", partNumber: "SAHL-42", name: "بوجيه أصلي", retailPrice: 150, wholesalePrice: 150 },
      ],
      customers: [],
      suppliers: [],
    };

    const { review, sheets, updates } = reconcileSahlCatalog(pulled, state);
    expect(review.counts).toEqual({ new: 1, unchanged: 0, changed: 1, conflict: 0 });
    expect(review.rows.find((r: { externalId: string }) => r.externalId === "42")).toMatchObject({
      code: "SAHL-42",
      status: "changed",
    });
    expect(review.rows.find((r: { externalId: string }) => r.externalId === "43")).toMatchObject({
      code: "SAHL-43",
      status: "new",
    });
    expect(updates).toHaveLength(1);
    expect(sheets[0].rows[1].cells[0]).toBe("SAHL-43");
  });
});

describe("P2-8: scripts/sign-win.cjs fails closed in CI or when PARTFLOW_REQUIRE_SIGNING=1", () => {
  it("throws when signtool is missing and signing is required", async () => {
    const signMod = require("../../../scripts/sign-win.cjs");
    const prevEnv = {
      CI: process.env.CI,
      PARTFLOW_REQUIRE_SIGNING: process.env.PARTFLOW_REQUIRE_SIGNING,
      SIGNTOOL_PATH: process.env.SIGNTOOL_PATH,
      "ProgramFiles(x86)": process.env["ProgramFiles(x86)"],
      ProgramFiles: process.env.ProgramFiles,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
    };
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-sign-test-"));
    tempDirs.push(emptyDir);
    try {
      process.env.CI = "true";
      delete process.env.PARTFLOW_REQUIRE_SIGNING;
      delete process.env.SIGNTOOL_PATH;
      process.env["ProgramFiles(x86)"] = emptyDir;
      process.env.ProgramFiles = emptyDir;
      process.env.LOCALAPPDATA = emptyDir;
      await expect(signMod.default({ path: path.join(emptyDir, "helper.dll") })).rejects.toThrow(/signtool\.exe not found/);

      delete process.env.CI;
      process.env.PARTFLOW_REQUIRE_SIGNING = "1";
      await expect(signMod.default({ path: path.join(emptyDir, "helper.dll") })).rejects.toThrow(/signtool\.exe not found/);
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
