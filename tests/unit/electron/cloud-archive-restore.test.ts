import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const policy = require("../../../electron/storage-mutation-policy.cjs");
const P = policy.PREFIX as string;
const owner = { id: "owner", role: "owner" };
const purchase = {
  id: "archived-purchase", date: "2026-10-01", total: 100, amountPaid: 20, remaining: 80,
  lines: [{ productId: "p1", quantity: 1, price: 100 }],
};
const { prepareCloudArchiveRestore, archiveRestoreErrorCode } = require("../../../electron/cloud-archive-restore.cjs");
const complete = (state: Record<string, string>) => ({
  [P + "settings"]: JSON.stringify({ companyName: "Shop", currency: "EGP", openingBalance: 0 }),
  [P + "users"]: JSON.stringify([owner]),
  [P + "products"]: "[]",
  ...state,
});
const prepare = (state: Record<string, string>, user = owner) => prepareCloudArchiveRestore(complete(state), { user });
const chunked = (name: string, rows: object[]) => ({
  [P + name]: '"__partflow_chunked__"',
  [P + name + "#meta"]: JSON.stringify({ chunks: Math.ceil(rows.length / 500), size: 500, total: rows.length }),
  ...(rows.length ? { [P + name + "#0000"]: JSON.stringify(rows) } : {}),
});

describe("cloud restore regression", () => {
  it("reproduces why a readable archive cannot use the everyday mutation path", () => {
    expect(() => policy.authorizeStorageBatch({ [P + "purchaseInvoices"]: JSON.stringify([purchase]) }, {
      user: owner, read: () => null,
    })).toThrow("purchase_requires_authoritative_command");
  });

  it("restores historical purchases while retaining the normal write restriction", () => {
    const { prepareCloudArchiveRestore } = require("../../../electron/cloud-archive-restore.cjs");
    const state = { [P + "purchaseInvoices"]: JSON.stringify([purchase]) };
    expect(prepare(state)).toEqual(complete(state));
  });

  it("validates chunked historical purchases independently of the local database", () => {
    const state = chunked("purchaseInvoices", [purchase]);
    expect(prepare(state)).toEqual(complete(state));
  });

  it("rejects employees, protected keys and unknown keys", () => {
    const state = { [P + "products"]: "[]" };
    expect(() => prepare(state, { id: "employee", role: "employee" })).toThrow("not_authorized");
    for (const key of ["__license_token", P + "auth", P + "arbitraryInjectedKey"]) {
      expect(() => prepare({ ...state, [key]: "{}" })).toThrow();
    }
  });

  it("refuses empty, malformed and incomplete snapshots before any writes", () => {
    expect(() => prepareCloudArchiveRestore({}, { user: owner })).toThrow("invalid_archive");
    expect(() => prepareCloudArchiveRestore({ [P + "products"]: "[]" }, { user: owner })).toThrow("incomplete_archive_collection");
    expect(() => prepare({ [P + "users"]: "[]" })).toThrow("owner_cannot_be_removed");
    expect(() => prepare({ [P + "products"]: "bad json" })).toThrow();
    const missing = chunked("purchaseInvoices", [purchase]);
    delete missing[P + "purchaseInvoices#0000"];
    expect(() => prepare(missing)).toThrow();
    expect(() => prepare({ [P + "products"]: '"__partflow_chunked__"' })).toThrow("incomplete_archive_collection");
    expect(() => prepare({ [P + "purchaseInvoices#meta"]: '{"chunks":0,"size":500,"total":0}' })).toThrow("incomplete_archive_collection");
  });

  it("rejects duplicate record identities and invalid money", () => {
    expect(() => prepare(chunked("purchaseInvoices", [purchase, purchase]))).toThrow("duplicate_record_identity");
    expect(() => prepare({ [P + "purchaseInvoices"]: JSON.stringify([{ ...purchase, total: -1 }]) })).toThrow();
  });

  it("validates branch stocks against archived products and branches", () => {
    const state = {
      [P + "products"]: JSON.stringify([{ id: "p1", quantity: 1 }]),
      [P + "branches"]: JSON.stringify([{ id: "archived-branch" }]),
      [P + "branchStocks"]: JSON.stringify([{ branchId: "archived-branch", productId: "p1", quantity: 1 }]),
    };
    expect(prepare(state)).toEqual(complete(state));
    expect(() => prepare({ ...state, [P + "products"]: "[]" })).toThrow("orphan_branch_stock_product");
  });

  it("restores operation receipts without enabling everyday renderer receipt writes", () => {
    const { receiptKey } = require("../../../electron/mobile-stock-transaction.cjs");
    const receipt = { clientOpId: "op1", productId: "p1", kind: "add", quantityMilli: 1000, result: { status: "accepted" }, processedAt: "2026-10-04T10:00:00Z" };
    const state = { [receiptKey("op1")]: JSON.stringify(receipt) };
    expect(prepare(state)).toEqual(complete(state));
    expect(() => policy.authorizeStorageBatch(state, { user: owner, read: () => null })).toThrow("unknown_storage_key");
    expect(() => prepare({ [receiptKey("other")]: JSON.stringify(receipt) })).toThrow("invalid_operation_receipt");
  });

  it("returns specific safe validation failures to the UI", () => {
    expect(archiveRestoreErrorCode(new Error("unknown_storage_key"))).toBe("archive_incompatible");
    expect(archiveRestoreErrorCode(new Error("incomplete_existing_collection"))).toBe("incomplete_archive");
    expect(archiveRestoreErrorCode(new Error("branch_activation_required"))).toBe("branch_activation_required");
    expect(archiveRestoreErrorCode(new Error("orphan_branch_stock_product:p1"))).toBe("invalid_archive");
  });
});
