// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Product, Customer, SalesInvoice, DurablePaymentReceipt } from '../../../src/types';
import { AppProvider, useApp } from '../../../src/store/AppContext';
import { lsClearAll } from '../../../src/lib/storage';
import { useVisiblePaymentAcknowledgment } from '../../../src/lib/useVisiblePaymentAcknowledgment';

type PaymentRecord = NonNullable<NonNullable<Window["desktopAPI"]>["payments"]>["record"];

const wrapper = ({ children }: { children: ReactNode }) => <AppProvider>{children}</AppProvider>;
beforeEach(() => { delete window.desktopAPI; localStorage.clear(); lsClearAll(); });
afterEach(() => { delete window.desktopAPI; cleanup(); });

it('does not acknowledge or publish a receipt before native durability, and keeps an uncertain retry ID', async () => {
  const h = renderHook(useApp, { wrapper });
  let product!: Product, customer!: Customer, invoice!: SalesInvoice;
  act(() => {
    product = h.result.current.addProduct({ code: 'DURABLE', name: 'Durable product', category: 'test', unit: 'unit', purchasePrice: 50, avgCost: 50, wholesalePrice: 100, retailPrice: 100, quantity: 1000, minStock: 0, hasExpiry: false, archived: false });
    customer = h.result.current.addCustomer({ name: 'Durable customer' });
  });
  await act(async () => {
    invoice = await h.result.current.addSalesInvoice({ invoiceNumber: 'DURABLE', date: '2026-10-14', customerId: customer.id, customerName: customer.name,
      lines: [{ id: 'line', productId: product.id, productName: product.name, unit: 'unit', quantity: 2, price: 100, subtotal: 200 }],
      total: 180, discount: 20, amountReceived: 40, paymentType: 'account', priceType: 'retail' });
  });
  const cashBefore = h.result.current.currentCashBalance();
  let reject!: (error: Error) => void;
  const record = vi.fn<PaymentRecord>(() => new Promise((_resolve, fail) => { reject = fail; }));
  // Attach the native command after the isolated fallback fixture is built.
  // This tests the action boundary, independent of desktop login/hydration.
  window.desktopAPI = { payments: { record } } as unknown as Window['desktopAPI'];
  let pending!: Promise<DurablePaymentReceipt | undefined>;
  act(() => { pending = h.result.current.recordSalesReceipt(invoice.id, 60, 'cash'); });
  const observedFailure = pending?.catch((error: Error) => error);
  expect(record).toHaveBeenCalledOnce();
  expect(pending).toBeInstanceOf(Promise);
  expect(h.result.current.salesInvoices.find(x => x.id === invoice.id)?.amountReceived).toBe(40);
  expect(h.result.current.currentCashBalance()).toBe(cashBefore);
  expect(() => h.result.current.recordSalesReceipt(invoice.id, 60, 'cash')).toThrow('financial_commit_in_progress');
  expect(record).toHaveBeenCalledOnce();
  const operationId = record.mock.calls[0][0]?.operationId;
  await act(async () => { reject(new Error('response_lost')); await observedFailure; });
  record.mockResolvedValueOnce({ ok: false, error: 'retry_response_lost' } as never);
  await act(async () => { await expect(h.result.current.recordSalesReceipt(invoice.id, 60, 'cash')).rejects.toThrow(); });
  expect(record.mock.calls[1][0]?.operationId).toBe(operationId);
  expect(h.result.current.salesInvoices.find(x => x.id === invoice.id)?.remaining).toBe(140);
  expect(h.result.current.currentCashBalance()).toBe(cashBefore);
  record.mockResolvedValueOnce({ ok: true, invoice: { ...invoice, amountReceived: 100, remaining: 80, status: 'partial',
    paymentLog: [{ id: 'durable-log', operationId, date: '2026-10-14', amount: 60, paymentMethod: 'cash' }] },
    cashEntries: [{ id: 'durable-cash', type: 'sales-receipt', amount: 60, referenceId: invoice.id, date: '2026-10-14', paymentMethod: 'cash', description: 'durable receipt' }],
    auditEntries: [], committedRows: {} });
  await act(async () => { await h.result.current.recordSalesReceipt(invoice.id, 60, 'cash'); });
  expect(record.mock.calls[2][0].operationId).toBe(operationId);
  expect(h.result.current.salesInvoices.find(x => x.id === invoice.id)).toMatchObject({ amountReceived: 100, remaining: 80 });
  expect(h.result.current.currentCashBalance()).toBe(cashBefore + 60);
  expect(h.result.current.products.find(x => x.id === product.id)?.quantity).toBe(998);
});

it('acknowledges the native intent only after the success dialog has closed in the DOM', async () => {
  const acknowledgeVisible = vi.fn().mockResolvedValue({ ok: true });
  window.desktopAPI = { payments: { acknowledgeVisible } } as unknown as Window['desktopAPI'];
  const key = 'partflow_pending_payment:owner:sale:invoice';
  localStorage.setItem(key, JSON.stringify({ operationId: 'visible-receipt' }));
  const h = renderHook(({ open }) => useVisiblePaymentAcknowledgment('visible-receipt', open), { initialProps: { open: true } });
  expect(acknowledgeVisible).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).not.toBeNull();
  h.rerender({ open: false });
  await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
  expect(acknowledgeVisible).toHaveBeenCalledExactlyOnceWith({ operationId: 'visible-receipt' });
});
