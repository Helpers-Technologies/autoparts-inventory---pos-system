import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { branchStorageView, rebaseBranchStorage } = require("../../../electron/branch-storage.cjs");
const { PREFIX, readCollection, authorizeStorageBatch } = require("../../../electron/storage-mutation-policy.cjs");
const user = { id: "cashier", role: "employee", branchId: "other", permissions: {
  cashbox: { add: true }, returns: { add: true },
} };
const date = "2026-11-29";
const prefix = PREFIX as string;
const cash = (id: string, extra = {}) => ({ id, type: "manual-add", amount: 1, date, ...extra });
const rowKey = (name: string, suffix = "") => prefix + name + suffix;
type Rows = Record<string, string>;
const writeChunks = (name: string, rows: unknown[], result: Rows) => {
  const chunks = Math.ceil(rows.length / 500);
  result[rowKey(name)] = JSON.stringify("__partflow_chunked__");
  result[rowKey(name, "#meta")] = JSON.stringify({ chunks, size: 500, total: rows.length });
  for (let index = 0; index < chunks; index++) {
    result[rowKey(name, "#" + String(index).padStart(4, "0"))] = JSON.stringify(rows.slice(index * 500, (index + 1) * 500));
  }
};

function reader(entries: Record<string, unknown> = {}) {
  const rows: Rows = {};
  for (const [name, value] of Object.entries(entries)) rows[rowKey(name)] = JSON.stringify(value);
  return (key: string) => rows[key] ?? null;
}

describe("branch financial storage views", () => {
  it("attributes historical cash and returns without disclosing records of an unknown or different branch", () => {
    const read = reader({
      salesInvoices: [{ id: "other-invoice", branchId: "other" }, { id: "foreign-invoice", branchId: "main" }],
      purchaseInvoices: [{ id: "other-invoice", branchId: "main" }],
      shifts: [{ id: "other-shift", branchId: "other", cashierId: user.id }, { id: "main-shift", branchId: "main" }],
      salesReturns: [{ id: "other-return", originalInvoiceId: "other-invoice" },
        { id: "foreign-return", originalInvoiceId: "foreign-invoice", branchId: "other" }],
      cashEntries: [
        cash("shift-attributed", { shiftId: "other-shift", referenceId: "foreign-invoice" }),
        cash("return-attributed", { referenceId: "other-return" }),
        cash("dedicated-branch", { branchId: "other" }),
        cash("ambiguous", { referenceId: "other-invoice", branchId: "other" }),
        cash("unassigned"), cash("foreign", { shiftId: "main-shift" }),
      ],
    });
    const view = branchStorageView(user, read);
    const ids = (name: string) => readCollection(name, (key: string) => view.rows(name)[key]).map((row: { id: string }) => row.id);
    expect(ids("cashEntries")).toEqual(["shift-attributed", "return-attributed", "dedicated-branch"]);
    expect(ids("salesReturns")).toEqual(["other-return"]);
    expect(ids("shifts")).toEqual(["other-shift"]);
    expect(branchStorageView({ ...user, role: "owner" }, read)).toBeNull();
  });

  it("rebases a partial scoped chunk and leaves the interleaved foreign rows intact", () => {
    const own = Array.from({ length: 501 }, (_, index) => cash("own-" + index, { branchId: "other" }));
    const foreign = [cash("foreign-0", { branchId: "main" }), cash("foreign-1", { branchId: "main" })];
    const read = reader({ cashEntries: [...own.slice(0, 400), foreign[0], ...own.slice(400), foreign[1]] });
    const extra = cash("own-new", { branchId: "other" });
    const requested = {
      [rowKey("cashEntries", "#0001")]: JSON.stringify([own[500], extra]),
      [rowKey("cashEntries", "#meta")]: JSON.stringify({ chunks: 2, total: 502, size: 500 }),
    };
    const rebased = rebaseBranchStorage(requested, user, read, writeChunks);
    const allowed = authorizeStorageBatch(rebased, { user, read });
    const canonical = readCollection("cashEntries", (key: string) => allowed[key] ?? read(key));
    expect(canonical).toEqual([...own.slice(0, 400), foreign[0], ...own.slice(400), foreign[1], extra]);
    expect(() => rebaseBranchStorage({
      ...requested,
      [rowKey("cashEntries", "#0001")]: JSON.stringify([own[500], cash("foreign-0", { branchId: "other" })]),
    }, user, read, writeChunks)).toThrow("branch_access_denied");
  });

  it("checks cash against a return written in the same batch and rejects a foreign shift", () => {
    const read = reader({ salesInvoices: [{ id: "sale", branchId: "other" }],
      shifts: [{ id: "foreign-shift", cashierId: "someone", branchId: "main" }],
    });
    const refund = { id: "return", originalInvoiceId: "sale", total: 10, date, lines: [] };
    const payment = cash("refund", { amount: -10, type: "refund", referenceId: refund.id });
    const requested = {
      [rowKey("salesReturns")]: JSON.stringify([refund]),
      [rowKey("cashEntries")]: JSON.stringify([payment]),
    };
    const rebased = rebaseBranchStorage(requested, user, read, writeChunks);
    expect(readCollection("cashEntries", (key: string) => rebased[key] ?? read(key))).toEqual([payment]);
    expect(() => rebaseBranchStorage({
      ...requested,
      [rowKey("cashEntries")]: JSON.stringify([{ ...payment, shiftId: "foreign-shift" }]),
    }, user, read, writeChunks)).toThrow();
  });

  it("prevents a branch-only ledger from authorizing a company payroll payout", () => {
    const proposed = cash("payout", {
      type: "manual-remove", amount: -10, branchId: "other", referenceId: "payroll:user:cashier:2026-11",
    });
    expect(() => rebaseBranchStorage({ [rowKey("cashEntries")]: JSON.stringify([proposed]) }, user, reader(), writeChunks))
      .toThrow("branch_payroll_not_authorized");
  });

  it("identifies allocations by branch and product and rejects a mismatched movement reference", () => {
    const actor = { ...user, permissions: { inventory: { adjust: true } } };
    const foreign = { branchId: "main", productId: "p1", quantity: 12 };
    const local = { branchId: "other", productId: "p1", quantity: 3, looseQuantity: 1 };
    const read = reader({ branchStocks: [foreign, local], salesInvoices: [{ id: "main-sale", branchId: "main" }] });
    const next = { ...local, looseQuantity: 2 };
    const entries = rebaseBranchStorage({ [rowKey("branchStocks")]: JSON.stringify([next]) }, actor, read, writeChunks);
    const allowed = authorizeStorageBatch(entries, { user: actor, read });
    expect(readCollection("branchStocks", (key: string) => allowed[key] ?? read(key))).toEqual([foreign, next]);
    const misattributed = { id: "mov", referenceType: "sale", referenceId: "main-sale",
      type: "sale", productId: "p1", quantity: -1, date, branchId: "other" };
    expect(() => rebaseBranchStorage({ [rowKey("stockMovements")]: JSON.stringify([misattributed]) }, actor, read, writeChunks))
      .toThrow("branch_access_denied");
  });

  it("translates a retail stock change from the branch view without replacing shared stock", () => {
    const actor = { ...user, permissions: { products: { edit: true }, inventory: { adjust: true } } };
    const product = { id: "p1", name: "Shared item", quantity: 10, looseQuantity: 1, piecesPerUnit: 4 };
    const foreign = { branchId: "main", productId: "p1", quantity: 8 };
    const local = { branchId: "other", productId: "p1", quantity: 2, looseQuantity: 1 };
    const read = reader({ products: [product], branchStocks: [foreign, local] });
    const scope = branchStorageView(actor, read);
    const visible = scope.product(product);
    expect(visible).toMatchObject({ quantity: 2, looseQuantity: 1 });
    const revised = { ...visible, name: "New name" };
    const metadata = rebaseBranchStorage({ [rowKey("products", "#0000")]: JSON.stringify([revised]) }, actor, read, writeChunks);
    expect(readCollection("products", (key: string) => metadata[key] ?? read(key))).toEqual([{ ...product, name: "New name" }]);
    const proposed = { [rowKey("products", "#0000")]: JSON.stringify([{ ...revised, quantity: 3, looseQuantity: 0 }]) };
    expect(() => rebaseBranchStorage(proposed, actor, read, writeChunks)).toThrow("branch_stock_allocation_required");
    const next = { ...local, quantity: 3, looseQuantity: 0 };
    const rebased = rebaseBranchStorage({ ...proposed, [rowKey("branchStocks", "#0000")]: JSON.stringify([next]) }, actor, read, writeChunks);
    const allowed = authorizeStorageBatch(rebased, { user: actor, read });
    const persisted = (key: string) => allowed[key] ?? read(key);
    expect(readCollection("products", persisted)).toEqual([{ ...product, name: "New name", quantity: 11, looseQuantity: 0 }]);
    expect(readCollection("branchStocks", persisted)).toEqual([foreign, next]);
  });

  it("places opening stock for new products in the creator's branch", () => {
    const actor = { ...user, permissions: { products: { add: true } } };
    const previous = { id: "old", quantity: 10 };
    const foreign = { branchId: "main", productId: previous.id, quantity: 10 };
    const read = reader({ products: [previous], branchStocks: [foreign] });
    const created = { id: "new", quantity: 2, piecesPerUnit: 4, looseQuantity: 1 };
    const rebased = rebaseBranchStorage({ [rowKey("products")]: JSON.stringify([{ ...previous, quantity: 0 }, created]) }, actor, read, writeChunks);
    const allowed = authorizeStorageBatch(rebased, { user: actor, read });
    const persisted = (key: string) => allowed[key] ?? read(key);
    expect(readCollection("products", persisted)).toEqual([previous, created]);
    expect(readCollection("branchStocks", persisted)).toEqual([foreign, { branchId: "other", productId: created.id, quantity: 2, looseQuantity: 1 }]);
  });
});
