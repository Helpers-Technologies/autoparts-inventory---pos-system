// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { renderWithProviders } from "../helpers/render";
import { ShippingManagementPage } from "../../src/pages/ShippingManagementPage";
import { seedSettings } from "../../src/data/seed";
const fixture = vi.hoisted(() => ({ status: "returned", setStatus: vi.fn(), returned: false }));
vi.mock("../../src/store/ShippingContext", () => ({ BOSTA_PROVIDER_ID: "shipping_bosta", useShipping: () => ({
  bostaConfig: { enabled: false }, providers: [], rates: [],
  orders: [{ id: "order", orderNumber: "DEL-1", invoiceId: "sale", invoiceNumber: "S1", customerName: "Customer", method: "branch_driver", driverName: "Awad", status: fixture.status, codAmount: 200, shippingFee: 100, createdAt: "2026-10-14", updatedAt: "2026-10-14", events: [], address: { city: "القاهرة", governorate: "القاهرة", addressLine: "عنوان طويل", phone: "01000000000" } }],
  setOrderStatus: fixture.setStatus,
}) }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({ salesInvoices: [{ id: "sale", remaining: 200 }], salesReturns: fixture.returned ? [{ originalInvoiceId: "sale" }] : [] }) }));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ currentUser: { role: "owner" } }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: seedSettings }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => true }) }));
afterEach(() => { cleanup(); fixture.status = "returned"; fixture.returned = false; vi.clearAllMocks(); });
function Destination() {
  const location = useLocation();
  return <div data-testid="destination">{location.pathname}:{location.state?.deliveryAction ?? "view"}</div>;
}
function renderPage() {
  renderWithProviders(<Routes><Route path="/shipping" element={<ShippingManagementPage />} /><Route path="/sales/:id" element={<Destination />} /></Routes>, { initialEntries: ["/shipping"] });
}
it("opens invoice return creation through an explicit confirmation action", () => {
  renderPage();
  expect(screen.queryByText("لم يُرسل للشركة بعد")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "تأكيد المرتجع" }));
  expect(screen.getByTestId("destination")).toHaveTextContent("/sales/sale:return");
});
it("opens an existing return for review instead of starting it again", () => {
  fixture.returned = true;
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "عرض المرتجع" }));
  expect(screen.getByTestId("destination")).toHaveTextContent("/sales/sale:view");
});
it("requests real invoice cancellation before marking a manual order cancelled", () => {
  fixture.status = "assigned";
  renderPage();
  fireEvent.change(screen.getByRole("combobox", { name: "حالة DEL-1" }), { target: { value: "cancelled" } });
  expect(screen.getByTestId("destination")).toHaveTextContent("/sales/sale:cancel");
  expect(fixture.setStatus).not.toHaveBeenCalled();
});
