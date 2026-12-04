// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ReceiptPrintLayout } from "../../src/features/invoices/ReceiptPrintLayout";
import { Dialog } from "../../src/components/ui/Dialog";
import { POSPage } from "../../src/pages/POSPage";
import { renderWithProviders } from "../helpers/render";
import { createPermissions } from "../../src/lib/permissions";
import { seedSettings } from "../../src/data/seed";
import type { AppUser, Branch, CashierShift, Product, SalesInvoice } from "../../src/types";

const mockUseAuth = vi.fn();
const mockUseCatalog = vi.fn();
const mockUseInvoicing = vi.fn();
const mockUseShifts = vi.fn();
const mockUseReporting = vi.fn();
const mockUseAutoPartsPro = vi.fn();
const mockUseVehicleCatalog = vi.fn();
const mockUseFeatures = vi.fn();
const mockUseSettings = vi.fn();
const mockUseShipping = vi.fn();

vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => mockUseAuth() }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => mockUseCatalog() }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => mockUseInvoicing() }));
vi.mock("../../src/store/ShiftsContext", () => ({ useShifts: () => mockUseShifts() }));
vi.mock("../../src/store/ReportingContext", () => ({ useReporting: () => mockUseReporting() }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => mockUseSettings() }));
vi.mock("../../src/store/ShippingContext", () => ({ useShipping: () => mockUseShipping() }));
vi.mock("../../src/store/VehicleCatalogContext", () => ({ useVehicleCatalog: () => mockUseVehicleCatalog() }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => mockUseFeatures() }));

vi.mock("../../src/store/AutoPartsProContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/store/AutoPartsProContext")>();
  return { ...actual, useAutoPartsPro: () => mockUseAutoPartsPro() };
});

vi.mock("../../src/features/customers/CustomerFormDialog", () => ({ CustomerFormDialog: () => null }));
vi.mock("../../src/features/vehicles/CustomerVehicleFormDialog", () => ({ CustomerVehicleFormDialog: () => null }));
vi.mock("../../src/components/shifts/OpenShiftDialog", () => ({ OpenShiftDialog: () => null }));
vi.mock("../../src/components/shifts/CloseShiftDialog", () => ({ CloseShiftDialog: () => null }));
vi.mock("../../src/components/shifts/ShiftReportModal", () => ({ ShiftReportModal: () => null }));
vi.mock("../../src/features/returns/POSReturnLookupDialog", () => ({ POSReturnLookupDialog: () => null }));
vi.mock("../../src/features/returns/SalesReturnDialog", () => ({ SalesReturnDialog: () => null }));

const OWNER: AppUser = {
  id: "u-owner",
  name: "المالك",
  username: "owner",
  passwordHash: "[REDACTED]",
  role: "owner",
  permissions: createPermissions(true),
  createdAt: "2026-01-01T00:00:00.000Z",
};

const MAIN_BRANCH: Branch = {
  id: "branch-main",
  code: "MAIN",
  name: "الفرع الرئيسي",
  isMain: true,
  active: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const OPEN_SHIFT: CashierShift = {
  id: "shift-1",
  shiftNumber: 1,
  cashierId: OWNER.id,
  cashierName: OWNER.name,
  cashierUsername: OWNER.username,
  openedAt: "2026-01-01T08:00:00.000Z",
  status: "open",
  openingCash: 0,
  expectedCash: 0,
  totalSalesCount: 0,
  totalSalesAmount: 0,
  totalCashSales: 0,
  totalVisaSales: 0,
  totalCreditSales: 0,
  totalRefunds: 0,
  totalExpenses: 0,
  salesInvoiceIds: [],
};

const SAMPLE_PRODUCT: Product = {
  id: "prod-1",
  code: "P-001",
  name: "فلتر زيت",
  category: "فلاتر",
  unit: "قطعة",
  quantity: 20,
  minStock: 2,
  purchasePrice: 50,
  avgCost: 50,
  wholesalePrice: 100,
  retailPrice: 120,
  hasExpiry: false,
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("Audit remediation UI regressions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.localStorage?.clear?.();
    (window as unknown as Record<string, unknown>).desktopAPI = undefined;
    mockUseSettings.mockReturnValue({ settings: { ...seedSettings, currency: "ر.س" } });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as Record<string, unknown>).desktopAPI;
  });

  it("ReceiptPrintLayout uses settings.currency (ر.س) on all totals and avoids col-span-2 in 57mm grid-cols-1", () => {
    const sarSettings = {
      ...seedSettings,
      currency: "ر.س",
      printTemplates: {
        ...seedSettings.printTemplates,
        receipt: {
          version: 1 as const,
          paper: "57mm" as const,
          fields: ["logo", "partNumber", "notes", "footer"] as Array<"logo" | "partNumber" | "notes" | "footer">,
          columns: ["product", "quantity", "price", "total"] as Array<"product" | "quantity" | "price" | "total">,
        },
      },
    };

    const { container } = render(
      <ReceiptPrintLayout
        settingsOverride={sarSettings}
        showToolbar={false}
        invoiceNumber="INV-500"
        date="2026-10-15"
        partyName="عميل اختبار"
        vehicleLabel="تويوتا كورولا 2022"
        deliveryMethod="branch_driver"
        driverName="أحمد"
        deliveryAddress={{
          label: "المنزل",
          recipientName: "عميل اختبار",
          phone: "0501234567",
          governorate: "الرياض",
          city: "الرياض",
          addressLine: "شارع الملك فهد",
        }}
        lines={[
          {
            id: "l-1",
            productId: "prod-1",
            productName: "فلتر زيت",
            unit: "قطعة",
            quantity: 2,
            price: 100,
            subtotal: 200,
          },
        ]}
        discount={10}
        shippingFee={25}
        total={215}
        amountPaid={200}
        remaining={15}
        overpayment={5}
      />,
    );

    const text = container.textContent ?? "";
    expect(text).toContain("ر.س");
    expect(text).not.toContain("ج.م");

    // 57mm uses grid-cols-1 and must NOT apply col-span-2 to vehicle or delivery blocks
    const infoGrid = container.querySelector(".grid.grid-cols-1");
    expect(infoGrid).not.toBeNull();
    expect(infoGrid?.querySelector(".col-span-2")).toBeNull();
  });

  it("ReceiptPrintLayout uses settings.currency on collectOnDelivery totals too", () => {
    const sarSettings = { ...seedSettings, currency: "ر.س" };
    const { container } = render(
      <ReceiptPrintLayout
        settingsOverride={sarSettings}
        showToolbar={false}
        invoiceNumber="INV-501"
        date="2026-10-15"
        partyName="عميل توصيل"
        collectOnDelivery
        lines={[
          {
            id: "l-1",
            productId: "prod-1",
            productName: "فلتر زيت",
            unit: "قطعة",
            quantity: 1,
            price: 150,
            subtotal: 150,
          },
        ]}
        total={150}
        amountPaid={0}
        remaining={150}
      />,
    );

    const text = container.textContent ?? "";
    expect(text).toContain("150.00 ر.س");
    expect(text).not.toContain("ج.م");
  });

  it("Dialog renders aria-label='إغلاق' on the close button", () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="عنوان الاختبار">
        <p>محتوى الحوار</p>
      </Dialog>,
    );

    const closeBtn = screen.getByRole("button", { name: "إغلاق" });
    expect(closeBtn).toBeInTheDocument();
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("POSPage F10 does NOT trigger a second sale while the post-checkout modal (newInvoiceId) is open", async () => {
    const addSalesInvoice = vi.fn().mockImplementation(async (inv: Partial<SalesInvoice>) => ({
      ...inv,
      id: "sal-9001",
      invoiceNumber: "INV-9001",
      status: "paid" as const,
      remaining: 0,
      createdAt: "2026-10-15T10:00:00.000Z",
    }));

    mockUseAuth.mockReturnValue({ currentUser: OWNER });
    mockUseCatalog.mockReturnValue({
      products: [SAMPLE_PRODUCT],
      customers: [],
      drivers: [],
      updateCustomer: vi.fn(),
    });
    mockUseInvoicing.mockReturnValue({
      salesInvoices: [],
      addSalesInvoice,
      applyCustomerCredit: vi.fn(),
      activeShift: OPEN_SHIFT,
    });
    mockUseShifts.mockReturnValue({
      shifts: [OPEN_SHIFT],
      activeShift: OPEN_SHIFT,
      openShift: vi.fn(),
      closeShift: vi.fn(),
      getShiftSummary: vi.fn(),
    });
    mockUseReporting.mockReturnValue({ customerBalance: () => 0 });
    mockUseSettings.mockReturnValue({
      settings: {
        ...seedSettings,
        currency: "ج.م",
        printTemplates: {
          ...seedSettings.printTemplates,
          receipt: { version: 1 as const, paper: "57mm", fields: ["logo"], columns: ["product", "quantity", "price", "total"] },
        },
      },
    });
    mockUseShipping.mockReturnValue({
      orders: [],
      providers: [],
      bostaConfig: { enabled: false, configured: false, defaultPackageType: "SMALL", allowOpenPackage: false },
      rateForAddress: vi.fn(),
      createDeliveryOrder: vi.fn(),
      getBostaCities: vi.fn(),
      getBostaDistricts: vi.fn(),
      estimateBostaPrice: vi.fn(),
    });
    mockUseAutoPartsPro.mockReturnValue({
      branches: [MAIN_BRANCH],
      branchStocks: [{ branchId: MAIN_BRANCH.id, productId: SAMPLE_PRODUCT.id, quantity: 20 }],
      branchQuantity: () => 20,
      consumeBranchStock: vi.fn(),
      customerVehicles: [],
    });
    mockUseVehicleCatalog.mockReturnValue({
      productAlternatives: [],
      productFitments: [],
      vehicleMakes: [],
      vehicleModels: [],
    });
    mockUseFeatures.mockReturnValue({ isEnabled: () => true });

    renderWithProviders(<POSPage />);

    // Scan/add product via barcode form
    const barcodeInput = screen.getByPlaceholderText(/باركود|امسح|Part/i);
    fireEvent.change(barcodeInput, { target: { value: "P-001" } });
    fireEvent.submit(barcodeInput.closest("form")!);

    await waitFor(() => {
      expect(screen.getAllByText("فلتر زيت").length).toBeGreaterThanOrEqual(2);
    });

    // Trigger checkout via F10
    fireEvent.keyDown(window, { key: "F10" });

    await waitFor(() => {
      expect(addSalesInvoice).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("dialog", { name: "خيارات طباعة الفاتورة" })).toBeInTheDocument();
    });

    // Verify P3-2: thermal button reflects configured 57mm template width
    expect(screen.getByText(/طباعة إيصال حراري \(57 مم\)/)).toBeInTheDocument();

    // Pressing F10 again while post-checkout modal is open must NOT fire a second sale
    fireEvent.keyDown(window, { key: "F10" });
    await new Promise((r) => setTimeout(r, 30));
    expect(addSalesInvoice).toHaveBeenCalledTimes(1);
  });
});
