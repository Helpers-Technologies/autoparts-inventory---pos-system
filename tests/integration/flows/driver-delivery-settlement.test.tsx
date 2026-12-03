// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { ReactNode } from "react";
import { AppProvider, useApp } from "../../../src/store/AppContext";
import { ShippingProvider, useShipping } from "../../../src/store/ShippingContext";
import { lsClearAll, lsGet } from "../../../src/lib/storage";
import { driverDeliverySummary } from "../../../src/lib/driverDelivery";
import type { DeliveryOrder } from "../../../src/types";

const wrapper = ({ children }: { children: ReactNode }) => <AppProvider><ShippingProvider>{children}</ShippingProvider></AppProvider>;
beforeEach(() => { localStorage.clear(); lsClearAll(); });
afterEach(cleanup);
async function fixture(method: DeliveryOrder["method"] = "branch_driver") {
  const hook = renderHook(() => ({ app: useApp(), shipping: useShipping() }), { wrapper });
  let driverId = "";
  let productId = "";
  act(() => {
    driverId = hook.result.current.app.addDriver({ name: "Awad" }).id;
    productId = hook.result.current.app.addProduct({ code: "FEE", name: "Part", unit: "unit", category: "test", quantity: 10, purchasePrice: 50, retailPrice: 100, wholesalePrice: 100, minStock: 0, archived: false, hasExpiry: false }).id;
  });
  let invoiceId = "";
  await act(async () => {
    invoiceId = (await hook.result.current.app.addSalesInvoice({ invoiceNumber: "ONLINE", date: "2026-10-14", customerId: "c", customerName: "Customer", lines: [{ id: "line", productId, productName: "Part", unit: "unit", quantity: 1, price: 100, subtotal: 100 }], total: 200, amountReceived: 0, shippingFee: 100, collectOnDelivery: true, deliveryMethod: method, paymentType: "account", priceType: "retail", driverId })).id;
  });
  let orderId = "";
  act(() => {
    const order = hook.result.current.shipping.createDeliveryOrder({ invoiceId, invoiceNumber: "ONLINE", customerId: "c", customerName: "Customer", method, shippingFee: 100, codAmount: 200, driverId, driverName: "Awad", address: { recipientName: "Customer", phone: "01000000000", governorate: "القاهرة", city: "القاهرة", addressLine: "شارع الاختبار" } });
    orderId = order.id;
    hook.result.current.shipping.setOrderStatus(orderId, "delivered");
  });
  return { ...hook, invoiceId, orderId, driverId };
}

it("collects the whole order, pays the driver's fee once and reflects it in payroll summaries", async () => {
  const { result, invoiceId, orderId, driverId } = await fixture();
  let first;
  let repeated;
  await act(async () => {
    const pending = result.current.shipping.settleOrderCod(orderId, "cash");
    expect(() => result.current.app.cancelSalesInvoice(invoiceId, "cash")).toThrow("financial_commit_in_progress");
    repeated = await result.current.shipping.settleOrderCod(orderId, "cash");
    first = await pending;
  });
  expect(first).toMatchObject({ ok: true, amount: 200, driverFeePaid: 100 });
  expect(repeated).toMatchObject({ ok: false, error: "financial_commit_in_progress" });
  expect(result.current.app.salesInvoices.find((item) => item.id === invoiceId)).toMatchObject({ total: 200, amountReceived: 200, remaining: 0 });
  expect(result.current.app.cashEntries.filter((entry) => entry.referenceId === `driver-delivery:${orderId}`)).toMatchObject([{ amount: -100, paymentMethod: "cash" }]);
  expect(result.current.app.currentCashBalance()).toBe(result.current.app.settings.openingBalance + 100);
  expect(driverDeliverySummary(driverId, result.current.shipping.orders, result.current.app.cashEntries)).toEqual({ earned: 100, paid: 100, remaining: 0 });
  expect(lsGet<DeliveryOrder[]>("deliveryOrders", [])[0].driverFeePaidAmount).toBe(100);
  let again;
  await act(async () => { again = await result.current.shipping.settleOrderCod(orderId, "cash"); });
  expect(again).toMatchObject({ ok: false, error: "cod_already_settled" });
});
it("books payout in cash even when the order is collected electronically", async () => {
  const { result, orderId } = await fixture();
  await act(async () => { expect((await result.current.shipping.settleOrderCod(orderId, "instapay")).ok).toBe(true); });
  expect(result.current.app.cashEntries.some((entry) => entry.amount === 200 && entry.paymentMethod === "instapay")).toBe(true);
  expect(result.current.app.cashEntries.some((entry) => entry.amount === -100 && entry.paymentMethod === "cash")).toBe(true);
});
it("keeps shipping-company fees outside the internal driver's payout", async () => {
  const { result, orderId } = await fixture("shipping_company");
  await act(async () => { expect(await result.current.shipping.settleOrderCod(orderId, "cash")).toMatchObject({ ok: true, driverFeePaid: 0 }); });
  expect(result.current.app.cashEntries.some((entry) => entry.amount < 0)).toBe(false);
});
it("rejects collection before delivery without booking either money movement", async () => {
  const { result, orderId } = await fixture();
  act(() => result.current.shipping.setOrderStatus(orderId, "in_transit"));
  const cash = result.current.app.cashEntries;
  await act(async () => { expect(await result.current.shipping.settleOrderCod(orderId, "cash")).toMatchObject({ ok: false, error: "delivery_not_completed" }); });
  expect(result.current.app.cashEntries).toEqual(cash);
});
it("reflects a real return in delivery status, stock and refund without paying the driver twice", async () => {
  const { result, invoiceId, orderId } = await fixture();
  await act(async () => { expect((await result.current.shipping.settleOrderCod(orderId, "cash")).ok).toBe(true); });
  const invoice = result.current.app.salesInvoices.find((item) => item.id === invoiceId)!;
  const line = invoice.lines[0];
  act(() => result.current.app.addSalesReturn({ date: "2026-10-14", originalInvoiceId: invoiceId, originalInvoiceNumber: invoice.invoiceNumber, customerId: invoice.customerId, customerName: invoice.customerName,
    lines: [{ id: "return-line", sourceLineId: line.id, productId: line.productId, productName: line.productName, unit: line.unit, quantity: 1, price: 100, subtotal: 100 }], total: 100, refundCash: true }));
  expect(result.current.shipping.orders.find((order) => order.id === orderId)?.status).toBe("returned");
  expect(result.current.app.products.find((product) => product.id === line.productId)?.quantity).toBe(10);
  expect(result.current.app.salesInvoices.find((item) => item.id === invoiceId)).toMatchObject({ amountReceived: 100, remaining: 0 });
  expect(result.current.app.cashEntries.filter((entry) => entry.referenceId === `driver-delivery:${orderId}`)).toHaveLength(1);
  expect(result.current.app.currentCashBalance()).toBe(result.current.app.settings.openingBalance);
});
it("cancels the actual invoice and delivery together while restoring unsent stock", async () => {
  const { result, invoiceId, orderId } = await fixture();
  act(() => result.current.app.cancelSalesInvoice(invoiceId, "cash"));
  expect(result.current.app.salesInvoices.find((invoice) => invoice.id === invoiceId)?.cancelled).toBe(true);
  expect(result.current.shipping.orders.find((order) => order.id === orderId)?.status).toBe("cancelled");
  expect(result.current.app.products[0].quantity).toBe(10);
  expect(result.current.app.cashEntries).toHaveLength(0);
});
