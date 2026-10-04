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
