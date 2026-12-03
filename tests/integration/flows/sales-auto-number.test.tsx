// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AppProvider, useApp } from "../../../src/store/AppContext";
import { useCollectionHydration } from "../../../src/store/HydrationContext";
import { lsClearAll, lsSet } from "../../../src/lib/storage";
import { hashPassword } from "../../../src/lib/auth";
import { webcrypto } from "node:crypto";
import type { SalesInvoice } from "../../../src/types";

const wrapper = ({ children }: { children: ReactNode }) => <AppProvider>{children}</AppProvider>;
const input: Parameters<ReturnType<typeof useApp>["addSalesInvoice"]>[0] = {
  invoiceNumber: "تلقائي", date: "2026-10-04", customerId: "c1", customerName: "Amr",
  lines: [{ id: "line", productId: "p1", productName: "Filter", unit: "piece", quantity: 1, price: 10, subtotal: 10 }],
  total: 10, amountReceived: 10, paymentType: "cash", paymentMethod: "cash", priceType: "wholesale",
};
const committed = (number: string): SalesInvoice => ({ ...input, id: number, invoiceNumber: number, createdAt: "2026-10-04T10:00:00Z", status: "paid", remaining: 0 });

const password = "synthetic-numbering-owner";

beforeEach(async () => {
  delete window.desktopAPI;
  localStorage.clear();
  lsClearAll();
  if (!globalThis.crypto.subtle) Object.defineProperty(globalThis.crypto, "subtle", { value: webcrypto.subtle });
  lsSet("users", [{
    id: "numbering-owner", name: "Owner", username: "numbering-owner", role: "owner",
    passwordHash: await hashPassword(password), permissions: {}, createdAt: "2026-10-04",
  }]);
});

async function loginOwner(app: ReturnType<typeof useApp>) {
  await act(async () => { expect((await app.login("numbering-owner", password)).ok).toBe(true); });
}
afterEach(() => { delete window.desktopAPI; cleanup(); });

it("keeps main-process numbering after the invoice list has been hydrated", async () => {
  const { result } = renderHook(() => ({ ...useApp(), ...useCollectionHydration() }), { wrapper });
  await loginOwner(result.current);
  expect(result.current.collectionState.salesInvoices).toBe("loaded");
  const create = vi.fn().mockResolvedValueOnce({ ok: true, invoice: committed("INV-1001") })
    .mockResolvedValueOnce({ ok: true, invoice: committed("INV-1002") });
  window.desktopAPI = { sales: { create }, storage: { setBatch: vi.fn().mockResolvedValue(true) } } as unknown as NonNullable<Window["desktopAPI"]>;
  const save = result.current.addSalesInvoice;
  await act(async () => { await save(input); });
  await act(async () => { await save(input); });
  expect(create).toHaveBeenCalledTimes(2);
  expect(result.current.salesInvoices.map(invoice => invoice.invoiceNumber)).toEqual(["INV-1002", "INV-1001"]);
  expect(result.current.salesInvoices.every(invoice => invoice.invoiceNumber !== "تلقائي")).toBe(true);
});

it("leaves state unchanged on a failed commit and can retry through main", async () => {
  const { result } = renderHook(() => useApp(), { wrapper });
  await loginOwner(result.current);
  const before = result.current.salesInvoices;
  const create = vi.fn().mockResolvedValueOnce({ ok: false, error: "failed_commit" })
    .mockResolvedValueOnce({ ok: true, invoice: committed("INV-1001") });
  window.desktopAPI = { sales: { create }, storage: { setBatch: vi.fn().mockResolvedValue(true) } } as unknown as NonNullable<Window["desktopAPI"]>;
  await act(async () => { await expect(result.current.addSalesInvoice(input)).rejects.toThrow("failed_commit"); });
  expect(result.current.salesInvoices).toBe(before);
  await act(async () => { await result.current.addSalesInvoice(input); });
  expect(result.current.salesInvoices[0].invoiceNumber).toBe("INV-1001");
});

it("durably saves a new customer before the sale and stops if that write fails", async () => {
  const { result } = renderHook(() => useApp(), { wrapper });
  await loginOwner(result.current);
  let customerId = "";
  act(() => { customerId = result.current.addCustomer({ name: "New customer", phone: "01009092374" }).id; });
  const create = vi.fn().mockResolvedValue({ ok: true, invoice: committed("INV-1001") });
  const setBatch = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  window.desktopAPI = { sales: { create }, storage: { setBatch } } as unknown as NonNullable<Window["desktopAPI"]>;
  await act(async () => {
    await expect(result.current.addSalesInvoice({ ...input, customerId })).rejects.toThrow("pending_write_failed");
  });
  expect(create).not.toHaveBeenCalled();
  expect(Object.entries(setBatch.mock.calls[0][0] as Record<string, string>).some(([key, json]) => key.includes("customers#") && json.includes(customerId))).toBe(true);
  await act(async () => { await result.current.addSalesInvoice({ ...input, customerId }); });
  expect(create).toHaveBeenCalledTimes(1);
  expect(setBatch.mock.invocationCallOrder[1]).toBeLessThan(create.mock.invocationCallOrder[0]);
});
