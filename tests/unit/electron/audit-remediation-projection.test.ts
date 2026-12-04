import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

function runInElectronNode(body: string) {
  const repo = process.cwd();
  const electron = path.join(repo, "node_modules", ".bin", process.platform === "win32" ? "electron.cmd" : "electron");
  const script = `
    "use strict";
    const assert = require("node:assert/strict");
    const Database = require("better-sqlite3-multiple-ciphers");
    const projection = require("./electron/query-projection.cjs");
    const { calculateSalesTotals, salesReturnVatAmounts } = require("./electron/sales-totals.cjs");
    const PREFIX = "autoparts_inventory_v1::";
    function createDb() {
      const db = new Database(":memory:");
      db.exec("CREATE TABLE kv_store(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL)");
      return db;
    }
    function seed(db, collections, stamp = "2026-10-15T10:00:00Z") {
      const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
      for (const [key, value] of Object.entries(collections)) {
        put.run(PREFIX + key, JSON.stringify(value), stamp);
      }
      return put;
    }
    function writeSync(db, entries, stamp) {
      const put = db.prepare("INSERT INTO kv_store VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
      db.transaction(() => {
        const previous = projection.captureChangedEntities(db, entries);
        for (const [key, value] of Object.entries(entries)) put.run(key, value, stamp);
        projection.syncChangedEntities(db, entries, previous);
      })();
    }
    const result = (() => {
      ${body}
    })();
    console.log(JSON.stringify(result ?? { ok: true }));
  `;
  const output = execFileSync(
    electron,
    ["-e", "eval(Buffer.from(process.env.PF_PROJ_TEST,'base64').toString('utf8'))"],
    {
      cwd: repo,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", PF_PROJ_TEST: Buffer.from(script, "utf8").toString("base64") },
      encoding: "utf8",
      shell: process.platform === "win32",
      timeout: 30_000,
    },
  );
  return JSON.parse(output.trim());
}

describe("Audit remediation projection fixes", () => {
  it("P0-9: tracks discount_code_id and returns O(1) indexed discountCodeUsage excluding cancelled invoices", () => {
    const res = runInElectronNode(`
      const db = createDb();
      const sales = [
        { id: "s1", invoiceNumber: "INV-1", date: "2026-10-15", customerId: "c1", customerName: "A", discountCodeId: "CODE-A", total: 90, amountReceived: 90, remaining: 0, lines: [] },
        { id: "s2", invoiceNumber: "INV-2", date: "2026-10-15", customerId: "c1", customerName: "A", discountCodeId: "CODE-A", total: 90, amountReceived: 90, remaining: 0, lines: [] },
        { id: "s3", invoiceNumber: "INV-3", date: "2026-10-15", customerId: "c2", customerName: "B", discountCodeId: "CODE-A", total: 90, amountReceived: 90, remaining: 0, lines: [] },
        { id: "s4", invoiceNumber: "INV-4", date: "2026-10-15", customerId: "c1", customerName: "A", discountCodeId: "CODE-A", cancelled: true, total: 90, amountReceived: 0, remaining: 0, lines: [] },
        { id: "s5", invoiceNumber: "INV-5", date: "2026-10-15", customerId: "c1", customerName: "A", discountCodeId: "CODE-B", total: 80, amountReceived: 80, remaining: 0, lines: [] },
        { id: "s6", invoiceNumber: "INV-6", date: "2026-10-15", customerId: "", customerName: "Walk-in", discountCodeId: "CODE-A", total: 50, amountReceived: 50, remaining: 0, lines: [] },
        { id: "s7", invoiceNumber: "INV-7", date: "2026-10-15", customerId: "c1", customerName: "A", total: 100, amountReceived: 100, remaining: 0, lines: [] },
      ];
      seed(db, { salesInvoices: sales });
      projection.runUpgrade(db);
      assert.equal(projection.VERSION, 13);

      assert.deepEqual(projection.discountCodeUsage(db, "CODE-A", "c1"), { totalUses: 4, customerUses: 2 });
      assert.deepEqual(projection.discountCodeUsage(db, "CODE-A", "c2"), { totalUses: 4, customerUses: 1 });
      assert.deepEqual(projection.discountCodeUsage(db, "CODE-A", "c3"), { totalUses: 4, customerUses: 0 });
      assert.deepEqual(projection.discountCodeUsage(db, "CODE-A", ""), { totalUses: 4, customerUses: 0 });
      assert.deepEqual(projection.discountCodeUsage(db, "CODE-B", "c1"), { totalUses: 1, customerUses: 1 });
      assert.deepEqual(projection.discountCodeUsage(db, "MISSING", "c1"), { totalUses: 0, customerUses: 0 });
      assert.deepEqual(projection.discountCodeUsage(db, "", "c1"), { totalUses: 0, customerUses: 0 });

      // Incremental cancel & append update usage counts without rebuild.
      const updated = sales.map((row) => row.id === "s2" ? { ...row, cancelled: true } : row)
        .concat([{ id: "s8", invoiceNumber: "INV-8", date: "2026-10-15", customerId: "c3", customerName: "C", discountCodeId: "CODE-A", total: 70, amountReceived: 70, remaining: 0, lines: [] }]);
      writeSync(db, { [PREFIX + "salesInvoices"]: JSON.stringify(updated) }, "2026-10-15T11:00:00Z");
      assert.deepEqual(projection.discountCodeUsage(db, "CODE-A", "c1"), { totalUses: 4, customerUses: 1 });
      assert.deepEqual(projection.discountCodeUsage(db, "CODE-A", "c3"), { totalUses: 4, customerUses: 1 });

      // Query plan must use the partial covering index.
      const plan = projection.explain(
        db,
        "SELECT COUNT(*) totalUses, COALESCE(SUM(CASE WHEN ? <> '' AND party_id = ? THEN 1 ELSE 0 END), 0) customerUses FROM pf_query_records WHERE entity = 'salesInvoices' AND cancelled = 0 AND discount_code_id <> '' AND discount_code_id = ?",
        ["c1", "c1", "CODE-A"]
      );
      const planText = plan.map((row) => row.detail).join(" ");
      assert.match(planText, /idx_pf_records_discount_code/);

      // Interrupted v12 database without discount_code_id column upgrades cleanly.
      db.exec("DROP INDEX idx_pf_records_discount_code; ALTER TABLE pf_query_records DROP COLUMN discount_code_id; DELETE FROM pf_query_projection_meta; DELETE FROM pf_projection_completion;");
      assert.equal(projection.runUpgrade(db).state, "COMPLETE");
      assert.deepEqual(projection.discountCodeUsage(db, "CODE-A", "c1"), { totalUses: 4, customerUses: 1 });

      const integrity = db.pragma("integrity_check", { simple: true });
      db.close();
      return { ok: true, integrity, planText };
    `);
    expect(res.ok).toBe(true);
    expect(res.integrity).toBe("ok");
    expect(res.planText).toContain("idx_pf_records_discount_code");
  });

  it("P1-7: excludes VAT from gross profit and eliminates phantom loss on exclusive-VAT returns", () => {
    const res = runInElectronNode(`
      const db = createDb();
      const date = "2026-10-15";
      const reportNow = new Date(date + "T12:00:00");
      const allPerms = { sales: true, purchases: true, cash: true, customers: true, suppliers: true, inventory: true };

      // 1) Exclusive VAT (14%), with invoice discount (20) and shipping (10).
      const exclLine = { id: "l-excl", productId: "p1", productName: "Filter", quantity: 2, price: 100, subtotal: 200, costPrice: 60 };
      const exclTotals = calculateSalesTotals([exclLine], 20, 10, { mode: "exclusive", rate: 14 });
      const exclInvoice = {
        id: "inv-excl", invoiceNumber: "S-EX", date, branchId: "b1", customerId: "c1", customerName: "Customer",
        total: exclTotals.invoiceNet, discount: 20, shippingFee: 10, vat: exclTotals.vat,
        amountReceived: exclTotals.invoiceNet, remaining: 0, lines: [exclLine],
      };

      seed(db, {
        products: [{ id: "p1", name: "Filter", quantity: 10, avgCost: 60 }],
        salesInvoices: [exclInvoice],
        salesReturns: [],
        settings: { openingBalance: 0 },
      });
      projection.runUpgrade(db);

      // Merchandise net revenue = 180 (200 - 20 discount, excluding VAT and 10 shipping); COGS = 120 => profit = 60.
      assert.equal(projection.dashboard(db, allPerms, reportNow).stats.grossProfitMonth, 60);
      assert.equal(projection.dashboard(db, { ...allPerms, branchId: "b1" }, reportNow).stats.grossProfitMonth, 60);

      // Full return of exclusive-VAT invoice (both with explicit costPrice and with undefined costPrice fallback).
      const exclRetVat = salesReturnVatAmounts(exclTotals.vat.lines[0], exclLine, 2, 0);
      const exclReturn = {
        id: "ret-excl", returnNumber: "R-EX", date, originalInvoiceId: "inv-excl", customerId: "c1", customerName: "Customer",
        total: exclRetVat.subtotal, vatAmount: exclRetVat.vatAmount,
        lines: [{ id: "rl-excl", sourceLineId: "l-excl", productId: "p1", productName: "Filter", quantity: 2, price: 100, subtotal: exclRetVat.subtotal, vatAmount: exclRetVat.vatAmount, costPrice: undefined }],
      };
      writeSync(db, { [PREFIX + "salesReturns"]: JSON.stringify([exclReturn]) }, "2026-10-15T11:00:00Z");

      // Net gross profit must be exact 0 (NOT -vatAmount = -25.2!).
      assert.equal(projection.dashboard(db, allPerms, reportNow).stats.grossProfitMonth, 0);
      assert.equal(projection.dashboard(db, { ...allPerms, branchId: "b1" }, reportNow).stats.grossProfitMonth, 0);

      // 2) Inclusive VAT (14%): price 114 * 2 = 228 gross => taxableBase 200, VAT 28; COGS = 120 => profit = 80 (not 108).
      const inclLine = { id: "l-incl", productId: "p1", productName: "Filter", quantity: 2, price: 114, subtotal: 228, costPrice: 60 };
      const inclTotals = calculateSalesTotals([inclLine], 0, 0, { mode: "inclusive", rate: 14 });
      const inclInvoice = {
        id: "inv-incl", invoiceNumber: "S-IN", date, branchId: "b1", customerId: "c1", customerName: "Customer",
        total: inclTotals.invoiceNet, discount: 0, shippingFee: 0, vat: inclTotals.vat,
        amountReceived: inclTotals.invoiceNet, remaining: 0, lines: [inclLine],
      };
      writeSync(db, { [PREFIX + "salesInvoices"]: JSON.stringify([exclInvoice, inclInvoice]) }, "2026-10-15T12:00:00Z");

      assert.equal(projection.dashboard(db, allPerms, reportNow).stats.grossProfitMonth, 80);
      assert.equal(projection.dashboard(db, { ...allPerms, branchId: "b1" }, reportNow).stats.grossProfitMonth, 80);

      // Partial return of 1 unit from inclusive-VAT invoice => remaining profit = 40.
      const inclRetVat = salesReturnVatAmounts(inclTotals.vat.lines[0], inclLine, 1, 0);
      const inclReturn = {
        id: "ret-incl", returnNumber: "R-IN", date, originalInvoiceId: "inv-incl", customerId: "c1", customerName: "Customer",
        total: inclRetVat.subtotal, vatAmount: inclRetVat.vatAmount,
        lines: [{ id: "rl-incl", sourceLineId: "l-incl", productId: "p1", productName: "Filter", quantity: 1, price: 114, subtotal: inclRetVat.subtotal, vatAmount: inclRetVat.vatAmount, costPrice: 60 }],
      };
      writeSync(db, { [PREFIX + "salesReturns"]: JSON.stringify([exclReturn, inclReturn]) }, "2026-10-15T13:00:00Z");

      assert.equal(projection.dashboard(db, allPerms, reportNow).stats.grossProfitMonth, 40);
      assert.equal(projection.dashboard(db, { ...allPerms, branchId: "b1" }, reportNow).stats.grossProfitMonth, 40);

      db.close();
      return { ok: true };
    `);
    expect(res.ok).toBe(true);
  });

  it("P1-12: gates dashboard metrics by permissions, includes looseQuantity in owner deadStockValue, and aligns cashBalance & drawerCashBalance", () => {
    const res = runInElectronNode(`
      const db = createDb();
      const date = "2026-10-15";
      const reportNow = new Date(date + "T12:00:00");
      seed(db, {
        products: [
          { id: "p-sold", name: "Sold Part", quantity: 5, avgCost: 50 },
          { id: "p-loose", name: "Loose Box Part", quantity: 2, looseQuantity: 3, piecesPerUnit: 4, avgCost: 100 },
          { id: "p-only-loose", name: "Only Loose Pieces", quantity: 0, looseQuantity: 2, piecesPerUnit: 4, purchasePrice: 40 },
          { id: "p-archived", name: "Archived Part", archived: true, quantity: 10, avgCost: 999 },
        ],
        branchStocks: [
          { branchId: "b1", productId: "p-loose", quantity: 1, looseQuantity: 2 },
        ],
        salesInvoices: [
          {
            id: "s-overdue", invoiceNumber: "INV-1", date, branchId: "b1", customerId: "c1", customerName: "Ali",
            paymentDueDate: "2026-10-01", total: 200, amountReceived: 50, remaining: 150, status: "partial",
            lines: [{ id: "l1", productId: "p-sold", productName: "Sold Part", quantity: 2, price: 100, subtotal: 200, costPrice: 50 }],
          },
        ],
        cashEntries: [
          { id: "ce1", date, referenceId: "s-overdue", paymentMethod: "cash", amount: 50 },
          { id: "ce2", date, referenceId: "s-overdue", paymentMethod: "card", amount: 200 },
          { id: "ce3", date, branchId: "b1", amount: 25 },
          { id: "ce4", date, branchId: "b2", paymentMethod: "cash", amount: 10 },
        ],
        settings: { openingBalance: 100 },
      });
      projection.runUpgrade(db);

      // Full owner permissions.
      const full = projection.dashboard(db, { sales: true, purchases: true, cash: true, customers: true, suppliers: true, inventory: true }, reportNow);
      assert.equal(full.accounts.count, 1);
      assert.equal(full.accounts.total, 150);
      assert.equal(full.accounts.overdueCount, 1);
      assert.equal(full.accounts.overdue.length, 1);
      assert.equal(full.topSellingProducts.length, 1);
      // Owner deadStockValue = (2 + 3/4)*100 + (0 + 2/4)*40 = 275 + 20 = 295.
      assert.equal(full.stats.deadStockValue, 295);
      assert.deepEqual(full.topProductsByStock, [
        { name: "Loose Box Part", qty: 275 },
        { name: "Only Loose Pieces", qty: 20 },
      ]);
      // Owner cashBalance = 100 + 50 + 200 + 25 + 10 = 385; drawerCashBalance = 100 + 50 + 25 + 10 = 185.
      assert.equal(full.stats.cashBalance, 385);
      assert.equal(full.stats.cashBalanceExact, "385");
      assert.equal(full.stats.drawerCashBalance, 185);
      assert.equal(full.stats.drawerCashBalanceExact, "185");

      // Inventory-only user must NOT receive accounts, topSellingProducts, or cash balances.
      const invOnly = projection.dashboard(db, { inventory: true }, reportNow);
      assert.deepEqual(invOnly.accounts, { total: 0, count: 0, overdueCount: 0, overdueTotal: 0, overdue: [] });
      assert.deepEqual(invOnly.topSellingProducts, []);
      assert.equal(invOnly.stats.deadStockValue, 295);
      assert.equal(invOnly.topProductsByStock.length, 2);
      assert.equal(invOnly.stats.cashBalance, 0);
      assert.equal(invOnly.stats.drawerCashBalance, 0);

      // Sales-only user must NOT receive deadStockValue or topProductsByStock; cache key must separate inventory=false vs inventory=true.
      const salesOnly = projection.dashboard(db, { sales: true }, reportNow);
      assert.equal(salesOnly.accounts.overdueCount, 1);
      assert.equal(salesOnly.topSellingProducts.length, 1);
      assert.equal(salesOnly.stats.deadStockValue, 0);
      assert.deepEqual(salesOnly.topProductsByStock, []);
      const salesAndInv = projection.dashboard(db, { sales: true, inventory: true }, reportNow);
      assert.equal(salesAndInv.stats.deadStockValue, 295);

      // Cash-only user gets both cashBalance and drawerCashBalance, but zero accounts/deadStock/topSelling.
      const cashOnly = projection.dashboard(db, { cash: true }, reportNow);
      assert.equal(cashOnly.stats.cashBalance, 385);
      assert.equal(cashOnly.stats.drawerCashBalance, 185);
      assert.deepEqual(cashOnly.accounts, { total: 0, count: 0, overdueCount: 0, overdueTotal: 0, overdue: [] });
      assert.equal(cashOnly.stats.deadStockValue, 0);
      assert.deepEqual(cashOnly.topProductsByStock, []);
      assert.deepEqual(cashOnly.topSellingProducts, []);

      // Incremental cash entry sync updates both cashBalance and drawerCashBalance.
      writeSync(db, {
        [PREFIX + "cashEntries"]: JSON.stringify([
          { id: "ce1", date, referenceId: "s-overdue", paymentMethod: "cash", amount: 50 },
          { id: "ce2", date, referenceId: "s-overdue", paymentMethod: "card", amount: 200 },
          { id: "ce3", date, branchId: "b1", amount: 25 },
          { id: "ce4", date, branchId: "b2", paymentMethod: "cash", amount: 10 },
          { id: "ce5", date, branchId: "b1", paymentMethod: "instapay", amount: 60 },
          { id: "ce6", date, branchId: "b1", paymentMethod: "cash", amount: 15 },
        ]),
      }, "2026-10-15T13:00:00Z");
      const afterCashEdit = projection.dashboard(db, { cash: true }, reportNow);
      assert.equal(afterCashEdit.stats.cashBalance, 460);
      assert.equal(afterCashEdit.stats.drawerCashBalance, 200);

      // Branch dashboard returns identical cashBalance (all methods) & drawerCashBalance (physical cash only) definitions.
      const branchCash = projection.dashboard(db, { branchId: "b1", cash: true, inventory: true }, reportNow);
      assert.equal(branchCash.stats.cashBalance, 350); // 50 + 200 + 25 + 60 + 15
      assert.equal(branchCash.stats.cashBalanceExact, "350");
      assert.equal(branchCash.stats.drawerCashBalance, 90); // 50 + 25 + 15
      assert.equal(branchCash.stats.drawerCashBalanceExact, "90");
      assert.equal(branchCash.stats.deadStockValue, 150); // (1 + 2/4) * 100

      // Branch without cash permission returns 0 for both cash balances.
      const branchNoCash = projection.dashboard(db, { branchId: "b1", sales: true }, reportNow);
      assert.equal(branchNoCash.stats.cashBalance, 0);
      assert.equal(branchNoCash.stats.drawerCashBalance, 0);

      db.close();
      return { ok: true };
    `);
    expect(res.ok).toBe(true);
  });

  it("P2-6: creates branch_id & discount_code_id indexes and caches branchDashboard with exact invalidation", () => {
    const res = runInElectronNode(`
      const db = createDb();
      const date = "2026-10-15";
      const reportNow = new Date(date + "T12:00:00");
      const put = seed(db, {
        products: [{ id: "p1", name: "Spark Plug", quantity: 10, piecesPerUnit: 4, avgCost: 20 }],
        branchStocks: [{ branchId: "b1", productId: "p1", quantity: 3, looseQuantity: 0 }],
        salesInvoices: [
          { id: "s1", invoiceNumber: "INV-1", date, branchId: "b1", customerId: "c1", customerName: "Ali", total: 100, amountReceived: 100, remaining: 0, lines: [] },
        ],
        cashEntries: [{ id: "ce1", date, referenceId: "s1", paymentMethod: "cash", amount: 100 }],
        shifts: [{ id: "sh1", branchId: "b1" }],
      });
      projection.runUpgrade(db);

      const indexes = new Set(
        db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map((row) => row.name)
      );
      assert.ok(indexes.has("idx_pf_records_discount_code"), "missing idx_pf_records_discount_code");
      assert.ok(indexes.has("idx_pf_records_entity_branch_date"), "missing idx_pf_records_entity_branch_date");
      assert.ok(indexes.has("idx_pf_stock_branch_date"), "missing idx_pf_stock_branch_date");

      // Branch query uses idx_pf_records_entity_branch_date.
      const branchPlan = projection.explain(
        db,
        "SELECT * FROM pf_query_records WHERE entity='salesInvoices' AND branch_id='b1' ORDER BY date DESC, id DESC LIMIT 30"
      ).map((row) => row.detail).join(" ");
      assert.match(branchPlan, /idx_pf_records_entity_branch_date/);

      // Branch dashboard populates pf_dashboard_cache.
      const perms = { branchId: "b1", sales: true, cash: true, inventory: true };
      const first = projection.dashboard(db, perms, reportNow);
      assert.equal(first.stats.todaySales, 100);
      assert.equal(first.stats.deadStockValue, 60);
      const cachedRow = db.prepare("SELECT cache_key, result_json FROM pf_dashboard_cache WHERE cache_key LIKE 'branch:b1:%'").get();
      assert.ok(cachedRow, "expected branch dashboard entry in pf_dashboard_cache");

      // Second call hits cache and matches identically.
      const second = projection.dashboard(db, perms, reportNow);
      assert.deepEqual(second, first);

      // Direct kv_store mutation of branchStocks (even with identical updated_at) invalidates cache via token.
      put.run(PREFIX + "branchStocks", JSON.stringify([{ branchId: "b1", productId: "p1", quantity: 5, looseQuantity: 0 }]), "2026-10-15T10:00:00Z");
      const afterStockChange = projection.dashboard(db, perms, reportNow);
      assert.equal(afterStockChange.stats.deadStockValue, 100);

      // Incremental sales sync invalidates cache and reflects updated sales immediately.
      writeSync(db, {
        [PREFIX + "salesInvoices"]: JSON.stringify([
          { id: "s1", invoiceNumber: "INV-1", date, branchId: "b1", customerId: "c1", customerName: "Ali", total: 100, amountReceived: 100, remaining: 0, lines: [] },
          { id: "s2", invoiceNumber: "INV-2", date, branchId: "b1", customerId: "c1", customerName: "Ali", total: 50, amountReceived: 50, remaining: 0, lines: [] },
        ]),
      }, "2026-10-15T11:00:00Z");
      assert.equal(db.prepare("SELECT COUNT(*) count FROM pf_dashboard_cache").get().count, 0);
      const afterSalesSync = projection.dashboard(db, perms, reportNow);
      assert.equal(afterSalesSync.stats.todaySales, 150);

      // New calendar day misses cache.
      const nextDay = projection.dashboard(db, perms, new Date("2026-10-16T12:00:00"));
      assert.equal(nextDay.stats.todaySales, 0);

      db.close();
      return { ok: true, branchPlan };
    `);
    expect(res.ok).toBe(true);
    expect(res.branchPlan).toContain("idx_pf_records_entity_branch_date");
  });
});
