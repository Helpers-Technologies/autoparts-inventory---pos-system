// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { BackupAndRestorePage } from "../../src/pages/BackupAndRestorePage";
import { seedSettings } from "../../src/data/seed";
import { assertCustomerPhoneAvailable, normalizeCustomerPhone } from "../../electron/customer-phone.cjs";
import type { Customer } from "../../src/types";

let imported: Customer[] = [];
const add = vi.fn((customer: Omit<Customer, "id" | "createdAt">) => {
  assertCustomerPhoneAvailable(imported, customer.phone);
  imported.push({ ...customer, id: String(imported.length), phone: normalizeCustomerPhone(customer.phone), createdAt: "2026-10-04" });
});
vi.mock("../../src/store/AppContext", () => ({ useApp: () => ({ settings: seedSettings, currentUser: { id: "owner", role: "owner" }, updateSettings: vi.fn(), exportBackup: vi.fn(), importBackup: vi.fn(), exportToExcel: vi.fn() }) }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ products: [], addProduct: vi.fn(), addCustomer: add }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => true }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); imported = []; });

it("skips duplicate phones within a CSV and reports the actual imported count", async () => {
  renderWithProviders(<BackupAndRestorePage />);
  fireEvent.click(screen.getAllByRole("button", { name: "العملاء" }).at(-1)!);
  const input = screen.getByLabelText("ملف العملاء CSV");
  expect(input).not.toBeNull();
  const csv = "name,phone,address,notes\nAmr,01009092374,,\nEid,+201009092374,,\nOther,01111111111,,";
  fireEvent.change(input, { target: { files: [new File([csv], "customers.csv", { type: "text/csv" })] } });
  fireEvent.click(await screen.findByRole("button", { name: "استيراد 3 عميل" }));
  expect(screen.getByText("تم استيراد 2 عميل")).toBeInTheDocument();
  expect(screen.getByText(/تم تخطي 1 عميل لأن رقم الموبايل مسجل بالفعل/)).toBeInTheDocument();
  expect(imported.map(customer => customer.name)).toEqual(["Amr", "Other"]);
});
