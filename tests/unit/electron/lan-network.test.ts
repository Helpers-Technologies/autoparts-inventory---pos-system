import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3-multiple-ciphers");
const { assignedBranchId, requireBranchAccess } = require("../../../electron/branch-scope.cjs");
const {
  createLanHostController,
  pairWithLanHost,
  createLanClient,
  decodePairingToken,
  encodePairingToken,
  loadLanConfig,
  saveLanConfig,
} = require("../../../electron/lan-network.cjs");

const tempDirs: string[] = [];
const cleanups: Array<() => Promise<void> | void> = [];

function makeTmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "partflow-lan-net-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop()!;
    await fn();
  }
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Creates a real SQLite-backed PartFlow-compatible LAN Host harness with:
 * - Users (owner, cairoCashier, alexCashier)
 * - Atomic IMMEDIATE `sales:create` with operationId idempotency + stock decrement + cash entry
 * - Branch pinning via `electron/branch-scope.cjs`
 */
async function createRealSqlLanHarness() {
  const dir = makeTmpDir();
  const dbPath = path.join(dir, "host.sqlite");
  const certPath = path.join(dir, "lan-host-cert.json");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL, quantity INTEGER NOT NULL, branch_id TEXT NOT NULL);
    CREATE TABLE sales_invoices (id TEXT PRIMARY KEY, operation_id TEXT UNIQUE NOT NULL, product_id TEXT NOT NULL, qty INTEGER NOT NULL, branch_id TEXT NOT NULL, total REAL NOT NULL, cashier_id TEXT NOT NULL);
    CREATE TABLE cash_entries (id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, amount REAL NOT NULL);
  `);
  db.prepare("INSERT INTO products (id, name, quantity, branch_id) VALUES (?, ?, ?, ?)").run(
    "prod-brake-pad",
    "تيل فرامل أمامي تويوتا",
    1,
    "branch-cairo",
  );
  db.prepare("INSERT INTO products (id, name, quantity, branch_id) VALUES (?, ?, ?, ?)").run(
    "prod-oil-filter",
    "فلتر زيت أصلي",
    5,
    "branch-cairo",
  );
  db.prepare("INSERT INTO products (id, name, quantity, branch_id) VALUES (?, ?, ?, ?)").run(
    "prod-alex-belt",
    "سير كاتينة فرع الإسكندرية",
    3,
    "branch-alex",
  );

  const users = [
    { id: "usr-owner", username: "owner", name: "صاحب المحل", role: "owner", branchId: "" },
    { id: "usr-cairo", username: "cairo_cashier", name: "كاشير القاهرة", role: "employee", branchId: "branch-cairo" },
    { id: "usr-alex", username: "alex_cashier", name: "كاشير الإسكندرية", role: "employee", branchId: "branch-alex" },
  ];

  const sessions = new Map<string, { userId: string; role: string }>();
  let financialRevision = 1;
  let invoiceSeq = 1;

  function getSessionUser(event: { sender: { id: string }; lanTerminal?: { branchId?: string } }) {
    const info = sessions.get(event.sender.id);
    if (!info) return null;
    const base = users.find((u) => u.id === info.userId) || null;
    if (!base) return null;
    const termBranch = event?.lanTerminal?.branchId || "";
    return termBranch ? { ...base, _terminalBranchId: termBranch } : base;
  }

  const atomicSale = db.transaction((user: ReturnType<typeof getSessionUser>, cmd: { operationId: string; productId: string; quantity: number; branchId: string; unitPrice: number }) => {
    const existing = db.prepare("SELECT * FROM sales_invoices WHERE operation_id = ?").get(cmd.operationId);
    if (existing) {
      return { ok: true, replayed: true, invoice: existing, revision: financialRevision };
    }
    requireBranchAccess(user, cmd.branchId);
    const prod = db.prepare("SELECT * FROM products WHERE id = ?").get(cmd.productId);
    if (!prod) return { ok: false, error: "product_not_found" };
    if (prod.quantity < cmd.quantity) return { ok: false, error: "insufficient_stock" };

    const invId = `inv-${invoiceSeq++}`;
    const total = cmd.quantity * cmd.unitPrice;
    db.prepare("UPDATE products SET quantity = quantity - ? WHERE id = ?").run(cmd.quantity, cmd.productId);
    db.prepare(
      "INSERT INTO sales_invoices (id, operation_id, product_id, qty, branch_id, total, cashier_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(invId, cmd.operationId, cmd.productId, cmd.quantity, cmd.branchId, total, user!.id);
    db.prepare("INSERT INTO cash_entries (id, invoice_id, amount) VALUES (?, ?, ?)").run(
      `cash-${invId}`,
      invId,
      total,
    );
    financialRevision += 1;
    const invoice = db.prepare("SELECT * FROM sales_invoices WHERE id = ?").get(invId);
    return { ok: true, replayed: false, invoice, revision: financialRevision };
  });

  type SyntheticEvent = { sender: { id: string }; lanTerminal?: { branchId?: string } };
  const handlers: Record<string, (event: SyntheticEvent, ...args: unknown[]) => unknown> = {
    "setup:has-owner": () => true,
    "auth:login": (event, rawCreds) => {
      const creds = rawCreds as { username?: string; password?: string } | undefined;
      const user = users.find((u) => u.username === creds?.username);
      if (!user || creds?.password !== "Pass!1234") {
        return { ok: false, error: "invalid_credentials" };
      }
      sessions.set(event.sender.id, { userId: user.id, role: user.role });
      return { ok: true, user };
    },
    "auth:get-session": (event) => {
      const user = getSessionUser(event);
      return user ? { authenticated: true, user, effectiveBranchId: assignedBranchId(user) } : { authenticated: false };
    },
    "auth:logout": (event) => {
      sessions.delete(event.sender.id);
      return { ok: true };
    },
    "sales:create": (event, rawCmd) => {
      const user = getSessionUser(event);
      if (!user) throw new Error("not_authenticated");
      return atomicSale.immediate(
        user,
        rawCmd as { operationId: string; productId: string; quantity: number; branchId: string; unitPrice: number },
      );
    },
    "storage:get-batch": (event) => {
      const user = getSessionUser(event);
      if (!user) throw new Error("not_authenticated");
      const branchScope = assignedBranchId(user);
      const products = branchScope
        ? db.prepare("SELECT * FROM products WHERE branch_id = ?").all(branchScope)
        : db.prepare("SELECT * FROM products").all();
      return {
        "autoparts_inventory_v1::products": JSON.stringify(products),
        effectiveBranchId: branchScope,
      };
    },
  };

  const host = createLanHostController({
    certPath,
    readTerminals: () => {
      const row = db.prepare("SELECT value FROM kv_store WHERE key = ?").get("__lan_paired_terminals");
      return row ? JSON.parse(row.value) : [];
    },
    writeTerminals: (list: unknown[]) => {
      db.prepare("INSERT INTO kv_store (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
        "__lan_paired_terminals",
        JSON.stringify(list),
      );
    },
    invokeHandler: async (channel: string, event: SyntheticEvent, args: unknown[]) => {
      const fn = handlers[channel];
      if (!fn) throw new Error(`missing_handler:${channel}`);
      return fn(event, ...args);
    },
    getSessionUserBySenderId: (senderId: string) => {
      const info = sessions.get(senderId);
      return info ? users.find((u) => u.id === info.userId) || null : null;
    },
    clearSenderSession: (senderId: string) => {
      sessions.delete(senderId);
    },
    getFinancialRevision: () => financialRevision,
    getShopName: () => "ورشة ومعرض النور لقطع الغيار",
    getAppVersion: () => "10.5.8-rc.21",
  });

  const started = await host.start({ port: 0, bindAddress: "127.0.0.1" });
  cleanups.push(async () => {
    await host.stop();
    db.close();
  });

  async function pairClient({ label, branchId = "" }: { label: string; branchId?: string }) {
    const pairing = host.createPairing({
      label,
      branchId,
      advertiseHost: "127.0.0.1",
      createdByUserId: "usr-owner",
    });
    expect(pairing.ok).toBe(true);
    const paired = await pairWithLanHost({ pairingToken: pairing.pairingToken, label });
    const revisions: Array<{ channel?: string; sourceTerminalId?: string; financialRevision?: number }> = [];
    let revokedCount = 0;
    const client = createLanClient(paired, {
      onRevision: (rev: { channel?: string; sourceTerminalId?: string; financialRevision?: number }) => revisions.push(rev),
      onRevoked: () => {
        revokedCount += 1;
      },
    });
    cleanups.push(() => client.stop());
    return { pairing, paired, client, revisions, getRevokedCount: () => revokedCount };
  }

  return { dir, db, host, started, pairClient };
}

describe("ADR 001 LAN Multi-Terminal protocol & acceptance gates", () => {
  it("Gate 1 & 2: enforces TLS fingerprint pinning, single-use pairing tokens, hashed secrets, and immediate revocation", async () => {
    const { db, host, pairClient } = await createRealSqlLanHarness();

    // 1. Pairing with tampered fingerprint MUST fail with lan_tls_fingerprint_mismatch
    const p1 = host.createPairing({ label: "كاشير 1", advertiseHost: "127.0.0.1", createdByUserId: "usr-owner" });
    const decoded = decodePairingToken(p1.pairingToken);
    const tamperedToken = encodePairingToken({ ...decoded, fingerprint: "0".repeat(64) });
    await expect(pairWithLanHost({ pairingToken: tamperedToken })).rejects.toThrow("lan_tls_fingerprint_mismatch");

    // 2. Valid pairing succeeds once and stores ONLY hashed secret on host
    const paired = await pairWithLanHost({ pairingToken: p1.pairingToken, label: "كاشير 1" });
    expect(paired.terminalId).toMatch(/^term-/);
    expect(paired.terminalSecret.length).toBeGreaterThan(20);

    const rawRow = db.prepare("SELECT value FROM kv_store WHERE key = '__lan_paired_terminals'").get();
    expect(rawRow.value).not.toContain(paired.terminalSecret);

    // 3. Reusing the exact same pairing token is rejected (single-use)
    await expect(pairWithLanHost({ pairingToken: p1.pairingToken })).rejects.toThrow("lan_pairing_invalid_or_expired");

    // 4. Connect SSE and verify immediate revocation closes SSE + blocks future RPC
    const term = await pairClient({ label: "كاشير للمراجعة" });
    term.client.connectEvents();
    await new Promise((r) => setTimeout(r, 100));
    expect(term.client.getStatus().status).toBe("connected");

    const loginRes = await term.client.invoke("auth:login", [{ username: "owner", password: "Pass!1234" }]);
    expect(loginRes.ok).toBe(true);

    const revRes = host.revokeTerminal(term.paired.terminalId, "usr-owner");
    expect(revRes.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 100));

    expect(term.getRevokedCount()).toBeGreaterThanOrEqual(1);
    expect(term.client.getStatus().status).toBe("revoked");
    await expect(term.client.invoke("storage:get-batch", [])).rejects.toThrow("terminal_revoked");
  });

  it("Gate 3: strictly blocks administrative, backup, export, import, and lan:* channels over LAN", async () => {
    const { pairClient } = await createRealSqlLanHarness();
    const { client } = await pairClient({ label: "كاشير 2" });
    await client.invoke("auth:login", [{ username: "owner", password: "Pass!1234" }]);

    for (const forbidden of [
      "backup:restore-snapshot",
      "storage:export",
      "storage:import",
      "storage:clear-prefix",
      "data-import:commit",
      "lan:revoke-terminal",
      "lan:stop-host",
      "license:activate",
    ]) {
      await expect(client.invoke(forbidden, [])).rejects.toThrow("lan_channel_forbidden");
    }
  });

  it("Gate 4 (ADR 001 Mandatory): two concurrent terminals selling the last 1 piece → exactly 1 succeeds, 1 fails insufficient_stock, final stock = 0", async () => {
    const { db, pairClient } = await createRealSqlLanHarness();
    const termA = await pairClient({ label: "كاشير A", branchId: "branch-cairo" });
    const termB = await pairClient({ label: "كاشير B", branchId: "branch-cairo" });

    await Promise.all([
      termA.client.invoke("auth:login", [{ username: "cairo_cashier", password: "Pass!1234" }]),
      termB.client.invoke("auth:login", [{ username: "cairo_cashier", password: "Pass!1234" }]),
    ]);

    const [resA, resB] = await Promise.all([
      termA.client.invoke("sales:create", [
        { operationId: "op-race-A", productId: "prod-brake-pad", quantity: 1, branchId: "branch-cairo", unitPrice: 450 },
      ]),
      termB.client.invoke("sales:create", [
        { operationId: "op-race-B", productId: "prod-brake-pad", quantity: 1, branchId: "branch-cairo", unitPrice: 450 },
      ]),
    ]);

    const successes = [resA, resB].filter((r) => r.ok === true);
    const failures = [resA, resB].filter((r) => r.ok === false);

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    expect(failures[0].error).toBe("insufficient_stock");

    const finalProd = db.prepare("SELECT quantity FROM products WHERE id = 'prod-brake-pad'").get();
    expect(finalProd.quantity).toBe(0);

    const invCount = db.prepare("SELECT COUNT(*) AS c FROM sales_invoices WHERE product_id = 'prod-brake-pad'").get().c;
    const cashCount = db.prepare("SELECT COUNT(*) AS c FROM cash_entries").get().c;
    expect(invCount).toBe(1);
    expect(cashCount).toBe(1);
  });

  it("Gate 5 (ADR 001 Mandatory): reply drop after host commit + retry with same operationId returns replayed:true with 1 invoice & 1 cash entry", async () => {
    const { db, pairClient } = await createRealSqlLanHarness();
    const term = await pairClient({ label: "كاشير شبكة متقطعة", branchId: "branch-cairo" });
    await term.client.invoke("auth:login", [{ username: "cairo_cashier", password: "Pass!1234" }]);

    // Arm simulated network drop AFTER host commits
    term.client.injectDropNextReply("sales:create");

    const cmd = {
      operationId: "op-idempotent-drop-001",
      productId: "prod-oil-filter",
      quantity: 2,
      branchId: "branch-cairo",
      unitPrice: 125,
    };

    await expect(term.client.invoke("sales:create", [cmd])).rejects.toThrow("lan_reply_dropped_after_commit");

    // Host already committed once: stock went 5 -> 3
    expect(db.prepare("SELECT quantity FROM products WHERE id = 'prod-oil-filter'").get().quantity).toBe(3);

    // Client retries with the exact same operationId
    const retry = await term.client.invoke("sales:create", [cmd]);
    expect(retry.ok).toBe(true);
    expect(retry.replayed).toBe(true);
    expect(retry.invoice.operation_id).toBe("op-idempotent-drop-001");

    // Verify NO duplicate invoice, NO duplicate cash entry, NO double stock decrement
    expect(db.prepare("SELECT quantity FROM products WHERE id = 'prod-oil-filter'").get().quantity).toBe(3);
    expect(db.prepare("SELECT COUNT(*) AS c FROM sales_invoices WHERE operation_id = 'op-idempotent-drop-001'").get().c).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS c FROM cash_entries").get().c).toBe(1);
  });

  it("Gate 6: enforces terminal branch pinning for both employees AND owners", async () => {
    const { pairClient } = await createRealSqlLanHarness();
    const cairoTerm = await pairClient({ label: "كاشير فرع القاهرة", branchId: "branch-cairo" });

    // Employee from Alex cannot log into Cairo-pinned terminal
    const mismatch = await cairoTerm.client.invoke("auth:login", [
      { username: "alex_cashier", password: "Pass!1234" },
    ]);
    expect(mismatch.ok).toBe(false);
    expect(mismatch.error).toBe("terminal_branch_mismatch");

    // Owner CAN log in on Cairo-pinned terminal, but effective branch is pinned to branch-cairo
    const ownerLogin = await cairoTerm.client.invoke("auth:login", [
      { username: "owner", password: "Pass!1234" },
    ]);
    expect(ownerLogin.ok).toBe(true);
    expect(ownerLogin.user.branchId).toBe("branch-cairo");

    const session = await cairoTerm.client.invoke("auth:get-session", []);
    expect(session.effectiveBranchId).toBe("branch-cairo");
    expect(session.user.branchId).toBe("branch-cairo");

    // Owner on Cairo-pinned terminal CANNOT sell from branch-alex
    await expect(
      cairoTerm.client.invoke("sales:create", [
        { operationId: "op-cross-branch", productId: "prod-alex-belt", quantity: 1, branchId: "branch-alex", unitPrice: 300 },
      ]),
    ).rejects.toThrow("branch_access_denied");

    // Owner on Cairo-pinned terminal CAN sell from branch-cairo
    const okSale = await cairoTerm.client.invoke("sales:create", [
      { operationId: "op-same-branch", productId: "prod-oil-filter", quantity: 1, branchId: "branch-cairo", unitPrice: 125 },
    ]);
    expect(okSale.ok).toBe(true);
  });

  it("keeps devices paired after a host restart and clears every host session", async () => {
    const { host, started, pairClient } = await createRealSqlLanHarness();
    const streaming = await pairClient({ label: "streaming" });
    const rpcOnly = await pairClient({ label: "rpc only" });
    const login = [{ username: "owner", password: "Pass!1234" }];
    await streaming.client.invoke("auth:login", login);
    await rpcOnly.client.invoke("auth:login", login);
    streaming.client.connectEvents();
    await expect.poll(() => host.getStatus().onlineCount).toBe(1);

    await host.stop();
    expect(streaming.getRevokedCount()).toBe(0);
    expect(host.listTerminals().every((terminal: { revokedAt: string | null }) => !terminal.revokedAt)).toBe(true);
    await host.start({ port: started.port, bindAddress: "127.0.0.1" });
    await expect(rpcOnly.client.invoke("storage:get-batch")).rejects.toThrow("not_authenticated");
    await expect.poll(() => host.getStatus().onlineCount, { timeout: 5000 }).toBe(1);
    await expect.poll(() => streaming.revisions).toHaveLength(1);
    expect(streaming.revisions[0]).toMatchObject({ type: "resync" });
    expect((await streaming.client.invoke("auth:login", login)).ok).toBe(true);
  });

  it("Gate 7: broadcasts live SSE revision events to other connected terminals on mutation & encrypts saved config", async () => {
    const { dir, pairClient } = await createRealSqlLanHarness();
    const termA = await pairClient({ label: "شاشة المراقبة A" });
    const termB = await pairClient({ label: "كاشير البيع B" });

    termA.client.connectEvents();
    await new Promise((r) => setTimeout(r, 100));

    await termB.client.invoke("auth:login", [{ username: "owner", password: "Pass!1234" }]);
    const sale = await termB.client.invoke("sales:create", [
      { operationId: "op-sse-001", productId: "prod-oil-filter", quantity: 1, branchId: "branch-cairo", unitPrice: 125 },
    ]);
    expect(sale.ok).toBe(true);

    await new Promise((r) => setTimeout(r, 120));
    expect(termA.revisions.length).toBeGreaterThanOrEqual(1);
    expect(termA.revisions[0].channel).toBe("sales:create");
    expect(termA.revisions[0].sourceTerminalId).toBe(termB.paired.terminalId);

    // Config save/load with safeStorage encryption round-trip
    const cfgPath = path.join(dir, "lan-config.json");
    const mockSafe = {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(`sealed:${s}`, "utf8"),
      decryptString: (b: Buffer) => b.toString("utf8").replace(/^sealed:/, ""),
    };
    const missingEncryption = { ...mockSafe, isEncryptionAvailable: () => false };
    expect(() => saveLanConfig(cfgPath, { mode: "client", client: termA.paired }, missingEncryption))
      .toThrow("lan_safe_storage_unavailable");
    expect(fs.existsSync(cfgPath)).toBe(false);
    saveLanConfig(cfgPath, { mode: "client", client: termA.paired }, mockSafe);
    const rawText = fs.readFileSync(cfgPath, "utf8");
    expect(rawText).not.toContain(termA.paired.terminalSecret);
    const loaded = loadLanConfig(cfgPath, mockSafe);
    expect(loaded.client.terminalSecret).toBe(termA.paired.terminalSecret);
  });
});
