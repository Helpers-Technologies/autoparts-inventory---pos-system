// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { CloseShiftDialog } from "../../src/components/shifts/CloseShiftDialog";
import { ShiftReportModal } from "../../src/components/shifts/ShiftReportModal";
import { CASH_PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "../../src/lib/format";
import { reconcileShiftPayments } from "../../src/lib/shiftReconciliation";
import type { CashEntry, CashierShift, SalesInvoice } from "../../src/types";

const mocks = vi.hoisted(() => ({ closeShift: vi.fn(), getShiftSummary: vi.fn(), success: vi.fn(), error: vi.fn(), cashEntries: [] as CashEntry[], salesInvoices: [] as SalesInvoice[], salesReturns: [] }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => mocks }));
vi.mock("../../src/store/HydrationContext", () => ({ useCollectionHydration: () => ({ hydrateCollections: vi.fn().mockResolvedValue(true) }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: { currency: "EGP", companyName: "Shop" } }) }));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "owner", role: "owner", name: "Owner" } }) }));
vi.mock("../../src/components/ui/Toast", () => ({ useToast: () => ({ success: mocks.success, error: mocks.error }) }));

const shift: CashierShift = {
  id: "shift-1", shiftNumber: 1, cashierId: "owner", cashierName: "Owner", cashierUsername: "owner",
  status: "open", openedAt: "2026-10-04T08:00:00Z", openingCash: 500, expectedCash: 600,
  totalCashSales: 100, totalVisaSales: 180, totalCreditSales: 0, totalSalesCount: 3,
  totalSalesAmount: 280, totalRefunds: 0, totalExpenses: 0, salesInvoiceIds: [],
  paymentMethodTotals: { card: 100, instapay: 80 },
};

afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.cashEntries = []; mocks.salesInvoices = []; });

describe("shift closing by payment method", () => {
  it("paginates activity and resets the page when a search changes", () => {
    mocks.getShiftSummary.mockReturnValue({ ...shift, totalCashSales: 250 });
    mocks.cashEntries = Array.from({ length: 25 }, (_, index) => ({
      id: `PAY-${index + 1}`, shiftId: shift.id, type: "sales-receipt" as const, date: "2026-10-04",
      createdAt: `2026-10-04T10:${String(index).padStart(2, "0")}:00Z`, amount: 10, paymentMethod: "cash" as const, description: `حركة ${index + 1}`,
    }));
    render(<CloseShiftDialog shift={shift} open onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "عرض تفاصيل + تحصيلات المبيعات النقدية" }));
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(21);
    fireEvent.click(screen.getByRole("button", { name: "التالي" }));
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(within(table).queryByText("PAY-25")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "بحث في تفاصيل الكارت" }), { target: { value: "PAY-25" } });
    expect(within(table).getByText("PAY-25")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "السابق" })).toBeDisabled();
  });
  it("explains cards, opens the correct activity, filters and sorts it, and preserves the cash count on return", () => {
    mocks.getShiftSummary.mockReturnValue({ ...shift, totalCashSales: 300 });
    mocks.cashEntries = [
      { id: "PAY-1", shiftId: shift.id, type: "sales-receipt", date: "2026-10-04", createdAt: "2026-10-04T10:00:00Z", amount: 100, paymentMethod: "cash", description: "تحصيل أحمد" },
      { id: "PAY-2", shiftId: shift.id, type: "sales-receipt", date: "2026-10-05", createdAt: "2026-10-05T10:00:00Z", amount: 200, paymentMethod: "cash", description: "تحصيل سارة" },
      { id: "OTHER-SHIFT", shiftId: "shift-2", type: "sales-receipt", date: "2026-10-04", amount: 999, paymentMethod: "cash", description: "وردية أخرى" },
    ];
    const onClose = vi.fn();
    render(<CloseShiftDialog shift={shift} open onClose={onClose} />);
    fireEvent.change(screen.getAllByRole("spinbutton")[0], { target: { value: "800" } });
    const info = screen.getByRole("button", { name: "شرح + تحصيلات المبيعات النقدية" });
    fireEvent.click(info);
    expect(info).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/بما فيها دفعات فواتير آجلة/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "بحث في تفاصيل الكارت" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "عرض تفاصيل + تحصيلات المبيعات النقدية" }));
    const table = screen.getByRole("table", { name: "عمليات + تحصيلات المبيعات النقدية" });
    expect(within(table).queryByText("OTHER-SHIFT")).not.toBeInTheDocument();
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("PAY-2");
    fireEvent.change(screen.getByRole("combobox", { name: "ترتيب تفاصيل الكارت" }), { target: { value: "amount-asc" } });
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("PAY-1");
    fireEvent.change(screen.getByRole("textbox", { name: "بحث في تفاصيل الكارت" }), { target: { value: "احمد" } });
    expect(within(table).queryByText("PAY-2")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /فلاتر متقدمة/ }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "أقل مبلغ" }), { target: { value: "150" } });
    expect(screen.getByText("لا توجد نتائج مطابقة للبحث والفلاتر.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "مسح الفلاتر" }));
    expect(within(table).getByText("PAY-1")).toBeInTheDocument();
    expect(within(table).getByText("PAY-2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("من تاريخ"), { target: { value: "2026-10-05" } });
    expect(within(table).queryByText("PAY-1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "تفاصيل العملية PAY-2" }));
    expect(screen.getByText("مبلغ الحركة:")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "الرجوع لتقفيل الوردية" }));
    expect(screen.getAllByRole("spinbutton")[0]).toHaveValue(800);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "عرض تفاصيل - المصروفات النقدية" }));
    expect(screen.getByText("لا توجد عمليات لهذا الكارت في الوردية.")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("button", { name: "عرض تفاصيل الرصيد الافتتاحي (الفكة)" })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
  it("requires every method, shows separate discrepancies, and submits all counted amounts", async () => {
    mocks.getShiftSummary.mockReturnValue(shift);
    const actual = { card: 95, instapay: 82, vodafone: 0 };
    mocks.closeShift.mockReturnValue({ ...shift, status: "closed", closingCashActual: 600, ...reconcileShiftPayments(shift, actual) });
    const onPrint = vi.fn();
    render(<CloseShiftDialog shift={shift} open onClose={vi.fn()} onPrintZReport={onPrint} />);
    const confirm = screen.getByRole("button", { name: /تأكيد وتقفيل/ });
    const cash = screen.getAllByRole("spinbutton")[0];
    expect(screen.queryByRole("spinbutton", { name: /أخرى/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: /تحويل بنكي/ })).not.toBeInTheDocument();
    fireEvent.change(cash, { target: { value: "600" } });
    expect(confirm).toBeDisabled();
    for (const method of CASH_PAYMENT_METHODS.filter((method) => method !== "cash")) {
      const input = screen.getByRole("spinbutton", { name: `التحصيل الفعلي — ${PAYMENT_METHOD_LABELS[method]}` });
      fireEvent.change(input, { target: { value: String(actual[method]) } });
    }
    expect(screen.getByText(/عجز بقيمة|عجز:/)).toHaveTextContent("5");
    expect(screen.getByText(/زيادة بقيمة|زيادة:/)).toHaveTextContent("2");
    expect(confirm).toBeEnabled();
    const card = screen.getByRole("spinbutton", { name: "التحصيل الفعلي — فيزا / ماكينة" });
    fireEvent.change(card, { target: { value: "" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(card, { target: { value: "95" } });
    fireEvent.click(confirm);
    expect(mocks.closeShift).toHaveBeenCalledWith("shift-1", 600, "", actual);
    await waitFor(() => expect(onPrint).toHaveBeenCalledOnce());
    expect(onPrint.mock.calls[0][0].paymentMethodDifferences).toMatchObject({ card: -5, instapay: 2 });
  });

  it("includes actual amounts and per-method differences in the closed report", () => {
    const actual = { card: 95, instapay: 82, vodafone: 0 };
    render(<ShiftReportModal shift={{ ...shift, status: "closed", closingCashActual: 600, ...reconcileShiftPayments(shift, actual) }} open onClose={vi.fn()} />);
    expect(screen.getByText("مطابقة التحصيلات غير النقدية")).toBeInTheDocument();
    expect(screen.getByText("عجز:")).toBeInTheDocument();
    expect(screen.getByText("زيادة:")).toBeInTheDocument();
    expect(screen.getAllByText("الفعلي:")).toHaveLength(3);
  });

  it("keeps legacy shift reports readable without inventing actual non-cash amounts", () => {
    render(<ShiftReportModal shift={{ ...shift, status: "closed", closingCashActual: 600 }} open onClose={vi.fn()} />);
    expect(screen.queryByText("مطابقة التحصيلات غير النقدية")).not.toBeInTheDocument();
    expect(screen.getByText("المبلغ الفعلي المقفول:")).toBeInTheDocument();
  });

  it("preserves retired methods counted on previously closed shifts", () => {
    const actual = { card: 95, instapay: 82, vodafone: 0 };
    render(<ShiftReportModal shift={{ ...shift, status: "closed", closingCashActual: 600, ...reconcileShiftPayments(shift, actual), closingPaymentMethodActuals: { ...actual, other: 20, bank: 30 }, paymentMethodTotals: { ...shift.paymentMethodTotals, other: 20, bank: 30 } }} open onClose={vi.fn()} />);
    expect(screen.getByText("أخرى")).toBeInTheDocument();
    expect(screen.getAllByText("الفعلي:")).toHaveLength(5);
  });
});
