// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { SalesInvoicesPage } from "../../src/pages/SalesInvoicesPage";
import { seedSettings } from "../../src/data/seed";

vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({
  salesInvoices: [
    { id: "full", invoiceNumber: "S-FULL", date: "2026-10-14", customerName: "عميل", customerId: "a", total: 100, amountReceived: 0, remaining: 0, status: "paid", lines: [] },
    { id: "credit", invoiceNumber: "S-CREDIT", date: "2026-10-14", customerName: "عميل", customerId: "a", total: 80, amountReceived: 20, remaining: 60, status: "partial", lines: [] },
  ],
  salesReturns: [{ id: "r", originalInvoiceId: "full", total: 100 }], deleteSalesInvoice: vi.fn(),
}) }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ customers: [] }) }));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ currentUser: { role: "owner" } }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: seedSettings }) }));
vi.mock("../../src/store/ReportingContext", () => ({ useReporting: () => ({ customerBalance: () => 0 }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => false }) }));
afterEach(cleanup);

it("opens the invoices behind each summary and can restore the complete list", () => {
  renderWithProviders(<SalesInvoicesPage />);
  for (const label of ["إجمالي الفواتير", "المحصل", "المتبقي"]) {
    fireEvent.click(screen.getByRole("button", { name: `عرض تفاصيل ${label}` }));
    const table = screen.getByRole("table");
    expect(within(table).queryByText("S-FULL")).not.toBeInTheDocument();
    expect(within(table).getByRole("link", { name: "S-CREDIT" })).toHaveAttribute("href", "/sales/credit");
  }
  fireEvent.click(screen.getByRole("button", { name: "عرض تفاصيل المرتجعات" }));
  expect(within(screen.getByRole("table")).getByRole("link", { name: "S-FULL" })).toHaveAttribute("href", "/sales/full");
  expect(within(screen.getByRole("table")).queryByText("S-CREDIT")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "عرض كل الفواتير" }));
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
});
