// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShiftReportModal } from "../../src/components/shifts/ShiftReportModal";
import { computeShiftSummary } from "../../src/store/_pure";
import { formatCurrency, PAYMENT_METHOD_LABELS } from "../../src/lib/format";
import type { CashEntry, CashierShift, SalesInvoice } from "../../src/types";

const mocks = vi.hoisted(() => ({
  hydrateCollections: vi.fn(), getShiftSummary: vi.fn(),
  shifts: [] as CashierShift[], invoices: [] as SalesInvoice[], entries: [] as CashEntry[],
}));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({ shifts: mocks.shifts, getShiftSummary: mocks.getShiftSummary }) }));
vi.mock("../../src/store/HydrationContext", () => ({ useCollectionHydration: () => ({ hydrateCollections: mocks.hydrateCollections }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: { currency: "EGP", companyName: "Shop" } }) }));

const shift: CashierShift = {
  id: "open-shift", shiftNumber: 7, cashierId: "owner", cashierName: "Owner", cashierUsername: "owner",
  status: "open", openedAt: "2026-01-01T08:00:00Z", openingCash: 500, expectedCash: 500,
  totalSalesCount: 0, totalSalesAmount: 0, totalCashSales: 0, totalVisaSales: 0,
  totalCreditSales: 0, totalRefunds: 0, totalExpenses: 0, salesInvoiceIds: [],
};
beforeEach(() => {
  vi.resetAllMocks(); mocks.shifts = [shift]; mocks.invoices = []; mocks.entries = [];
  mocks.hydrateCollections.mockResolvedValue(true);
  mocks.getShiftSummary.mockImplementation(() => computeShiftSummary({ shift: mocks.shifts[0], salesInvoices: mocks.invoices, cashEntries: mocks.entries, salesReturns: [] }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const checkAmount = (label: string, amount: number) => {
  expect(screen.getByText(label, { exact: true }).parentElement).toHaveTextContent(formatCurrency(amount, "EGP"));
};

it("replaces the opening snapshot with current totals for every payment method and updates while open", async () => {
  mocks.entries = (["cash", "card", "instapay", "vodafone"] as const).map((method, index) => ({
    id: method, shiftId: shift.id, type: "sales-receipt", date: "2026-10-04", paymentMethod: method,
    amount: (index + 1) * 100, description: "Sale",
  }));
  mocks.entries.push({ ...mocks.entries[0], id: "other", shiftId: "other-shift", amount: 9999 });
  const props = { shift, open: true, onClose: vi.fn() };
  const { rerender } = render(<ShiftReportModal {...props} />);
  await screen.findByRole("button", { name: "طباعة التقرير (Thermal Print)" });
  expect(mocks.hydrateCollections).toHaveBeenCalledWith(["salesInvoices", "cashEntries", "salesReturns"]);
  expect(screen.getByRole("dialog")).toHaveAccessibleName("تقرير الوردية الحالية المفتوحة (X-Report) — وردية #7");
  checkAmount("+ تحصيلات المبيعات النقدية:", 100);
  for (const [method, amount] of [["card", 200], ["instapay", 300], ["vodafone", 400]] as const) checkAmount(`${PAYMENT_METHOD_LABELS[method]}:`, amount);
  mocks.entries.push({ ...mocks.entries[0], id: "second-sale", amount: 50 });
  rerender(<ShiftReportModal {...props} />);
  checkAmount("+ تحصيلات المبيعات النقدية:", 150);
  const write = vi.fn();
  vi.spyOn(window, "open").mockReturnValue({ document: { write, close: vi.fn() } } as unknown as Window);
  fireEvent.click(screen.getByRole("button", { name: "طباعة التقرير (Thermal Print)" }));
  expect(write.mock.calls[0][0]).toContain(formatCurrency(150, "EGP"));
});

it("waits for history before showing or printing amounts", async () => {
  let finish!: (ok: boolean) => void;
  mocks.hydrateCollections.mockReturnValue(new Promise<boolean>(resolve => { finish = resolve; }));
  render(<ShiftReportModal shift={shift} open onClose={vi.fn()} />);
  expect(screen.getByRole("status")).toHaveTextContent("جارٍ تحميل حركات الوردية");
  expect(mocks.getShiftSummary).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /طباعة/ })).not.toBeInTheDocument();
  await act(async () => { finish(true); });
  await screen.findByRole("button", { name: /طباعة/ });
});

it("offers retry on a failed load instead of displaying zero totals", async () => {
  mocks.hydrateCollections.mockResolvedValueOnce(false).mockResolvedValue(true);
  render(<ShiftReportModal shift={shift} open onClose={vi.fn()} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("تعذر تحميل حركات الوردية");
  expect(mocks.getShiftSummary).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
  await screen.findByRole("button", { name: /طباعة/ });
});

it("uses the saved closed shift when its status changes instead of recalculating its Z-Report", async () => {
  const { rerender } = render(<ShiftReportModal shift={shift} open onClose={vi.fn()} />);
  await screen.findByRole("button", { name: /طباعة/ });
  mocks.getShiftSummary.mockClear();
  mocks.shifts = [{ ...shift, status: "closed", totalCashSales: 777, closedAt: "2026-10-04T11:00:00Z" }];
  rerender(<ShiftReportModal shift={shift} open onClose={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("dialog")).toHaveAccessibleName("تقرير تقفيل الوردية (Z-Report) — وردية #7"));
  checkAmount("+ تحصيلات المبيعات النقدية:", 777);
  expect(mocks.getShiftSummary).not.toHaveBeenCalled();
});
