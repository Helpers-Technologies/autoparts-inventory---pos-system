// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect } from "vitest";
import { it } from "vitest";
import type { ReactNode } from "react";
import { AppProvider, useApp } from "../../../src/store/AppContext";
import { lsClearAll } from "../../../src/lib/storage";
import type { InvoiceLine } from "../../../src/types";

const wrapper = ({ children }: { children: ReactNode }) => <AppProvider>{children}</AppProvider>;
beforeEach(() => { localStorage.clear(); lsClearAll(); });
afterEach(cleanup);
function fixture() {
  const hook = renderHook(useApp, { wrapper });
  let productId = "";
  act(() => {
    productId = hook.result.current.addProduct({ code: "F04", name: "Part", unit: "unit", category: "test", quantity: 10, purchasePrice: 50.04985044865404, retailPrice: 100, wholesalePrice: 100, minStock: 0, archived: false, hasExpiry: false }).id;
  });
  const line: InvoiceLine = { id: "source-line", productId, productName: "Part", unit: "unit", quantity: 2, price: 100, subtotal: 200 };
  return { ...hook, line, productId };
}

describe("remaining financial audit reproductions", () => {
  it("rejects changing settled cash to credit or adding a due date before any stock or cash mutation", async () => {
    const { result, line } = fixture();
    let invoiceId = "";
    await act(async () => { invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "PAID-TERMS", date: "2026-10-14", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 200, paymentType: "cash", priceType: "retail" })).id; });
    const invoice = result.current.salesInvoices.find((item) => item.id === invoiceId)!;
    const stock = result.current.products;
    const cash = result.current.cashEntries;
    act(() => {
      expect(() => result.current.updateSalesInvoice(invoiceId, { ...invoice, paymentType: "account", paymentDueDate: "2026-11-01" })).toThrow("مسددة كاش بالكامل");
      expect(() => result.current.updateSalesInvoice(invoiceId, { ...invoice, paymentDueDate: "2026-11-01" })).toThrow("مسددة كاش بالكامل");
    });
    expect(result.current.salesInvoices.find((item) => item.id === invoiceId)).toEqual(invoice);
    expect(result.current.products).toEqual(stock);
    expect(result.current.cashEntries).toEqual(cash);
    act(() => result.current.updateSalesInvoice(invoiceId, { ...invoice, notes: "ملاحظة بعد السداد" }));
    expect(result.current.salesInvoices.find((item) => item.id === invoiceId)?.notes).toBe("ملاحظة بعد السداد");
    expect(result.current.cashEntries).toEqual(cash);
  });
  it("uses the latest receipt when checking a payment-term edit in the same render", async () => {
    const { result, line } = fixture();
    let invoiceId = "";
    await act(async () => { invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "PAID-NOW", date: "2026-10-14", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 100, paymentType: "cash", priceType: "retail" })).id; });
    const invoice = result.current.salesInvoices.find((item) => item.id === invoiceId)!;
    await act(async () => {
      const receipt = result.current.recordSalesReceipt(invoiceId, 100);
      expect(() => result.current.updateSalesInvoice(invoiceId, { ...invoice, paymentType: "account", paymentDueDate: "2026-11-01" })).toThrow("linked_invoice_edit_locked:payment");
      await receipt;
    });
    expect(result.current.salesInvoices.find((item) => item.id === invoiceId)?.amountReceived).toBe(200);
  });
  it("cancels a sale once and retains a cash addition made in the same render", async () => {
    const { result, line, productId } = fixture();
    let invoiceId = "";
    await act(async () => { invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "CANCEL-BATCH", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 200, paymentType: "cash", priceType: "retail" })).id; });
    act(() => {
      result.current.addCashEntry({ type: "manual-add", amount: 10, description: "before cancellation", date: "2026-10-13" });
      result.current.cancelSalesInvoice(invoiceId, "cash");
      result.current.cancelSalesInvoice(invoiceId, "cash");
    });
    expect(result.current.cashEntries.filter((entry) => entry.referenceId === invoiceId && entry.amount < 0)).toHaveLength(1);
    expect(result.current.products.find((item) => item.id === productId)?.quantity).toBe(10);
    expect(result.current.currentCashBalance()).toBe(result.current.settings.openingBalance + 10);
  });
  it("deleting a sale before adding cash does not restore its deleted receipt", async () => {
    const { result, line } = fixture();
    let invoiceId = "";
    await act(async () => { invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "DELETE-BATCH", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 200, paymentType: "cash", priceType: "retail" })).id; });
    act(() => {
      expect(result.current.deleteSalesInvoice(invoiceId)).toBe(true);
      result.current.addCashEntry({ type: "manual-add", amount: 10, description: "next", date: "2026-10-13" });
    });
    expect(result.current.cashEntries.some((entry) => entry.referenceId === invoiceId)).toBe(false);
    expect(result.current.currentCashBalance()).toBe(result.current.settings.openingBalance + 10);
  });
  it("settles a supplier credit once when invoked twice before React renders", () => {
    const { result, line } = fixture();
    act(() => { result.current.addPurchaseInvoice({ invoiceNumber: "CREDIT", date: "2026-10-13", supplierId: "supplier", supplierName: "Supplier", lines: [line], total: 200, amountPaid: 300 }); });
    act(() => { result.current.addPurchaseInvoice({ invoiceNumber: "DEBT", date: "2026-10-13", supplierId: "supplier", supplierName: "Supplier", lines: [line], total: 200, amountPaid: 0 }); });
    act(() => {
      expect(result.current.settleSupplierDues("supplier")).toBe(100);
      expect(result.current.settleSupplierDues("supplier")).toBe(0);
    });
    expect(result.current.supplierBalance("supplier")).toBe(100);
    expect(result.current.supplierCredit("supplier")).toBe(0);
  });
  it("rejects a refund that overflows the cash aggregate before changing the invoice or stock", async () => {
    const { result, line } = fixture();
    const huge = { ...line, quantity: 1, price: 1e308, subtotal: 1e308 };
    let invoiceId = "";
    await act(async () => { invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "HUGE", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [huge], total: 1e308, amountReceived: 1e308, paymentType: "cash", priceType: "retail" })).id; });
    act(() => {
      result.current.addCashEntry({ type: "adjustment", amount: -1e308, description: "withdrawal 1", date: "2026-10-13" });
      result.current.addCashEntry({ type: "adjustment", amount: -1e308, description: "withdrawal 2", date: "2026-10-13" });
    });
    const snapshot = () => JSON.stringify({ products: result.current.products, returns: result.current.salesReturns, cash: result.current.cashEntries, invoices: result.current.salesInvoices });
    const before = snapshot();
    expect(() => act(() => {
      result.current.addSalesReturn({ date: "2026-10-13", customerId: "customer", customerName: "Customer", originalInvoiceId: invoiceId, originalInvoiceNumber: "HUGE", refundCash: true, total: 1e308, lines: [{ ...huge, sourceLineId: huge.id }] });
    })).toThrow(/overflow/);
    expect(snapshot()).toBe(before);
  });
  it("keeps a supplier payment when a return and cash addition follow in the same render", async () => {
    const { result, line } = fixture();
    let invoiceId = "";
    act(() => { invoiceId = result.current.addPurchaseInvoice({ invoiceNumber: "BATCH-P", date: "2026-10-13", supplierId: "supplier", supplierName: "Supplier", lines: [line], total: 200, amountPaid: 0 }).id; });
    await act(async () => {
      const receipt = result.current.recordPurchasePayment(invoiceId, 100, "cash");
      result.current.addPurchaseReturn({ date: "2026-10-13", supplierId: "supplier", supplierName: "Supplier", originalInvoiceId: invoiceId, originalInvoiceNumber: "BATCH-P", total: 100, lines: [{ ...line, sourceLineId: line.id, quantity: 1, subtotal: 100 }] });
      result.current.addCashEntry({ type: "manual-add", amount: 10, description: "next", date: "2026-10-13" });
      await receipt;
    });
    expect(result.current.purchaseInvoices.find((item) => item.id === invoiceId)).toMatchObject({ total: 100, amountPaid: 100, remaining: 0 });
    expect(result.current.cashEntries.filter((entry) => entry.referenceId === invoiceId).map((entry) => entry.amount)).toEqual([-100]);
    expect(result.current.currentCashBalance()).toBe(result.current.settings.openingBalance - 90);
  });
  it("keeps a refund when a cash movement follows it before React renders", async () => {
    const { result, line } = fixture();
    let invoiceId = "";
    await act(async () => {
      invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "BATCH", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 200, paymentType: "cash", priceType: "retail" })).id;
    });
    act(() => {
      result.current.addSalesReturn({ date: "2026-10-13", customerId: "customer", customerName: "Customer", originalInvoiceId: invoiceId, originalInvoiceNumber: "BATCH", refundCash: true, total: 100, lines: [{ ...line, sourceLineId: line.id, quantity: 1, subtotal: 100 }] });
      result.current.addCashEntry({ type: "manual-add", amount: 10, description: "next", date: "2026-10-13" });
    });
    expect(result.current.cashEntries.filter((entry) => entry.amount === -100)).toHaveLength(1);
    expect(result.current.currentCashBalance()).toBe(result.current.settings.openingBalance + 110);
  });
  it("uses a receipt immediately when returning an unpaid sale in the same render", async () => {
    const { result, line } = fixture();
    let invoiceId = "";
    await act(async () => {
      invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "BATCH", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 0, paymentType: "account", priceType: "retail" })).id;
    });
    await act(async () => {
      const receipt = result.current.recordSalesReceipt(invoiceId, 100, "cash");
      const returned = result.current.addSalesReturn({ date: "2026-10-13", customerId: "customer", customerName: "Customer", originalInvoiceId: invoiceId, originalInvoiceNumber: "BATCH", refundCash: true, total: 100, lines: [{ ...line, sourceLineId: line.id, quantity: 1, subtotal: 100 }] });
      expect(returned.refundAmount).toBe(100);
      await receipt;
    });
    expect(result.current.salesInvoices.find((item) => item.id === invoiceId)).toMatchObject({ amountReceived: 0, remaining: 100 });
    expect(result.current.currentCashBalance()).toBe(result.current.settings.openingBalance);
  });
  it("a later receipt settles the net balance after a return without reopening returned debt", async () => {
    const { result, line } = fixture();
    let invoiceId = "";
    await act(async () => {
      invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "F04", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 0, paymentType: "account", priceType: "retail" })).id;
    });
    act(() => {
      result.current.addSalesReturn({ date: "2026-10-13", customerId: "customer", customerName: "Customer", originalInvoiceId: invoiceId, originalInvoiceNumber: "F04", refundCash: true, total: 100, lines: [{ ...line, sourceLineId: line.id, quantity: 1, subtotal: 100 }] });
    });
    expect(result.current.salesInvoices.find((item) => item.id === invoiceId)?.remaining).toBe(100);
    await act(async () => { await result.current.recordSalesReceipt(invoiceId, 100, "cash"); });
    expect(result.current.salesInvoices.find((item) => item.id === invoiceId)).toMatchObject({ total: 200, amountReceived: 100, remaining: 0, status: "paid" });
    expect(result.current.customerBalance("customer")).toBe(0);
  });
  it("retains unsplit excess tender as customer credit and records it once", async () => {
    const { result, line } = fixture();
    await act(async () => {
      await result.current.addSalesInvoice({ invoiceNumber: "F04", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [line], total: 200, amountReceived: 250, paymentType: "cash", priceType: "retail" });
    });
    const invoice = result.current.salesInvoices.find((item) => item.invoiceNumber === "F04")!;
    expect(invoice).toMatchObject({ amountReceived: 200, overpayment: 50, remaining: 0 });
    expect(result.current.cashEntries.filter((entry) => entry.referenceId === invoice.id).map((entry) => entry.amount)).toEqual([250]);
    expect(result.current.customerCredit("customer")).toBe(50);
  });
  it("accepts two discounted partial returns and rejects a third before mutations", async () => {
    const { result, line, productId } = fixture();
    let invoiceId = "";
    await act(async () => {
      invoiceId = (await result.current.addSalesInvoice({ invoiceNumber: "F04", date: "2026-10-13", customerId: "customer", customerName: "Customer", lines: [line], total: 180, discount: 20, amountReceived: 180, paymentType: "cash", priceType: "retail" })).id;
    });
    const ret = { date: "2026-10-13", customerId: "customer", customerName: "Customer", originalInvoiceId: invoiceId, originalInvoiceNumber: "F04", refundCash: true, total: 90, lines: [{ ...line, id: "return-line", sourceLineId: line.id, quantity: 1, price: 90, subtotal: 90 }] };
    act(() => {
      const first = result.current.addSalesReturn(ret);
      expect(first.lines[0].costPrice).toBe(50.04985044865404);
      result.current.addSalesReturn(ret);
      expect(() => result.current.addSalesReturn(ret)).toThrow();
    });
    expect(result.current.salesReturns.filter((item) => item.originalInvoiceId === invoiceId)).toHaveLength(2);
    expect(result.current.products.find((item) => item.id === productId)?.quantity).toBe(10);
    expect(result.current.salesInvoices.find((item) => item.id === invoiceId)).toMatchObject({ amountReceived: 0, remaining: 0, status: "paid" });
    expect(result.current.customerCredit("customer")).toBe(0);
  });
  it("rejects forged source quantities and mismatched purchase totals without mutation", () => {
    const { result, line } = fixture();
    const before = JSON.stringify({ products: result.current.products, cash: result.current.cashEntries, purchases: result.current.purchaseInvoices });
    for (const bad of [{ ...line, quantity: -1, subtotal: -100 }, { ...line, quantity: 0, subtotal: 0 }, { ...line, price: -1, subtotal: -2 }]) {
      expect(() => act(() => { result.current.addPurchaseInvoice({ invoiceNumber: "BAD", date: "2026-10-13", supplierId: "supplier", supplierName: "Supplier", lines: [bad], total: bad.subtotal, amountPaid: 0 }); })).toThrow();
    }
    expect(() => act(() => { result.current.addPurchaseInvoice({ invoiceNumber: "BAD", date: "2026-10-13", supplierId: "supplier", supplierName: "Supplier", lines: [line], total: 999, amountPaid: 0 }); })).toThrow();
    expect(JSON.stringify({ products: result.current.products, cash: result.current.cashEntries, purchases: result.current.purchaseInvoices })).toBe(before);
  });
  it("rejects finite cash inputs whose aggregate overflows before saving the new entry", () => {
    const { result } = fixture();
    act(() => { result.current.addCashEntry({ type: "adjustment", amount: 1e308, description: "first", date: "2026-10-13" }); });
    const before = result.current.cashEntries;
    expect(() => act(() => { result.current.addCashEntry({ type: "adjustment", amount: 1e308, description: "overflow", date: "2026-10-13" }); })).toThrow(/overflow/);
    expect(result.current.cashEntries).toBe(before);
  });
});
