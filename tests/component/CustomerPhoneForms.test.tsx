// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { CustomersPage } from "../../src/pages/CustomersPage";
import { CustomerFormDialog } from "../../src/features/customers/CustomerFormDialog";
import { CustomerPhoneConflictError } from "../../electron/customer-phone.cjs";
import { seedSettings } from "../../src/data/seed";

const addCustomer = vi.fn(), updateCustomer = vi.fn(), close = vi.fn(), onCreated = vi.fn();
const customers = [{ id: "amr", code: "CUS-0002", name: "Amr", phone: "01009092374", createdAt: "2026-10-04", archived: false },
  { id: "eid", code: "CUS-0003", name: "Eid", phone: "01009092374", createdAt: "2026-10-04", archived: false }];
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ customers, addCustomer, updateCustomer, nextCustomerCode: 4, deleteCustomer: vi.fn(), archiveCustomer: vi.fn() }) }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({ salesInvoices: [] }) }));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "owner", role: "owner" } }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: seedSettings }) }));
vi.mock("../../src/store/AutoPartsProContext", () => ({ useAutoPartsPro: () => ({ customerVehicles: [] }) }));
vi.mock("../../src/features/shipping/AddressFields", () => ({ AddressFields: () => null }));
beforeEach(() => {
  vi.clearAllMocks();
  addCustomer.mockImplementation(() => { throw new CustomerPhoneConflictError(customers[0]); });
  updateCustomer.mockImplementation(() => { throw new CustomerPhoneConflictError(customers[0]); });
});
afterEach(cleanup);

describe("customer phone validation in both forms", () => {
  it("reports the existing customer and keeps quick-add open without reporting creation", () => {
    renderWithProviders(<CustomerFormDialog open onClose={close} onCreated={onCreated} initialName="New" />);
    fireEvent.change(screen.getByLabelText("موبايل العميل"), { target: { value: "+20 1009092374" } });
    expect(screen.getByLabelText("موبايل العميل")).toHaveValue("01009092374");
    fireEvent.click(screen.getByRole("button", { name: "إضافة العميل" }));
    expect(screen.getByText(/رقم الموبايل مسجل بالفعل للعميل «Amr»/)).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("warns about existing duplicates and blocks duplicate creation from the list page", () => {
    renderWithProviders(<CustomersPage />);
    expect(screen.getByText(/توجد أرقام موبايل مكررة في السجلات القديمة/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /إضافة عميل/ }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("اسم العميل"), { target: { value: "New" } });
    fireEvent.change(dialog.getByLabelText("موبايل العميل"), { target: { value: "01009092374" } });
    fireEvent.click(dialog.getByRole("button", { name: "إضافة" }));
    expect(screen.getByText(/رقم الموبايل مسجل بالفعل للعميل «Amr»/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByText("تم إضافة العميل")).not.toBeInTheDocument();
  });

  it("keeps editing open and displays the conflict when an update is rejected", () => {
    renderWithProviders(<CustomersPage />);
    fireEvent.click(screen.getAllByTitle("تعديل")[0]);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("موبايل العميل"), { target: { value: "01111111111" } });
    fireEvent.click(dialog.getByRole("button", { name: "حفظ" }));
    expect(updateCustomer).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/رقم الموبايل مسجل بالفعل للعميل «Amr»/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
