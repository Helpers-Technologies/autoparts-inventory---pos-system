// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { SalesReturnDialog } from "../../src/features/returns/SalesReturnDialog";
import type { SalesInvoice } from "../../src/types";

const mocks = vi.hoisted(() => ({ addSalesReturn: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({ addSalesReturn: mocks.addSalesReturn, salesReturns: [], cashEntries: [] }) }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ products: [] }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: { currency: "EGP", maxReturnDays: 999 } }) }));
vi.mock("../../src/components/ui/Toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));
const invoice: SalesInvoice = {
  id: "sale-1", invoiceNumber: "INV-1", date: "2026-10-04", createdAt: "2026-10-04T09:00:00Z",
  customerId: "customer-1", customerName: "عميل", total: 300, amountReceived: 300, remaining: 0,
  status: "paid", priceType: "retail", paymentType: "cash", paymentMethod: "card",
  lines: [{ id: "line-1", productId: "product-1", productName: "منتج", unit: "قطعة", quantity: 3, price: 100, subtotal: 300 }],
};
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("sales return creation", () => {
  const creditInvoice: SalesInvoice = {
    ...invoice, paymentType: "account", paymentMethod: "cash",
    amountReceived: 100, remaining: 200, status: "partial",
  };

  it("defaults to reducing an open credit balance without refunding its collection", () => {
    render(<SalesReturnDialog open onClose={vi.fn()} invoice={creditInvoice} />);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    expect(screen.getByRole("radio", { name: "خصم من المديونية المتبقية أولًا" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "اعتماد المرتجع" }));
    expect(mocks.addSalesReturn).toHaveBeenCalledWith(expect.objectContaining({ total: 100, refundCash: false }));
  });

  it("can still refund an explicit choice through the original collection method", () => {
    render(<SalesReturnDialog open onClose={vi.fn()} invoice={creditInvoice} />);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("radio", { name: "رد المبلغ عبر وسائل التحصيل الأصلية" }));
    fireEvent.click(screen.getByRole("button", { name: "اعتماد المرتجع" }));
    expect(mocks.addSalesReturn).toHaveBeenCalledWith(expect.objectContaining({ total: 100, refundCash: true }));
  });


  it('PFPOST-H03 previews and confirms the exact 0.10 cash / 0.20 card refund',()=>{
    const mixed:SalesInvoice={...invoice,total:3,amountReceived:3,paymentLog:[{id:'cash',date:invoice.date,amount:1,paymentMethod:'cash'},{id:'card',date:invoice.date,amount:2,paymentMethod:'card'}],lines:[{...invoice.lines[0],quantity:10,price:0.3,subtotal:3}]};
    render(<SalesReturnDialog open onClose={vi.fn()} invoice={mixed}/>);
    fireEvent.change(screen.getByRole('spinbutton'),{target:{value:'1'}});
    expect(screen.getByText('0.10 EGP')).toBeInTheDocument();expect(screen.getByText('0.20 EGP')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'اعتماد المرتجع'}));
    expect(mocks.addSalesReturn).toHaveBeenCalledWith(expect.objectContaining({total:0.3,lines:[expect.objectContaining({quantity:1,price:0.3})]}));
  });
  it('PFPOST-H03 keeps unsupported nonterminating refund allocation controlled and does not submit',()=>{
    const unsupported:SalesInvoice={...invoice,total:7,amountReceived:7,paymentLog:[{id:'cash',date:invoice.date,amount:1,paymentMethod:'cash'},{id:'card',date:invoice.date,amount:6,paymentMethod:'card'}],lines:[{...invoice.lines[0],quantity:7,price:1,subtotal:7}]};
    render(<SalesReturnDialog open onClose={vi.fn()} invoice={unsupported}/>);fireEvent.change(screen.getByRole('spinbutton'),{target:{value:'1'}});
    expect(screen.getByRole('alert')).toBeVisible();expect(screen.getByRole('button',{name:'اعتماد المرتجع'})).toBeDisabled();expect(mocks.addSalesReturn).not.toHaveBeenCalled();
  });
  it("submits selected free merchandise at zero refund through the real dialog", () => {
    render(<SalesReturnDialog open onClose={vi.fn()} invoice={{ ...invoice, total: 0, discount: 300, amountReceived: 0 }} />);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    expect(screen.getByRole("button", { name: "اعتماد المرتجع" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "اعتماد المرتجع" }));
    expect(mocks.addSalesReturn).toHaveBeenCalledWith(expect.objectContaining({ total: 0, lines: [expect.objectContaining({ quantity: 1, price: 0, subtotal: 0 })] }));
  });

  it("removes cash/balance choices and displays the original payment method automatically", () => {
    const onClose = vi.fn();
    render(<SalesReturnDialog open onClose={onClose} invoice={invoice} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByText("وسيلة الإرجاع (تلقائية حسب التحصيل الأصلي)")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    expect(screen.getByText("فيزا / ماكينة")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "اعتماد المرتجع" }));
    expect(mocks.addSalesReturn).toHaveBeenCalledWith(expect.objectContaining({ total: 100, originalInvoiceId: invoice.id, refundCash: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("permits unpaid goods to return without inventing a payout", () => {
    render(<SalesReturnDialog open onClose={vi.fn()} invoice={{ ...invoice, amountReceived: 0, remaining: 300, status: "unpaid", paymentType: "account" }} />);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    expect(screen.getByText("لا يوجد مبلغ محصل متاح للرد على هذه الفاتورة.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "اعتماد المرتجع" }));
    expect(mocks.addSalesReturn).toHaveBeenCalledOnce();
  });

  it("keeps the dialog open and reports a failed save", () => {
    mocks.addSalesReturn.mockImplementationOnce(() => { throw new Error("تعذر الحفظ"); });
    const onClose = vi.fn();
    render(<SalesReturnDialog open onClose={onClose} invoice={invoice} />);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "اعتماد المرتجع" }));
    expect(mocks.error).toHaveBeenCalledWith("تعذر إنشاء المرتجع", "تعذر الحفظ");
    expect(onClose).not.toHaveBeenCalled();
  });
});
