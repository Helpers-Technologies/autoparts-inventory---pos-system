// @vitest-environment jsdom
/**
 * POSPage component tests — branch lock/indicator only.
 *
 * Tonight's change: POSPage used to silently default selectedBranchId to the
 * main/first branch with no visible indicator and no way to change it. It now
 * (a) defaults to currentUser.branchId when the cashier is restricted to one
 * branch, showing it as a fixed (non-editable) badge, and (b) shows a real
 * Select to switch branches when the user is unrestricted (no branchId) and
 * more than one active branch exists.
 *
 * The full cart/checkout flow (credit-limit enforcement, adding products,
 * completing a sale) is not exercised here — it requires building up cart
 * state through many UI interactions across an already very large page and
 * is out of scope for this smoke test.
 *
 * TC-COMP-POS-001, TC-COMP-POS-002
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, cleanup, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { POSPage } from "../../src/pages/POSPage";
import { renderWithProviders } from "../helpers/render";
import { createPermissions } from "../../src/lib/permissions";
import type { AppUser, Branch, CashierShift } from "../../src/types";

// ── Module-level mocks ────────────────────────────────────────────────────────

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

// Real module — keep productVehicleFitmentStatus/vehicleDisplayName as-is,
// only stub the hook.
vi.mock("../../src/store/AutoPartsProContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/store/AutoPartsProContext")>();
  return { ...actual, useAutoPartsPro: () => mockUseAutoPartsPro() };
});

// Child dialogs are not what this test covers — stub them out so their own
// hook requirements don't have to be satisfied here.
vi.mock("../../src/features/customers/CustomerFormDialog", () => ({ CustomerFormDialog: () => null }));
vi.mock("../../src/features/vehicles/CustomerVehicleFormDialog", () => ({ CustomerVehicleFormDialog: () => null }));
vi.mock("../../src/components/shifts/OpenShiftDialog", () => ({ OpenShiftDialog: () => null }));
vi.mock("../../src/components/shifts/CloseShiftDialog", () => ({ CloseShiftDialog: () => null }));
vi.mock("../../src/components/shifts/ShiftReportModal", () => ({ ShiftReportModal: () => null }));
vi.mock("../../src/features/returns/POSReturnLookupDialog", () => ({ POSReturnLookupDialog: () => null }));
vi.mock("../../src/features/returns/SalesReturnDialog", () => ({ SalesReturnDialog: () => null }));

// ── Fixtures ──────────────────────────────────────────────────────────────────

function branch(id: string, name: string, isMain = false): Branch {
  return { id, code: id.toUpperCase(), name, isMain, active: true, createdAt: "2026-01-01T00:00:00.000Z" };
}

function cashier(branchId?: string): AppUser {
  return {
    id: "u-cashier",
    name: "الكاشير",
    username: "cashier",
    passwordHash: "[REDACTED]",
    role: "employee",
    permissions: createPermissions(true),
    branchId,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

const OPEN_SHIFT: CashierShift = {
  id: "shift-1",
  shiftNumber: 1,
  cashierId: "u-cashier",
  cashierName: "الكاشير",
  cashierUsername: "cashier",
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

function setupMocks(currentUser: AppUser, branches: Branch[]) {
  mockUseAuth.mockReturnValue({ currentUser });
  mockUseCatalog.mockReturnValue({ products: [], customers: [], drivers: [], updateCustomer: vi.fn() });
  mockUseInvoicing.mockReturnValue({
    salesInvoices: [],
    addSalesInvoice: vi.fn(),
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
  mockUseSettings.mockReturnValue({ settings: { currency: "ج.م", invoiceFooter: "" } });
  mockUseShipping.mockReturnValue({
    providers: [],
    bostaConfig: { enabled: false, configured: false, defaultPackageType: "SMALL", allowOpenPackage: false },
    rateForAddress: vi.fn(),
    createDeliveryOrder: vi.fn(),
    getBostaCities: vi.fn(),
    getBostaDistricts: vi.fn(),
    estimateBostaPrice: vi.fn(),
  });
  mockUseAutoPartsPro.mockReturnValue({
    branches,
    branchQuantity: () => 0,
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
}

describe("POSPage — TC-COMP-POS", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    (window as unknown as Record<string, unknown>).desktopAPI = undefined;
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as Record<string, unknown>).desktopAPI;
  });

  it.each([{price:0.1,quantity:3,discount:0,expected:0.3},{price:0.29,quantity:3,discount:0,expected:0.87},{price:0.3,quantity:1,discount:0.1,expected:0.2}])('PFPOST-M01 automatic POS tender is exactly $expected from entered decimals',async({price,quantity,discount,expected})=>{
    setupMocks(cashier(),[branch('branch_main','Main',true)]);
    mockUseCatalog.mockReturnValue({products:[{id:'r2',code:'R2',name:'Decimal item',category:'audit',unit:'unit',purchasePrice:0.05,avgCost:0.05,wholesalePrice:price,retailPrice:price,quantity:1000,minStock:0,archived:false,hasExpiry:false}],customers:[],drivers:[],updateCustomer:vi.fn()});
    mockUseAutoPartsPro.mockReturnValue({branches:[branch('branch_main','Main',true)],branchStocks:[{branchId:'branch_main',productId:'r2',quantity:1000}],branchQuantity:()=>1000,customerVehicles:[]});
    const user=userEvent.setup();renderWithProviders(<POSPage/>);
    for(let i=0;i<quantity;i++)await user.click(screen.getByTestId('pos-product-tile'));
    if(discount){const input=screen.getByText('الخصم',{exact:true}).closest('label')!.querySelector('input')!;await user.clear(input);await user.type(input,String(discount));}
    const paid=screen.getByText('المدفوع',{exact:true}).closest('label')!.querySelector('input')!;
    expect(paid).toHaveValue(expected);
  });
  it('PFPOST-M01 accepts supported decimal quantities without integer parsing or tender noise',async()=>{
    setupMocks(cashier(),[branch('branch_main','Main',true)]);
    mockUseCatalog.mockReturnValue({products:[{id:'decimal',code:'D',name:'Decimal item',category:'audit',unit:'unit',purchasePrice:0.05,wholesalePrice:0.1,retailPrice:0.1,quantity:1000,minStock:0,archived:false,hasExpiry:false}],customers:[],drivers:[],updateCustomer:vi.fn()});
    mockUseAutoPartsPro.mockReturnValue({branches:[branch('branch_main','Main',true)],branchStocks:[{branchId:'branch_main',productId:'decimal',quantity:1000}],branchQuantity:()=>1000,customerVehicles:[]});
    renderWithProviders(<POSPage/>);await userEvent.setup().click(screen.getByTestId('pos-product-tile'));
    fireEvent.change(screen.getByTestId('pos-line-quantity'),{target:{value:'0.3'}});
    expect(screen.getByTestId('pos-line-quantity')).toHaveValue(0.3);
    expect(screen.getByText('المدفوع',{exact:true}).closest('label')!.querySelector('input')!).toHaveValue(0.03);
  });
  it('PFPOST-M01 applies a percentage code from decimal operands without rounding the currency',async()=>{
    setupMocks(cashier(),[branch('branch_main','Main',true)]);
    mockUseSettings.mockReturnValue({settings:{currency:'EGP',discountCodes:[{id:'r2',name:'Percent',code:'R2P',active:true,type:'percentage',value:23.45}]}});
    mockUseCatalog.mockReturnValue({products:[{id:'percent',code:'P',name:'Percentage item',category:'audit',unit:'unit',purchasePrice:50,wholesalePrice:79.99,retailPrice:79.99,quantity:1000,minStock:0,archived:false,hasExpiry:false}],customers:[],drivers:[],updateCustomer:vi.fn()});
    mockUseAutoPartsPro.mockReturnValue({branches:[branch('branch_main','Main',true)],branchStocks:[{branchId:'branch_main',productId:'percent',quantity:1000}],branchQuantity:()=>1000,customerVehicles:[]});
    const user=userEvent.setup();renderWithProviders(<POSPage/>);for(let i=0;i<3;i++)await user.click(screen.getByTestId('pos-product-tile'));
    await user.click(screen.getByRole('button',{name:'إضافة كود خصم'}));
    await user.type(screen.getByPlaceholderText('أدخل كود الخصم'),'R2P');await user.click(screen.getByRole('button',{name:'تطبيق'}));
    expect(screen.getByText('الخصم',{exact:true}).closest('label')!.querySelector('input')!).toHaveValue(56.272965);
    expect(screen.getByText('المدفوع',{exact:true}).closest('label')!.querySelector('input')!).toHaveValue(183.697035);
  });

  it("TC-COMP-POS-001 — a cashier restricted to a branch sees it as a fixed badge, not a switcher", () => {
    const branches = [branch("branch_main", "الفرع الرئيسي", true), branch("branch_2", "فرع المعادي")];
    setupMocks(cashier("branch_2"), branches);

    renderWithProviders(<POSPage />);

    expect(screen.getByText("الفرع:")).toBeInTheDocument();
    expect(screen.getByText("فرع المعادي")).toBeInTheDocument();
    // Locked to one branch — no dropdown to switch away from it.
    expect(screen.queryByRole("combobox", { name: "" })).not.toBeInTheDocument();
    const branchRow = screen.getByText("الفرع:").parentElement!;
    expect(branchRow.querySelector("select")).not.toBeInTheDocument();
  });

  it("TC-COMP-POS-002 — an unrestricted cashier with 2+ branches gets a real branch switcher", () => {
    const branches = [branch("branch_main", "الفرع الرئيسي", true), branch("branch_2", "فرع المعادي")];
    setupMocks(cashier(undefined), branches);

    renderWithProviders(<POSPage />);

    expect(screen.getByText("الفرع:")).toBeInTheDocument();
    const branchRow = screen.getByText("الفرع:").parentElement!;
    const select = branchRow.querySelector("select");
    expect(select).toBeInTheDocument();
    expect(select).toHaveValue("branch_main");
    expect(select!.querySelectorAll("option")).toHaveLength(2);
  });

  it.each(["أحمد", "CUS-0007"])("shows the customer's phone below their name when searching by %s", async query => {
    setupMocks(cashier(), [branch("branch_main", "الفرع الرئيسي", true)]);
    mockUseCatalog.mockReturnValue({ products: [], customers: [
      { id: "customer-7", name: "أحمد محمود", code: "CUS-0007", phone: "01009092374" },
      { id: "customer-8", name: "عمرو", code: "CUS-0008", phone: "01111111111" },
    ], drivers: [], updateCustomer: vi.fn() });
    const user = userEvent.setup();
    renderWithProviders(<POSPage />);
    await user.click(within(screen.getByTestId("pos-customer-select")).getByRole("button", { name: "اختر العميل..." }));
    await user.type(screen.getByPlaceholderText("ابحث باسم العميل أو الكود أو الموبايل..."), query);
    const option = screen.getByRole("button", { name: "أحمد محمود 01009092374" });
    expect(within(option).getByText("01009092374")).toBeVisible();
    expect(within(option).getByText("أحمد محمود").parentElement).toHaveClass("flex-col");
    await user.click(option);
    expect(within(screen.getByTestId("pos-customer-select")).getByRole("button", { name: "أحمد محمود" })).toBeVisible();
  });
});
