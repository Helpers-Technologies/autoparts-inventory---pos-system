import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const policy = require("../../../electron/storage-mutation-policy.cjs");
const P = policy.PREFIX as string;

type User = { id: string; role: "owner" | "employee"; branchId?: string; permissions?: Record<string, Record<string, boolean>> };
const employee = (permissions: User["permissions"] = {}): User => ({ id: "employee-1", role: "employee", permissions });
const owner: User = { id: "owner-1", role: "owner" };
const store = (rows: Record<string, unknown> = {}) => {
  const data = new Map(Object.entries(rows).map(([key, value]) => [P + key, JSON.stringify(value)]));
  return { read: (key: string) => data.get(key) ?? null };
};
const authorize = (entries: Record<string, unknown>, user: User, rows: Record<string, unknown> = {}) =>
  policy.authorizeStorageBatch(
    Object.fromEntries(Object.entries(entries).map(([key, value]) => [P + key, JSON.stringify(value)])),
    { user, read: store(rows).read },
  );

const product = (quantity = 10) => ({ id: "p1", name: "Filter", quantity, looseQuantity: 0 });
const invoice = (id = "s1") => ({
  id, invoiceNumber: id, customerId: "c1", customerName: "Customer",
  date: "2026-09-26", total: 20, amountReceived: 20, remaining: 0,
  lines: [{ id: "l1", productId: "p1", productName: "Filter", quantity: 1, price: 20 }],
});

describe("renderer storage mutation policy", () => {
  it("binds raw invoice and linked return changes to the assigned branch", () => {
    const user = { ...employee({ salesInvoices: { edit: true }, returns: { add: true } }), branchId: "other" };
    const main = { ...invoice("main"), branchId: "main" };
    const other = { ...invoice("other"), branchId: "other" };
    const before = { salesInvoices: [main, other] };
    expect(() => authorize({ salesInvoices: [{ ...main, notes: "foreign" }, other] }, user, before)).toThrow("branch_access_denied");
    expect(authorize({ salesInvoices: [main, { ...other, notes: "own" }] }, user, before)[P + "salesInvoices"]).toBeTruthy();
    const refund = { id: "refund", originalInvoiceId: main.id, branchId: "other", lines: [], total: 0, date: "2026-09-26" };
    expect(() => authorize({ salesReturns: [refund] }, user, before)).toThrow("branch_access_denied");
  });

  it("keeps assigned shift supervisors inside their branch", () => {
    const user = { ...employee({ pos: { closeShift: true, supervisorOverride: true } }), branchId: "other" };
    const shift = { id: "shift", cashierId: "another-cashier", branchId: "main", status: "open",
      openedAt: "2026-09-26T08:00:00Z", openingCash: 100 };
    const close = { ...shift, status: "closed", closedAt: "2026-09-26T12:00:00Z", closingCashActual: 100 };
    expect(() => authorize({ shifts: [close] }, user, { shifts: [shift] })).toThrow("branch_access_denied");
    expect(authorize({ shifts: [close] }, owner, { shifts: [shift] })[P + "shifts"]).toBeTruthy();
  });
  it("rejects duplicate customer phones for owners and employees, including equivalent formats", () => {
    const existing = { id: "c1", name: "Amr", phone: "01009092374" };
    const duplicate = { id: "c2", name: "Eid", phone: "+20 1009092374" };
    for (const user of [owner, employee({ customers: { add: true } })]) {
      expect(() => authorize({ customers: [existing, duplicate] }, user, { customers: [existing] })).toThrow("مسجل بالفعل");
    }
  });

  it("checks customer phone conflicts across chunk boundaries", () => {
    const first = Array.from({ length: 500 }, (_, index) => ({ id: `c${index}`, ...(index === 0 ? { phone: "01009092374" } : {}) }));
    const entries = {
      [P + "customers"]: '"__partflow_chunked__"',
      [P + "customers#meta"]: '{"chunks":2,"size":500,"total":501}',
      [P + "customers#0000"]: JSON.stringify(first),
      [P + "customers#0001"]: JSON.stringify([{ id: "duplicate", phone: "٠١٠٠٩٠٩٢٣٧٤" }]),
    };
    expect(() => policy.authorizeStorageBatch(entries, { user: owner, read: () => null })).toThrow("مسجل بالفعل");
  });

  it("preserves unchanged historical duplicates while allowing their correction", () => {
    const before = [{ id: "c1", name: "Amr", phone: "01009092374" }, { id: "c2", name: "Eid", phone: "01009092374" }];
    expect(authorize({ customers: before }, owner, { customers: before })[P + "customers"]).toBeTruthy();
    expect(authorize({ customers: [before[0], { ...before[1], phone: "01111111111" }] }, owner, { customers: before })[P + "customers"]).toBeTruthy();
  });
  it("rejects unknown prefixed keys even for an authenticated owner", () => {
    expect(() => authorize({ arbitraryInjectedKey: { owned: true } }, owner)).toThrow("unknown_storage_key");
  });

  it("rejects a zero-permission employee instead of reporting a skipped write as success", () => {
    expect(() => authorize({ auditPermissionProbe: { owned: true } }, employee())).toThrow("unknown_storage_key");
    expect(() => authorize({ products: [product()] }, employee(), { products: [] })).toThrow("no_authorized_storage_changes");
  });

  it("allows a scoped product create and rejects delete without its distinct permission", () => {
    const addUser = employee({ products: { add: true } });
    expect(authorize({ products: [product()] }, addUser, { products: [] })[P + "products"]).toBeTruthy();
    expect(() => authorize({ products: [] }, addUser, { products: [product()] })).toThrow("permission_denied:products:delete");
  });

  it("does not let sales permission masquerade as an arbitrary inventory adjustment", () => {
    const salesUser = employee({ salesInvoices: { add: true } });
    expect(() => authorize({ products: [product(9)] }, salesUser, { products: [product(10)] })).toThrow("permission_denied:inventory:adjust");
  });

  it("allows a stock delta only when coupled to a permitted new sale", () => {
    const salesUser = employee({ salesInvoices: { add: true } });
    const result = authorize(
      { products: [product(9)], salesInvoices: [invoice()] },
      salesUser,
      { products: [product(10)], salesInvoices: [] },
    );
    expect(Object.keys(result).sort()).toEqual([P + "products", P + "salesInvoices"].sort());
  });

  it("permits deterministic legacy product normalization but no arbitrary field edit", () => {
    const before = { ...product(10), code: "1", barcode: " ABC ", sellingPrice: 100 };
    const normalized = { ...product(9), code: "1", barcode: " ABC ", partNumber: "ABC", oemNumbers: [], condition: "new", wholesalePrice: 100, retailPrice: 112 };
    const salesUser = employee({ salesInvoices: { add: true } });
    expect(authorize({ products: [normalized], salesInvoices: [invoice()] }, salesUser, { products: [before], salesInvoices: [] })[P + "products"]).toBeTruthy();
    expect(() => authorize({ products: [{ ...normalized, name: "Forged" }], salesInvoices: [invoice()] }, salesUser, { products: [before], salesInvoices: [] })).toThrow("permission_denied:products:edit");
  });

  it("keeps historical stock movements immutable", () => {
    const movement = { id: "m1", productId: "p1", productName: "Filter", type: "adjustment-in", quantity: 1, referenceType: "manual", date: "2026-09-26" };
    const user = employee({ inventory: { adjust: true } });
    expect(() => authorize({ stockMovements: [{ ...movement, quantity: 999 }] }, user, { stockMovements: [movement] })).toThrow("stock_movement_history_immutable");
  });

  it("scopes audit entries to the session identity and action permission", () => {
    const base = { id: "a1", action: "stock_adjusted", entityLabel: "Filter", timestamp: "2026-09-26T10:00:00Z", userId: "employee-1" };
    expect(() => authorize({ auditLogs: [base] }, employee(), { auditLogs: [] })).toThrow("audit_action_denied");
    expect(() => authorize({ auditLogs: [{ ...base, userId: "other" }] }, employee({ inventory: { adjust: true } }), { auditLogs: [] })).toThrow("audit_action_denied");
    expect(authorize({ auditLogs: [base] }, employee({ inventory: { adjust: true } }), { auditLogs: [] })[P + "auditLogs"]).toBeTruthy();
  });

  it("recognizes suppliers as a real collection and applies supplier permissions", () => {
    const supplier = { id: "sup1", name: "Supplier" };
    expect(authorize({ suppliers: [supplier] }, employee({ suppliers: { add: true } }), { suppliers: [] })[P + "suppliers"]).toBeTruthy();
    expect(() => authorize({ suppliers: [supplier] }, employee(), { suppliers: [] })).toThrow("no_authorized_storage_changes");
  });

  it("validates every row before an owner batch can commit", () => {
    expect(() => authorize({ products: [{ id: "p1", quantity: -1 }] }, owner, { products: [] })).toThrow("invalid_product_quantity");
  });

  it("treats the whats-new release marker as a string preference", () => {
    expect(authorize({ whatsNew_lastSeenVersion: "10.5.0" }, employee())[P + "whatsNew_lastSeenVersion"]).toBe(JSON.stringify("10.5.0"));
  });

  it("recognizes chunked branch-stock rows instead of reporting unknown_storage_key", () => {
    expect(policy.describeKey(P + "branchStocks#0001")).toEqual({ name: "branchStocks", suffix: "0001" });
    expect(policy.describeKey(P + "branchStocks#meta")).toEqual({ name: "branchStocks", suffix: "meta" });
  });
});
