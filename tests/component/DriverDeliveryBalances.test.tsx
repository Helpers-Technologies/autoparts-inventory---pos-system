// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { EmployeesPage } from "../../src/pages/EmployeesPage";
import { DriverDetailPage } from "../../src/pages/DriverDetailPage";
import { seedSettings } from "../../src/data/seed";
vi.mock("react-router-dom", async (importOriginal) => ({ ...await importOriginal<typeof import("react-router-dom")>(), useParams: () => ({ id: "driver" }) }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ drivers: [{ id: "driver", name: "Awad", createdAt: "2026-10-14" }], updateDriver: vi.fn(), offlineEmployees: [], offlineTransactions: [] }) }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({ salesInvoices: [{ id: "sale", driverId: "driver", invoiceNumber: "S1", customerId: "c", customerName: "Customer", date: "2026-10-14", createdAt: "2026-10-14", total: 200, amountReceived: 200, remaining: 0, paymentType: "account" }], cashEntries: [{ id: "fee", amount: -100, referenceId: "driver-delivery:order", date: new Date().toISOString().slice(0, 10) }] }) }));
vi.mock("../../src/store/ShippingContext", () => ({ useShipping: () => ({ orders: [{ id: "order", driverId: "driver", method: "branch_driver", shippingFee: 100, status: "delivered", driverFeePaidAt: new Date().toISOString(), driverFeePaidAmount: 100, updatedAt: new Date().toISOString() }] }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: seedSettings }) }));
vi.mock("../../src/store/UsersContext", () => ({ useUsers: () => ({ users: [], updateUser: vi.fn() }) }));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ currentUser: { role: "owner" } }) }));
afterEach(cleanup);
it("shows the driver's earned and paid delivery wage without paying it again as salary", () => {
  renderWithProviders(<EmployeesPage />);
  const row = screen.getByText("Awad").closest("tr")!;
  const cells = within(row).getAllByRole("cell");
  expect(cells[4]).toHaveTextContent("100.00");
  expect(cells[5]).toHaveTextContent("100.00");
  expect(cells[8]).toHaveTextContent("0.00");
});
it("distinguishes order value from the driver's own wage", () => {
  renderWithProviders(<DriverDetailPage />);
  expect(screen.queryByText("إجمالي المبيعات")).not.toBeInTheDocument();
  expect(screen.getByText("قيمة الأوردرات").parentElement).toHaveTextContent("200.00");
  expect(screen.getByText("أجر التوصيل للسائق").parentElement).toHaveTextContent("100.00");
  expect(screen.getByText("المصروف للسائق").parentElement).toHaveTextContent("100.00");
  expect(screen.getByText("بانتظار توريد الأوردر").parentElement).toHaveTextContent("0.00");
});
