// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { SalesInvoiceDetailPage } from "../../src/pages/SalesInvoiceDetailPage";
import { seedSettings } from "../../src/data/seed";
const fixture = vi.hoisted(() => ({ cancel: vi.fn() }));
vi.mock("react-router-dom", async (importOriginal) => ({ ...await importOriginal<typeof import("react-router-dom")>(), useParams: () => ({ id: "sale" }) }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({ salesInvoices: [{ id: "sale", invoiceNumber: "S1", customerId: "customer", customerName: "Customer", date: "2026-10-14", total: 200, amountReceived: 0, remaining: 200, lines: [], status: "unpaid", paymentType: "account" }], salesReturns: [], cancelSalesInvoice: fixture.cancel }) }));
vi.mock("../../src/store/ShippingContext", () => ({ useShipping: () => ({ orders: [] }) }));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ currentUser: { role: "owner" } }) }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ customers: [] }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: seedSettings }) }));
vi.mock("../../src/store/ReportingContext", () => ({ useReporting: () => ({ customerBalance: () => 0 }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => true }) }));
vi.mock("../../src/features/returns/SalesReturnDialog", () => ({ SalesReturnDialog: ({ open }: { open: boolean }) => open ? <div role="dialog">إنشاء مرتجع من الفاتورة</div> : null }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it("opens the invoice's return creation after following the delivery action", () => {
  renderWithProviders(<SalesInvoiceDetailPage />, { initialEntries: [{ pathname: "/sales/sale", state: { deliveryAction: "return" } }] });
  expect(screen.getByRole("dialog")).toHaveTextContent("إنشاء مرتجع من الفاتورة");
  expect(fixture.cancel).not.toHaveBeenCalled();
});
it("opens cancellation confirmation and changes the invoice only after confirmation", () => {
  renderWithProviders(<SalesInvoiceDetailPage />, { initialEntries: [{ pathname: "/sales/sale", state: { deliveryAction: "cancel" } }] });
  expect(screen.getByRole("dialog")).toHaveTextContent("إلغاء الفاتورة");
  expect(fixture.cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تأكيد الإلغاء" }));
  expect(fixture.cancel).toHaveBeenCalledWith("sale");
});
