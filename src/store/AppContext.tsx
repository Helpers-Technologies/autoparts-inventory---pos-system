import { invoiceEditLock, isOnlyInvoiceNotesPatch } from "@partflow/invoice-edit-protection";
import { calculateSalesTotals } from "@partflow/sales-totals";
import { assertWalkInSale, WALK_IN_CUSTOMER } from "@partflow/pos-walk-in";
import { canApplyDebtFirst } from "@partflow/sales-return-settlement";
import { assertAdditionalInventoryUnits, captureLineUnit, receivePurchaseLines, saleLineCost, editedSaleLineCost, stockAdjustment, inventoryValue, purchaseReturnValuation, lineBaseUnits, lineUnitBaseQuantity, stockBaseUnits, changeStockBaseUnits, changeBranchLines, adjustmentBranches } from "@partflow/inventory-units";
import { decimalMoneySum, decimalMoneyNumber, moneyAdd, moneySubtract, moneySum, moneyMultiply, splitSalesTender } from "@partflow/decimal-money";
import { validateReturnLines, salesReturnSubtotal, salesReturnUnitPrice, salesReturnVatAllocation, sameFinancialValue } from "../lib/returnValidation";
import { returnBranchStocks } from "../lib/returnBranchStock";
import { getSalesRefundPayments } from "../lib/salesRefund";
import { assertCustomerPhoneAvailable, normalizeCustomerPhone } from "@partflow/customer-phone";
import { assertPaymentMethodAvailable } from "../lib/format";
import { reconcileShiftPayments } from "../lib/shiftReconciliation";
import { assertMoney, financialErrorMessage } from "../lib/moneySafety";
import { assertSalesPaymentTermsEditable } from "../lib/salesPaymentTerms";
import { calculateDeliverySettlement } from "@partflow/delivery-settlement";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SetStateAction,
} from "react";
import type {
  AuditAction,
  AuditLog,
  AuditSnapshot,
  CashEntry,
  Customer,
  Product,
  PurchaseInvoice,
  Quotation,
  SalesInvoice,
  Settings,
  Stocktake,
  StocktakeItem,
  StockMovement,
  Supplier,
  AppUser,
  SalesReturn,
  PurchaseReturn,
  Driver,
  CommissionTier,
  CommissionType,
  LicenseStatus,
  ID,
  InvoiceLine,
  LoginResult,
  OfflineEmployee,
  OfflineEmployeeTransaction,
  OfflineEmployeeTransactionType,
  CashierShift,
  Branch,
  BranchStock,
  SalesCommitEffects,
} from "../types";
import { lsClearAll, lsGet, lsLoadCollection, lsRemove, lsSet, lsSetAwait, lsSetBatch, lsSetBatchAwait, lsCommitSaleAwait, reloadStorageCache, pruneStorageMemoryCache, lsAppend, lsRemoveWhere, lsCount, lsMigrateToOldestFirst, lsIsOldestFirst } from "../lib/storage";
import { clearPendingInvoice, financialInvoiceCreateError, invoiceOperationKey, sendInvoiceCreate, type InvoiceCreateKind } from "../lib/invoiceOperation";
import { hashPassword, verifyFallbackPassword } from "../lib/auth";
import { normalizeUser } from "../lib/permissions";
import { FEATURES, isAllowedByLicense, isFeatureEnabled } from "../lib/features";
import { formatSupplierCode, nextSupplierCodeFromExisting } from "../lib/codes";
import {
  seedCashEntries,
  seedCustomers,
  seedProducts,
  seedPurchaseInvoices,
  seedSalesInvoices,
  seedSettings,
  seedStockMovements,
  seedSuppliers,
  seedUsers,
} from "../data/seed";
import {
  AUTO_PARTS_STARTER_CATALOG_VERSION,
  mergeAutoPartsStarterCatalog,
} from "../data/autoPartsStarterCatalog";
import { localISODate, todayISO, uid } from "../lib/utils";
import { buildXlsx } from "../lib/xlsx";
import { phase9Mark } from "../lib/phase9Profile";
import { isAutoBackupDue, backupFileName, startAutoBackupChecks } from "../lib/backupSchedule";
import {
  computeStatus,
  applyPieceDeduction,
  applyPieceAddition,
  settleSalesInvoiceReturn,
  settlePurchaseInvoiceReturn,
  quotationConversionFields,
  employeeCollectedCash,
  employeeCommission,
  employeeCollectedCashBatch,
  recomputeSalesInvoiceAfterEdit,
  recomputePurchaseInvoiceAfterEdit,
  computeShiftSummary,
  applyWeightedAverageCostDelta,
  requiresCreditSalesFeature,
  normalizeInitialSalesPayment,
} from "./_pure";
import { registerProductOptionLabels } from "../lib/format";
import { resolveProductOptions } from "../lib/productOptions";
import { SettingsContext } from "./SettingsContext";
import { AuditLogContext } from "./AuditLogContext";
import { ShiftsContext } from "./ShiftsContext";
import { AuthContext, type AuthState, type UpdateCurrentUserProfileResult } from "./AuthContext";
import { CatalogContext, type CatalogContextValue } from "./CatalogContext";
import { InvoicingContext } from "./InvoicingContext";
import { ReportingContext } from "./ReportingContext";
import { UsersContext } from "./UsersContext";
import { VehicleCatalogProvider } from "./VehicleCatalogContext";
import { AutoPartsProProvider } from "./AutoPartsProContext";
import { ShippingProvider } from "./ShippingContext";
import {
  DEFERRED_COLLECTIONS,
  HydrationContext,
  type CollectionHydrationState,
  type DeferredCollection,
} from "./HydrationContext";
import { hasAuxiliaryPersistenceOwners, shutdownPersistenceEntries, stateOwnedPersistenceEntries } from "./persistenceBoundaries";
import { DEFAULT_BRANCHES, reconcileBranchStocks } from "./AutoPartsProContext";
import { adoptCommittedStorageRows, withPendingPersistenceCollections, type FinancialMutationProof } from "../lib/storage";
import { pendingPaymentCommand } from "../lib/paymentOperation";
import type { MobileStockOp, MobileStockCommitResult } from "../features/mobile/mobileStockOps";

// Canonical cash entries retain exact decimal text aggregation; this is its read-only Number view.
const cashAggregate = (values: number[]) => decimalMoneyNumber(decimalMoneySum(values));

interface AppState {
  auth: AuthState;
  licenseStatus: LicenseStatus | null;
  isDesktop: boolean;
  ownerExists: boolean;
  ownerCheckPending: boolean;
  settings: Settings;
  products: Product[];
  suppliers: Supplier[];
  customers: Customer[];
  purchaseInvoices: PurchaseInvoice[];
  salesInvoices: SalesInvoice[];
  /**
   * The stock-movement ledger AS CURRENTLY CACHED — empty until a screen calls
   * `hydrateStockMovements`. It is not loaded at startup: at 316,000 records
   * it is over half of what the renderer would otherwise pull across IPC
   * before it can paint, to serve two screens.
   */
  stockMovements: StockMovement[];
  /** True once the ledger has been loaded into `stockMovements`. */
  stockMovementsHydrated: boolean;
  /** Loads the whole ledger, newest-first, and returns it. */
  hydrateStockMovements: () => Promise<StockMovement[]>;
  /** How many movements exist, without reading any of them. */
  stockMovementCount: () => number;
  cashEntries: CashEntry[];
  nextProductCode: number;
  nextSupplierCode: number;
  nextCustomerCode: number;
  users: AppUser[];
  currentUser: AppUser | null;
  salesReturns: SalesReturn[];
  purchaseReturns: PurchaseReturn[];
  drivers: Driver[];
  auditLogs: AuditLog[];
  quotations: Quotation[];
  stocktakes: Stocktake[];
  shifts: CashierShift[];
  activeShift: CashierShift | null;
}

interface AppActions {
  login: (username: string, password: string) => Promise<LoginResult>;
  logout: () => void;
  refreshLicenseStatus: () => Promise<LicenseStatus | null>;
  activateLicense: (serial: string) => Promise<{ ok: boolean; status: LicenseStatus }>;
  createOwner: (username: string, password: string, prepareMigration?: boolean) => Promise<boolean>;
  resetDemo: () => void;
  updateSettings: (patch: Partial<Settings>) => void;

  // Shifts
  openShift: (opts: { openingCash: number | string; note?: string; branchId?: string; branchName?: string }) => CashierShift;
  closeShift: (shiftId: ID, closingCashActual: number | string, note?: string, paymentActuals?: CashierShift["closingPaymentMethodActuals"]) => Promise<CashierShift>;
  getShiftSummary: (shiftId: ID) => CashierShift;

  // Users
  addUser: (u: Omit<AppUser, "id" | "createdAt">) => AppUser;
  updateUser: (id: string, patch: Partial<AppUser>) => void;
  updateCurrentUserProfile: (patch: {
    name: string;
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<UpdateCurrentUserProfileResult>;
  deleteUser: (id: string) => boolean;

  // Products
  addProduct: (p: Omit<Product, "id" | "createdAt">) => Product;
  updateProduct: (id: string, patch: Partial<Product>) => void;
  deleteProduct: (id: string) => boolean;
  adjustStock: CatalogContextValue["adjustStock"];

  applyMobileStockOps: (ops: MobileStockOp[]) => Promise<MobileStockCommitResult>;

  // Suppliers
  addSupplier: (s: Omit<Supplier, "id" | "createdAt">) => Supplier;
  updateSupplier: (id: string, patch: Partial<Supplier>) => void;
  deleteSupplier: (id: string) => boolean;
  addCommissionTier: (supplierId: string, tier: Omit<CommissionTier, "id">) => void;
  updateCommissionTier: (supplierId: string, tierId: string, patch: Partial<CommissionTier>) => void;
  deleteCommissionTier: (supplierId: string, tierId: string) => void;

  // Customers
  addCustomer: (c: Omit<Customer, "id" | "createdAt">) => Customer;
  updateCustomer: (id: string, patch: Partial<Customer>) => void;
  deleteCustomer: (id: string) => boolean;

  // Drivers
  addDriver: (d: Omit<Driver, "id" | "createdAt">) => Driver;
  updateDriver: (id: string, patch: Partial<Driver>) => void;
  deleteDriver: (id: string) => boolean;

  // Purchase invoices
  addPurchaseInvoice: (
    inv: Omit<PurchaseInvoice, "id" | "createdAt" | "status" | "remaining">
  ) => PurchaseInvoice;
  addPurchaseInvoiceAwait: (inv: Omit<PurchaseInvoice, "id" | "createdAt" | "status" | "remaining">) => Promise<PurchaseInvoice>;
  updatePurchaseInvoice: (
    id: string,
    patch: { lines: InvoiceLine[]; date: string; notes?: string }
  ) => void;
  recordPurchasePayment: (id: string, amount: number, paymentMethod?: import("../types").PaymentMethod, notes?: string) => Promise<import("../types").DurablePaymentReceipt | undefined>;
  deletePurchaseInvoice: (id: string) => boolean;

  // Sales invoices
  addSalesInvoice: (
    inv: Omit<SalesInvoice, "id" | "createdAt" | "status" | "remaining">,
    effects?: SalesCommitEffects,
  ) => Promise<SalesInvoice>;
  updateSalesInvoice: (
    id: string,
    patch: Omit<SalesInvoice, "id" | "createdAt" | "customerId" | "customerName" | "status" | "remaining">
  ) => void;
  recordSalesReceipt: (id: string, amount: number, paymentMethod?: import("../types").PaymentMethod, notes?: string) => Promise<import("../types").DurablePaymentReceipt | undefined>;
  settleDeliveryOrderCod: (orderId: string, paymentMethod: import("../types").PaymentMethod) => Promise<import("../types").DeliverySettlementResult>;
  cancelSalesInvoice: (id: string, refundMode?: "cash" | "credit") => void;
  deleteSalesInvoice: (id: string) => boolean;
  settleSupplierDues: (supplierId: string) => number;

  // Returns
  addSalesReturn: (
    r: Omit<SalesReturn, "id" | "createdAt" | "returnNumber">
  ) => SalesReturn;
  addPurchaseReturn: (
    r: Omit<PurchaseReturn, "id" | "createdAt" | "returnNumber">
  ) => PurchaseReturn;

  // Stocktakes
  addStocktake: (s: Omit<Stocktake, "id" | "createdAt" | "status">) => Stocktake;
  updateStocktakeItems: (stocktakeId: string, items: StocktakeItem[]) => void;
  applyStocktake: (stocktakeId: string, counts?: import("../types").StocktakeItem[]) => void;
  deleteStocktake: (stocktakeId: string) => void;

  // Quotations
  addQuotation: (q: Omit<Quotation, "id" | "createdAt" | "status">) => Quotation;
  updateQuotation: (
    id: string,
    patch: Pick<
      import("../types").Quotation,
      | "date"
      | "validUntil"
      | "customerId"
      | "customerName"
      | "customerVehicleId"
      | "vehicleLabel"
      | "branchId"
      | "branchName"
      | "priceTierId"
      | "priceTierName"
      | "lines"
      | "total"
      | "discount"
      | "notes"
    >
  ) => void;
  convertQuotation: (
    quotationId: string,
    opts: {
      invoiceNumber: string;
      date: string;
      paymentType: import("../types").SalesPaymentType;
      priceType: import("../types").SalesPriceType;
      amountReceived: number;
      paymentDueDate?: string;
      driverId?: string;
      driverName?: string;
    },
    effects?: Omit<SalesCommitEffects, "quotationId">,
  ) => Promise<SalesInvoice>;
  deleteQuotation: (id: string) => void;

  // Cashbox
  addCashEntry: (
    entry: Omit<CashEntry, "id"> & { id?: string }
  ) => CashEntry;
  addCashEntryAwait: (entry: Parameters<AppActions["addCashEntry"]>[0]) => Promise<CashEntry>;

  // Audit-log restore
  restoreDeletedInvoice: (auditId: string) => boolean;

  // Derived
  currentCashBalance: () => number;
  customerBalance: (customerId: string) => number;
  customerCredit: (customerId: string) => number;
  supplierBalance: (supplierId: string) => number;
  supplierCredit: (supplierId: string) => number;
  calculateSupplierCommission: (supplierId: string) => {
    tierId: string;
    threshold: number;
    periodDays: number;
    totalPurchases: number;
    earned: number;
    commissionType: CommissionType;
    commissionValue: number;
  }[];
  employeeSalesStats: (userId: ID, month: string) => {
    totalCollected: number;
    commissionEarned: number;
    commissionPct: number;
    target: number;
    salary: number;
    totalEarnings: number;
    monthLabel: string;
  };
  /** Batched employeeSalesStats — call once with every userId instead of once per employee (avoids re-scanning invoices/cash entries per employee). */
  employeeSalesStatsBatch: (userIds: ID[], month: string) => Map<ID, {
    totalCollected: number;
    commissionEarned: number;
    commissionPct: number;
    target: number;
    salary: number;
    totalEarnings: number;
    monthLabel: string;
  }>;

  // Backup & Import
  // `passphrase` (optional) protects a MANUAL export with a user secret (v2
  // envelope). Omit it for the app-key path used by silent folder backups.
  exportBackup: (passphrase?: string) => Promise<boolean>;
  importBackup: (file: File, passphrase?: string) => Promise<boolean>;
  backupToPath: (dirOverride?: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  exportToExcel: (dataType: "products" | "customers" | "suppliers" | "sales" | "purchases" | "stock" | "supplierDues" | "customerDues" | "commissions") => void;
}

type AppContextValue = AppState & AppActions;

const AppContext = createContext<AppContextValue | null>(null);

function monthsBetween(start?: string | null, end?: string | null): number {
  if (!start || !end) return 0;
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return 0;
  // Calendar months, rounded to the nearest month by day-of-month — a
  // 12-calendar-month license shows exactly 12 (the old ÷30-days approximation
  // drifted on long subscriptions).
  let months =
    (endDate.getFullYear() - startDate.getFullYear()) * 12 +
    (endDate.getMonth() - startDate.getMonth());
  const dayDelta = endDate.getDate() - startDate.getDate();
  if (dayDelta < -15) months -= 1;
  else if (dayDelta > 15) months += 1;
  return Math.max(0, months);
}

function applyLicenseSettings(settings: Settings, status: LicenseStatus | null): Settings {
  if (!status?.license) return settings;
  const license = status.license;
  return {
    ...settings,
    subscriptionType: license.subscriptionType,
    subscriptionStartDate: license.subscriptionStartDate?.slice(0, 10) || settings.subscriptionStartDate,
    subscriptionMonths:
      license.subscriptionType === "limited"
        ? monthsBetween(license.subscriptionStartDate, license.subscriptionExpiresAt)
        : 0,
    warrantyType: license.warrantyExpiresAt ? "limited" : "none",
    warrantyStartDate: license.warrantyStartDate?.slice(0, 10) || "",
    warrantyMonths: monthsBetween(license.warrantyStartDate, license.warrantyExpiresAt),
  };
}

function redactUserPasswordHashes(users: AppUser[]): AppUser[] {
  return users.map(({ passwordHash: _passwordHash, ...user }) => ({
    ...user,
    passwordHash: "[REDACTED]",
  }));
}

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 60 * 1000;
const fallbackLoginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function loginAttemptKey(username: string) {
  return username.trim().toLowerCase();
}

function getRateLimitResult(key: string): LoginResult | null {
  const now = Date.now();
  const entry = fallbackLoginAttempts.get(key);
  if (!entry) return null;
  if (entry.lockedUntil > now) {
    return {
      ok: false,
      error: "rate_limited",
      remainSeconds: Math.ceil((entry.lockedUntil - now) / 1000),
      attemptsRemaining: 0,
    };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    fallbackLoginAttempts.delete(key);
  }
  return null;
}

function registerFailedLogin(key: string): LoginResult {
  const rateLimited = getRateLimitResult(key);
  if (rateLimited) return rateLimited;

  const current = fallbackLoginAttempts.get(key) || { count: 0, lockedUntil: 0 };
  current.count += 1;
  if (current.count >= LOGIN_MAX_ATTEMPTS) {
    current.count = 0;
    current.lockedUntil = Date.now() + LOGIN_LOCKOUT_MS;
    fallbackLoginAttempts.set(key, current);
    return {
      ok: false,
      error: "rate_limited",
      remainSeconds: Math.ceil(LOGIN_LOCKOUT_MS / 1000),
      attemptsRemaining: 0,
    };
  }

  fallbackLoginAttempts.set(key, current);
  return {
    ok: false,
    error: "invalid_credentials",
    attemptsRemaining: Math.max(0, LOGIN_MAX_ATTEMPTS - current.count),
  };
}

type LegacyProduct = Omit<Product, "wholesalePrice" | "retailPrice"> &
  Partial<Pick<Product, "wholesalePrice" | "retailPrice">> & {
    sellingPrice?: number;
  };

function normalizeProduct(product: LegacyProduct): Product {
  const wholesalePrice = product.wholesalePrice ?? product.sellingPrice ?? 0;
  const retailPrice =
    product.retailPrice ?? Math.round(wholesalePrice * 1.12 * 100) / 100;
  const {
    sellingPrice: _legacySellingPrice,
    wholesalePrice: _wholesalePrice,
    retailPrice: _retailPrice,
    ...rest
  } = product;
  void _legacySellingPrice;
  void _wholesalePrice;
  void _retailPrice;
  return {
    ...rest,
    partNumber: rest.partNumber?.trim() || rest.barcode?.trim() || rest.code,
    oemNumbers: Array.isArray(rest.oemNumbers)
      ? rest.oemNumbers.map((value) => String(value).trim()).filter(Boolean)
      : [],
    condition: rest.condition ?? "new",
    wholesalePrice,
    retailPrice,
  };
}

function loadProductsWithStarterCatalog(allowCatalogInstall = true): Product[] {
  const persisted = lsGet<LegacyProduct[] | null>("products", null);
  const stored = (persisted ?? seedProducts).map(normalizeProduct);
  // Installing a new starter-catalog revision mutates the real product list.
  // An employee who merely signs in must not inherit product.add authority
  // from this startup convenience; the next owner session performs it.
  if (!allowCatalogInstall) return stored;
  const installedVersion = lsGet<number>("autoPartsStarterCatalogVersion", 0);
  if (installedVersion >= AUTO_PARTS_STARTER_CATALOG_VERSION) return stored;
  // Version 0 plus an established product collection means the shop predates
  // the managed starter-catalog marker. Injecting sample stock during login is
  // an unexpected business mutation; only brand-new stores or previously
  // managed starter catalogs may receive catalog additions automatically.
  if (installedVersion === 0 && persisted && persisted.length > 0) return stored;
  return mergeAutoPartsStarterCatalog(stored, seedProducts);
}

type LegacySalesInvoice = Omit<SalesInvoice, "priceType"> &
  Partial<Pick<SalesInvoice, "priceType">>;

function normalizeSalesInvoice(invoice: LegacySalesInvoice): SalesInvoice {
  const priceType = invoice.priceType === "retail" ? "retail" : "wholesale";
  return {
    ...invoice,
    priceType,
    lines: invoice.lines.map((line) => ({
      ...line,
      priceType: line.priceType ?? (line.isRetailUnit ? "retail" : priceType),
    })),
  };
}

function applySalesLinesToProductStock(
  product: Product,
  lines: Pick<InvoiceLine, "quantity" | "isRetailUnit" | "unitConversion">[],
  mode: "deduct" | "add"
): Product {
  if (lines.length === 0) return product;
  if (lines.some(line => line.unitConversion)) {
    const delta = moneySum(lines.map(line => lineBaseUnits(product, line)));
    return changeStockBaseUnits(product, product, mode === "add" ? delta : -delta);
  }

  if (product.piecesPerUnit) {
    const wholeQty = lines
      .filter((line) => !line.isRetailUnit)
      .reduce((sum, line) => sum + line.quantity, 0);
    const pieceQty = lines
      .filter((line) => line.isRetailUnit)
      .reduce((sum, line) => sum + line.quantity, 0);

    let updated = { ...product };
    if (mode === "add") {
      if (wholeQty > 0) updated = { ...updated, quantity: updated.quantity + wholeQty };
      if (pieceQty > 0) updated = { ...updated, ...applyPieceAddition(updated, pieceQty) };
    } else {
      if (wholeQty > 0) updated = { ...updated, quantity: Math.max(0, updated.quantity - wholeQty) };
      if (pieceQty > 0) updated = { ...updated, ...applyPieceDeduction(updated, pieceQty) };
    }
    return updated;
  }

  const totalQty = lines.reduce((sum, line) => sum + line.quantity, 0);
  return {
    ...product,
    quantity: mode === "add"
      ? product.quantity + totalQty
      : Math.max(0, product.quantity - totalQty),
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const isDesktop = Boolean(window.desktopAPI);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(
    () =>
      isDesktop
        ? null
        : {
          state: "active",
          machineCode: "WEB-DEVELOPMENT",
          machineHash: "WEB-DEVELOPMENT",
        }
  );
  const [auth, setAuth] = useState<AuthState>({ isAuthenticated: false });
  // Desktop providers mount before a storage session exists. No persisted
  // state may be flushed until the post-auth cache reload has completed and
  // every AppProvider collection has been hydrated from that snapshot.
  const [desktopStorageHydrated, setDesktopStorageHydrated] = useState(!isDesktop);
  const [isLocked, setIsLocked] = useState(false);
  const screenLockRevocation = useRef<Promise<unknown> | null>(null);
  const [desktopOwnerExists, setDesktopOwnerExists] = useState<boolean | null>(
    () => (isDesktop ? null : false)
  );
  const [settings, setSettings] = useState<Settings>(() =>
    lsGet<Settings>("settings", seedSettings)
  );
  const advancedSecurityEnabled = isFeatureEnabled("advancedSecurity", settings, licenseStatus?.license ?? null);
  const [products, setProducts] = useState<Product[]>(() =>
    // Desktop providers mount before an authenticated storage snapshot exists.
    // Seeding that transient render with runtime-generated demo product IDs can
    // leak those IDs into auxiliary branch-stock reconciliation before login.
    isDesktop ? [] : loadProductsWithStarterCatalog()
  );
  const [suppliers, setSuppliers] = useState<Supplier[]>(() =>
    lsGet<Supplier[]>("suppliers", seedSuppliers)
  );
  const [customers, setCustomerState] = useState<Customer[]>(() =>
    isDesktop ? [] : lsGet<Customer[]>("customers", seedCustomers)
  );
  // Bulk imports and sequential actions must see customers created earlier in
  // the same event, before React commits the next render.
  const customersRef = useRef(customers);
  const setCustomers = useCallback((updater: Customer[] | ((current: Customer[]) => Customer[])) => {
    const next = typeof updater === "function" ? updater(customersRef.current) : updater;
    customersRef.current = next;
    setCustomerState(next);
  }, []);
  const [purchaseInvoices, setPurchaseInvoicesState] = useState<PurchaseInvoice[]>(
    () => isDesktop ? [] : lsGet<PurchaseInvoice[]>("purchaseInvoices", seedPurchaseInvoices)
  );
  const [salesInvoices, setSalesInvoicesState] = useState<SalesInvoice[]>(() =>
    (isDesktop ? [] : lsGet<LegacySalesInvoice[]>("salesInvoices", seedSalesInvoices)).map(
      normalizeSalesInvoice
    )
  );
  // The stock-movement ledger is NOT loaded at startup.
  //
  // It is the largest collection by a wide margin — 316,000 records on a
  // five-year shop, over half of everything the renderer would otherwise pull
  // across IPC before it can paint — and it is read by exactly two screens.
  // Holding it in state cost every user several seconds of every launch to
  // serve a page almost none of them open.
  //
  // So this array is a CACHE of the ledger, empty until a screen asks for it.
  // Writes go to storage through the ledger helpers below and only touch this
  // array when it happens to be populated. Nothing reads it directly expecting
  // the full history — `hydrateStockMovements` is how you get that.
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [stockMovementsHydrated, setStockMovementsHydrated] = useState(false);
  const [cashEntries, setCashEntriesState] = useState<CashEntry[]>(() =>
    isDesktop ? [] : lsGet<CashEntry[]>("cashEntries", seedCashEntries)
  );
  const [nextProductCode, setNextProductCode] = useState<number>(() =>
    lsGet<number>("nextProductCode", 1000)
  );
  const [nextSupplierCode, setNextSupplierCode] = useState<number>(() => {
    const storedSuppliers = lsGet<Supplier[]>("suppliers", seedSuppliers);
    return Math.max(
      lsGet<number>("nextSupplierCode", 1),
      nextSupplierCodeFromExisting(storedSuppliers)
    );
  });
  const [nextCustomerCode, setNextCustomerCode] = useState<number>(() =>
    lsGet<number>("nextCustomerCode", 1)
  );
  const [users, setUsers] = useState<AppUser[]>(() =>
    lsGet<AppUser[]>("users", seedUsers).map(normalizeUser)
  );
  const [salesReturns, setSalesReturns] = useState<SalesReturn[]>(() =>
    isDesktop ? [] : lsGet<SalesReturn[]>("salesReturns", [])
  );
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>(() =>
    isDesktop ? [] : lsGet<PurchaseReturn[]>("purchaseReturns", [])
  );
  const [drivers, setDrivers] = useState<Driver[]>(() => lsGet("drivers", []));
  const [offlineEmployees, setOfflineEmployees] = useState<OfflineEmployee[]>(() => lsGet<OfflineEmployee[]>("offlineEmployees", []));
  const [offlineTransactions, setOfflineTransactions] = useState<OfflineEmployeeTransaction[]>(() => lsGet<OfflineEmployeeTransaction[]>("offlineTransactions", []));
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => lsGet<AuditLog[]>("auditLogs", []));
  const [quotations, setQuotations] = useState<Quotation[]>(() => isDesktop ? [] : lsGet<Quotation[]>("quotations", []));
  const [stocktakes, setStocktakes] = useState<Stocktake[]>(() => lsGet<Stocktake[]>("stocktakes", []));
  const [shifts, setShifts] = useState<CashierShift[]>(() => lsGet<CashierShift[]>("shifts", []));
  // Keep a ref to the latest state so the auto-backup timer can read it without
  // being listed as a dependency (avoids re-scheduling the interval on every change).
  const liveStateRef = useRef({
    settings, products, suppliers, customers, purchaseInvoices, salesInvoices,
    stockMovements, cashEntries, nextProductCode, nextSupplierCode, nextCustomerCode, users,
    salesReturns, purchaseReturns, drivers, auditLogs, quotations, stocktakes, shifts,
    offlineEmployees, offlineTransactions,
  });
  const setPurchaseInvoices = useCallback((update: SetStateAction<PurchaseInvoice[]>) => {
    const next = typeof update === "function" ? update(liveStateRef.current.purchaseInvoices) : update;
    liveStateRef.current.purchaseInvoices = next;
    setPurchaseInvoicesState(next);
  }, []);
  const setSalesInvoices = useCallback((update: SetStateAction<SalesInvoice[]>) => {
    const next = typeof update === "function" ? update(liveStateRef.current.salesInvoices) : update;
    liveStateRef.current.salesInvoices = next;
    setSalesInvoicesState(next);
  }, []);
  const setCashEntries = useCallback((update: SetStateAction<CashEntry[]>) => {
    const next = typeof update === "function" ? update(liveStateRef.current.cashEntries) : update;
    liveStateRef.current.cashEntries = next;
    setCashEntriesState(next);
  }, []);
  const initialDeferredState = Object.fromEntries(
    DEFERRED_COLLECTIONS.map((key) => [key, isDesktop ? "unloaded" : "loaded"]),
  ) as Record<DeferredCollection, CollectionHydrationState>;
  const [collectionState, setCollectionState] = useState(initialDeferredState);
  const unloadedDeferredKeysRef = useRef<Set<string>>(
    new Set(isDesktop ? DEFERRED_COLLECTIONS : []),
  );
  const hydrationPromisesRef = useRef(
    new Map<DeferredCollection, Promise<boolean>>(),
  );
  const currentUserRef = useRef<AppUser | null>(null);
  // BUG-01: code counters mirrored in refs so several add* calls inside ONE
  // event handler (CSV bulk import) each get a distinct code — the state value
  // alone is frozen for the whole render. Synced back whenever state changes
  // externally (login load, backup import, demo reset).
  const nextProductCodeRef = useRef(nextProductCode);
  const nextSupplierCodeRef = useRef(nextSupplierCode);
  const nextCustomerCodeRef = useRef(nextCustomerCode);
  useEffect(() => {
    nextProductCodeRef.current = nextProductCode;
  }, [nextProductCode]);
  useEffect(() => {
    nextSupplierCodeRef.current = nextSupplierCode;
  }, [nextSupplierCode]);
  useEffect(() => {
    nextCustomerCodeRef.current = nextCustomerCode;
  }, [nextCustomerCode]);

  const logAudit = useCallback((action: AuditAction, entityLabel: string, details?: string, snapshot?: AuditSnapshot, overrideUser?: AppUser) => {
    const user = overrideUser || currentUserRef.current;
    if (!user) return;
    const entry: AuditLog = {
      id: uid("audit"),
      action,
      entityLabel,
      userId: user.id,
      userName: user.name,
      timestamp: new Date().toISOString(),
      details,
      snapshot,
    };
    setAuditLogs((list) => [entry, ...list].slice(0, 1000));
  }, []);

  const loadStoredStateFromDesktop = useCallback((allowCatalogInstall = false) => {
    phase9Mark("app-context-hydration-start");
    const storedSettings = lsGet<Settings>("settings", seedSettings);
    phase9Mark("hydrate-settings-complete");
    setSettings(applyLicenseSettings(storedSettings, licenseStatus));
    setProducts(loadProductsWithStarterCatalog(allowCatalogInstall));
    phase9Mark("hydrate-products-complete");
    const storedSuppliers = lsGet<Supplier[]>("suppliers", seedSuppliers);
    setSuppliers(storedSuppliers);
    // Suppliers are a legacy single-row collection. Unlike chunked arrays,
    // lsGet cannot establish its persisted reference automatically. Adopt the
    // exact hydrated array so a later unrelated state change does not rewrite
    // unchanged suppliers and invalidate their authoritative query projection.
    adoptCommittedStorageRows({}, { suppliers: storedSuppliers });
    phase9Mark("hydrate-suppliers-complete");
    setCustomers([]);
    phase9Mark("hydrate-customers-complete");
    setPurchaseInvoices([]);
    setSalesInvoices([]);
    // The ledger is loaded on demand, not at startup — see the state declaration.
    setStockMovements([]);
    setStockMovementsHydrated(false);
    setCashEntries([]);
    setNextProductCode(lsGet<number>("nextProductCode", 1000));
    setNextSupplierCode(
      Math.max(
        lsGet<number>("nextSupplierCode", 1),
        nextSupplierCodeFromExisting(storedSuppliers)
      )
    );
    setNextCustomerCode(lsGet<number>("nextCustomerCode", 1));
    setUsers(lsGet<AppUser[]>("users", []).map(normalizeUser));
    setSalesReturns([]);
    setPurchaseReturns([]);
    setDrivers(lsGet<Driver[]>("drivers", []));
    setOfflineEmployees(lsGet<OfflineEmployee[]>("offlineEmployees", []));
    setOfflineTransactions(lsGet<OfflineEmployeeTransaction[]>("offlineTransactions", []));
    setAuditLogs(lsGet<AuditLog[]>("auditLogs", []));
    setQuotations([]);
    setStocktakes(lsGet<Stocktake[]>("stocktakes", []));
    setShifts(lsGet<CashierShift[]>("shifts", []));
    unloadedDeferredKeysRef.current = new Set(DEFERRED_COLLECTIONS);
    setCollectionState(Object.fromEntries(
      DEFERRED_COLLECTIONS.map((key) => [key, "unloaded"]),
    ) as Record<DeferredCollection, CollectionHydrationState>);
    phase9Mark("app-context-hydration-complete");
  }, [licenseStatus, setCustomers, setCashEntries, setPurchaseInvoices, setSalesInvoices]);

  const hydrateCollections = useCallback(async (
    requested: readonly DeferredCollection[],
    strict = false,
  ): Promise<boolean> => {
    const loadOne = (key: DeferredCollection): Promise<boolean> => {
      if (!unloadedDeferredKeysRef.current.has(key)) return Promise.resolve(true);
      const existing = hydrationPromisesRef.current.get(key);
      if (existing) return strict ? existing.then(async (ok) => {
        if (!ok) return false;
        try { await lsLoadCollection(key, { strict: true }); return true; } catch { return false; }
      }) : existing;
      const task = (async () => {
        setCollectionState((current) => ({ ...current, [key]: "loading" }));
        try {
          await lsLoadCollection(key, { strict });
          switch (key) {
            case "customers": setCustomers(lsGet<Customer[]>(key, [])); break;
            case "salesInvoices":
              setSalesInvoices(lsGet<LegacySalesInvoice[]>(key, []).map(normalizeSalesInvoice));
              break;
            case "purchaseInvoices": setPurchaseInvoices(lsGet<PurchaseInvoice[]>(key, [])); break;
            case "cashEntries": setCashEntries(lsGet<CashEntry[]>(key, [])); break;
            case "salesReturns": {
              const rows = lsGet<SalesReturn[]>(key, []);
              liveStateRef.current.salesReturns = rows;
              setSalesReturns(rows);
              break;
            }
            case "purchaseReturns": setPurchaseReturns(lsGet<PurchaseReturn[]>(key, [])); break;
            case "quotations": setQuotations(lsGet<Quotation[]>(key, [])); break;
          }
          unloadedDeferredKeysRef.current.delete(key);
          setCollectionState((current) => ({ ...current, [key]: "loaded" }));
          return true;
        } catch {
          setCollectionState((current) => ({ ...current, [key]: "error" }));
          return false;
        } finally {
          hydrationPromisesRef.current.delete(key);
        }
      })();
      hydrationPromisesRef.current.set(key, task);
      return task;
    };
    const results = await Promise.all([...new Set(requested)].map(loadOne));
    return results.every(Boolean);
  }, [setCustomers, setCashEntries, setPurchaseInvoices, setSalesInvoices]);

  const areCollectionsLoaded = useCallback(
    (requested: readonly DeferredCollection[]) => requested.every(
      (key) => !unloadedDeferredKeysRef.current.has(key),
    ),
    [],
  );

  const clearDesktopRendererState = useCallback(() => {
    setSettings(applyLicenseSettings(seedSettings, licenseStatus));
    setProducts(seedProducts.map(normalizeProduct));
    setSuppliers(seedSuppliers);
    setCustomers(seedCustomers);
    setPurchaseInvoices(seedPurchaseInvoices);
    setSalesInvoices(seedSalesInvoices.map(normalizeSalesInvoice));
    setStockMovements(seedStockMovements);
    setCashEntries(seedCashEntries);
    setNextProductCode(1000);
    setNextSupplierCode(nextSupplierCodeFromExisting(seedSuppliers));
    setNextCustomerCode(1);
    setUsers([]);
    setSalesReturns([]);
    setPurchaseReturns([]);
    setDrivers([]);
    setOfflineEmployees([]);
    setOfflineTransactions([]);
    setAuditLogs([]);
    setQuotations([]);
    setStocktakes([]);
    setShifts([]);
  }, [licenseStatus, setCustomers, setCashEntries, setPurchaseInvoices, setSalesInvoices]);

  const refreshLicenseStatus = useCallback(async () => {
    if (!window.desktopAPI?.license) return null;
    const status = await window.desktopAPI.license.getStatus();
    setLicenseStatus(status);
    setSettings((current) => applyLicenseSettings(current, status));
    return status;
  }, []);

  useEffect(() => {
    if (!window.desktopAPI?.license) return;
    void refreshLicenseStatus();

    const unsubscribeRevoked = window.desktopAPI.license.onRevoked(() => {
      void refreshLicenseStatus();
    });

    const unsubscribeRestored = window.desktopAPI.license.onRestored(() => {
      void refreshLicenseStatus();
    });

    const timer = window.setInterval(() => {
      void refreshLicenseStatus();
    }, 60_000);

    return () => {
      unsubscribeRevoked();
      unsubscribeRestored();
      window.clearInterval(timer);
    };
  }, [refreshLicenseStatus]);

  useEffect(() => {
    if (!window.desktopAPI?.setup) return;
    let cancelled = false;
    void window.desktopAPI.setup
      .hasOwner()
      .then((exists) => {
        if (!cancelled) setDesktopOwnerExists(exists);
      })
      .catch(() => {
        if (!cancelled) setDesktopOwnerExists(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // True while state has changed but the 2s-debounced flush hasn't run yet —
  // lets the shutdown handler skip its synchronous full-state write when
  // everything is already persisted.
  const unflushedChangesRef = useRef(false);
  // Hydration populates React from rows that are already durable. Treating
  // that first commit as an edit causes an immediate full serialization of
  // unchanged startup state, blocking the renderer for seconds at scale.
  const skipHydrationFlushRef = useRef(false);
  const saleCommitInFlightRef = useRef(false);
  const saleDurabilityRef = useRef<Promise<boolean> | null>(null);

  // ── Stock-movement ledger ────────────────────────────────────────────
  //
  // Append-only in practice, with deletions only when an invoice is removed.
  // Every write goes straight to storage — touching one chunk, not the whole
  // history — and updates the in-memory cache only when a screen has it open.
  //
  // Each helper falls back to the old whole-array path if storage reports the
  // ledger is not in chunked form (a shop that has not migrated, or one where
  // a pre-chunking backup was just restored). Silently doing nothing there
  // would drop a movement, and a ledger that stops matching its invoices is
  // not discovered until a stocktake months later.

  // Mirrors the cached ledger for code that must read it synchronously — a
  // state updater runs after its caller has returned, so a value captured
  // inside one is not available to the caller that needs it.
  const stockMovementsRef = useRef<StockMovement[]>([]);
  useEffect(() => { stockMovementsRef.current = stockMovements; }, [stockMovements]);

  /**
   * Puts the ledger into chunked, oldest-first form if it is not already.
   *
   * Every write goes through this first. The ledger is no longer part of the
   * debounced flush, so a write that falls back to "just update React state"
   * would never reach disk at all — the movement would exist until the app
   * closed and then be gone, with the invoice that caused it still on file.
   */
  const ensureLedgerReady = useCallback((): boolean => {
    if (lsIsOldestFirst("stockMovements")) return true;
    lsMigrateToOldestFirst<StockMovement>("stockMovements");
    return lsIsOldestFirst("stockMovements");
  }, []);

  const appendStockMovements = useCallback((movements: StockMovement[]) => {
    if (movements.length === 0) return;
    ensureLedgerReady();
    const written = lsAppend("stockMovements", movements);
    setStockMovements((list) => {
      if (!written) return [...movements, ...list];
      // The cache is newest-first for the screens; storage is oldest-first.
      return list.length > 0 ? [...movements.slice().reverse(), ...list] : list;
    });
    if (!written) unflushedChangesRef.current = true;
  }, [ensureLedgerReady]);

  /** Removes an invoice's movements and returns them, for the undo snapshot. */
  const removeStockMovementsByReference = useCallback(
    (referenceId: string): StockMovement[] => {
      ensureLedgerReady();
      const removed = lsRemoveWhere<StockMovement>(
        "stockMovements",
        (m) => m.referenceId === referenceId,
      );
      if (removed === null) {
        // Legacy path: the array in state is authoritative. Read it from the
        // ref rather than from inside the state updater — the updater runs
        // after this function has already returned, so anything captured there
        // would be handed back empty, and the undo snapshot would silently
        // record no movements to restore.
        const taken = stockMovementsRef.current.filter((m) => m.referenceId === referenceId);
        setStockMovements((list) => list.filter((m) => m.referenceId !== referenceId));
        unflushedChangesRef.current = true;
        return taken;
      }
      setStockMovements((list) =>
        list.length > 0 ? list.filter((m) => m.referenceId !== referenceId) : list,
      );
      return removed;
    },
    [ensureLedgerReady],
  );

  /**
   * Loads the whole ledger for the screens that show it.
   *
   * Async because the ledger's chunks are held back from the startup payload
   * and have to be fetched — in one call, not one per chunk.
   */
  const hydrateStockMovements = useCallback(async (): Promise<StockMovement[]> => {
    await lsLoadCollection("stockMovements");
    if (!lsIsOldestFirst("stockMovements")) {
      const migrated = lsMigrateToOldestFirst<StockMovement>("stockMovements");
      if (migrated === null && !lsIsOldestFirst("stockMovements")) {
        throw new Error("stock_movement_migration_failed");
      }
    }
    const all = lsGet<StockMovement[]>("stockMovements", []);
    // Storage keeps oldest-first so appends are cheap; screens want newest.
    const newestFirst = all.slice().reverse();
    setStockMovements(newestFirst);
    setStockMovementsHydrated(true);
    return newestFirst;
  }, []);

  useEffect(() => {
    const adoptTransfer = () => {
      const logs = lsGet<AuditLog[]>("auditLogs", []);
      liveStateRef.current.auditLogs = logs;
      setAuditLogs(logs);
      if (stockMovementsHydrated) void hydrateStockMovements();
    };
    window.addEventListener("partflow:transfer-committed", adoptTransfer);
    return () => window.removeEventListener("partflow:transfer-committed", adoptTransfer);
  }, [hydrateStockMovements, stockMovementsHydrated]);

  const stockMovementCount = useCallback(() => lsCount("stockMovements"), []);
  useLayoutEffect(() => {
    liveStateRef.current = {
      settings, products, suppliers, customers, purchaseInvoices, salesInvoices,
      stockMovements, cashEntries, nextProductCode, nextSupplierCode, nextCustomerCode, users,
      salesReturns, purchaseReturns, drivers, auditLogs, quotations, stocktakes, shifts,
      offlineEmployees, offlineTransactions,
    };
    unflushedChangesRef.current = true;
  }, [settings, products, suppliers, customers, purchaseInvoices, salesInvoices, stockMovements, cashEntries, nextProductCode, nextSupplierCode, nextCustomerCode, users, salesReturns, purchaseReturns, drivers, auditLogs, quotations, stocktakes, shifts, offlineEmployees, offlineTransactions]);

  // Durable flush of the canonical persisted keys, built from liveStateRef so
  // it always reflects the latest state without needing to be re-created on
  // every keystroke. Used on quit/close to close the 2s debounce window —
  // without this, a sale committed just before a graceful window close is
  // lost because win.destroy() kills the pending debounce timer outright.
  const flushPendingWritesNow = useCallback(async (pendingOnly = false): Promise<boolean> => {
    if (isDesktop && (!auth.isAuthenticated || !desktopStorageHydrated)) return true;
    // The main-process transaction already owns checkout's write set. An
    // older React snapshot must not replace it while IPC acknowledgment is
    // pending. The action's earlier await publishes its committed live state
    // before this continuation flushes any remaining non-sale changes.
    if (saleDurabilityRef.current) await saleDurabilityRef.current;
    const s = liveStateRef.current;
    const ok = await lsSetBatchAwait({
      autoPartsStarterCatalogVersion: Math.max(AUTO_PARTS_STARTER_CATALOG_VERSION, lsGet<number>("autoPartsStarterCatalogVersion", 0)),
      ...shutdownPersistenceEntries(s, unloadedDeferredKeysRef.current),
    }, pendingOnly);
    unflushedChangesRef.current = false;
    return ok;
  }, [isDesktop, auth.isAuthenticated, desktopStorageHydrated]);

  // --- Auto Backup Logic (timer-based — never blocks on state changes) ---
  useEffect(() => {
    if (!advancedSecurityEnabled || !settings.autoBackupEnabled) return;

    async function checkAndBackup() {
      // Only back up while authenticated — otherwise we'd snapshot the empty
      // pre-login seed and stamp lastBackupDate against it.
      if (isDesktop && !currentUserRef.current) return;
      const s = liveStateRef.current;
      if (!advancedSecurityEnabled || !s.settings.autoBackupEnabled) return;

      const now = new Date();
      // Same due-check as the external (to-folder) auto backup below — kept in
      // one place (isAutoBackupDue) instead of two independently-maintained
      // day-diffing implementations that could silently drift apart.
      const shouldBackup = isAutoBackupDue({
        enabled: true,
        backupPath: "internal", // this path always has a destination (localStorage)
        frequency: s.settings.autoBackupFrequency,
        lastBackupDate: s.settings.lastInternalBackupDate ?? "",
        now: now.getTime(),
      });

      if (shouldBackup) {
        await Promise.all([
          lsLoadCollection("stockMovements"),
          ...DEFERRED_COLLECTIONS.map((key) => lsLoadCollection(key)),
        ]);
        const durableStockMovements = lsGet<StockMovement[]>(
          "stockMovements",
          [],
        ).slice().reverse();
        const durableState = liveStateRef.current;
        const safeUsers = redactUserPasswordHashes(durableState.users);
        const data = {
          version: "1.0",
          timestamp: now.toISOString(),
          state: {
            ...durableState,
            customers: lsGet<Customer[]>("customers", []),
            salesInvoices: lsGet<LegacySalesInvoice[]>("salesInvoices", []).map(normalizeSalesInvoice),
            purchaseInvoices: lsGet<PurchaseInvoice[]>("purchaseInvoices", []),
            cashEntries: lsGet<CashEntry[]>("cashEntries", []),
            salesReturns: lsGet<SalesReturn[]>("salesReturns", []),
            purchaseReturns: lsGet<PurchaseReturn[]>("purchaseReturns", []),
            auditLogs: lsGet<AuditLog[]>("auditLogs", []),
            quotations: lsGet<Quotation[]>("quotations", []),
            stockMovements: durableStockMovements,
            users: safeUsers,
          },
        };
        try {
          const saved = await lsSetAwait("inventory_auto_backup_internal", data, {
            maxBytes: 31 * 1024 * 1024,
          });
          if (saved) {
            // Use a separate timestamp so the internal (localStorage) backup
            // doesn't overwrite the external backup date shown to the user.
            setSettings((current) => ({ ...current, lastInternalBackupDate: now.toISOString() }));
          } else {
            logAudit(
              "backup_failed",
              "فشل النسخ الاحتياطي التلقائي الداخلي",
              "تعذر حفظ النسخة الاحتياطية الداخلية (تجاوز الحد المسموح 31 ميجابايت أو رفض التخزين)",
            );
          }
        } catch (err) {
          logAudit("backup_failed", "فشل النسخ الاحتياطي التلقائي الداخلي", err instanceof Error ? err.message : String(err));
        }
      }
    }

    return startAutoBackupChecks(() => {
      void checkAndBackup();
    });
  }, [advancedSecurityEnabled, settings.autoBackupEnabled, isDesktop, logAudit]); // isDesktop is constant at runtime; effectively re-schedules only when the user toggles the setting

  // Covers renderer reload/navigation (not the Electron quit path — that's
  // handled by onRunCloseBackup's flushPendingWritesNow, since destroy()
  // never fires beforeunload). Uses liveStateRef so the handler always reads
  // current state without needing to re-register on every state change.
  useEffect(() => {
    const handleBeforeUnload = () => {
      // Other providers have their own debounce windows, so the root's dirty
      // flag alone cannot establish that every collection has been flushed.
      if (!unflushedChangesRef.current && !hasAuxiliaryPersistenceOwners()) return;
      if (isDesktop && (!auth.isAuthenticated || !desktopStorageHydrated)) return;
      try {
        lsSetBatch({
          autoPartsStarterCatalogVersion: Math.max(AUTO_PARTS_STARTER_CATALOG_VERSION, lsGet<number>("autoPartsStarterCatalogVersion", 0)),
          ...shutdownPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current),
        });
      } catch {
        // Ignore serialization errors during shutdown
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDesktop, auth.isAuthenticated, desktopStorageHydrated]);

  const currentUser = useMemo(() => {
    if (!auth.isAuthenticated) return null;
    if (auth.userId) {
      const byId = users.find((u) => u.id === auth.userId);
      if (byId) return byId;
    }
    if (!auth.username) return null;
    return users.find((u) => u.username === auth.username) || null;
  }, [users, auth]);
  // Keep the audit-log ref in sync with the current user so logAudit (which runs
  // from action callbacks, after commit) always reads the latest identity.
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const attachCashEntryToActiveShift = useCallback((entry: CashEntry): CashEntry => {
    const cashier = currentUserRef.current;
    const branchId = entry.branchId ?? (cashier?.role === "owner" ? undefined : cashier?.branchId);
    const cashierShift = cashier
      ? shifts.find((shift) => shift.status === "open" && shift.cashierId === cashier.id &&
          (!branchId || !shift.branchId || shift.branchId === branchId))
      : undefined;
    return {
      ...entry,
      branchId,
      createdByUserId: entry.createdByUserId ?? cashier?.id,
      shiftId: entry.shiftId ?? cashierShift?.id,
      createdAt: entry.createdAt ?? new Date().toISOString(),
    };
  }, [shifts]);
  const localOwnerExists = useMemo(() => users.some((u) => u.role === "owner"), [users]);
  const ownerExists = isDesktop ? desktopOwnerExists === true : localOwnerExists;
  const ownerCheckPending = isDesktop && desktopOwnerExists === null;

  useEffect(() => {
    lsRemove("auth");
  }, []);

  // Batch all storage writes into a single debounced flush.
  // Uses lsSetBatch to write all keys in ONE SQLite transaction via a
  // single async IPC call — previously this was 16 separate IPC calls
  // that kept the main process busy and caused sync reads to block.
  useEffect(() => {
    // Never persist before the user is authenticated. Pre-login the renderer
    // state is the empty seed, the main process rejects the write anyway, and
    // the optimistic cache update would poison the cache with empty arrays —
    // which previously led to the real data being overwritten on disk after login.
    if (isDesktop && (!auth.isAuthenticated || !desktopStorageHydrated)) return;
    if (isDesktop && skipHydrationFlushRef.current) {
      skipHydrationFlushRef.current = false;
      unflushedChangesRef.current = false;
      return;
    }
    if (!unflushedChangesRef.current) return;
    const timer = window.setTimeout(() => {
      lsSetBatch({
        autoPartsStarterCatalogVersion: Math.max(AUTO_PARTS_STARTER_CATALOG_VERSION, lsGet<number>("autoPartsStarterCatalogVersion", 0)),
        ...stateOwnedPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current),
      });
      unflushedChangesRef.current = false;
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [isDesktop, auth.isAuthenticated, desktopStorageHydrated, settings, products, suppliers, customers, purchaseInvoices, salesInvoices, stockMovements, cashEntries, nextProductCode, nextSupplierCode, nextCustomerCode, users, salesReturns, purchaseReturns, drivers, auditLogs, quotations, stocktakes, offlineEmployees, offlineTransactions, shifts]);

  const finalizeDesktopAuthentication = useCallback(async (user: AppUser): Promise<LoginResult> => {
    // A main-process session exists only after every required authentication
    // factor succeeds. Reload renderer data at that point and never before it.
    setDesktopStorageHydrated(false);
    phase9Mark("authentication-finalize-start");
    const storageReady = await reloadStorageCache();
    if (!storageReady) {
      await window.desktopAPI?.auth.logout?.();
      return { ok: false, error: "not_authenticated" };
    }
    // The ledger has to be in oldest-first order before anything appends to
    // it. Checking costs one small row, so an already-migrated shop — which is
    // every shop after the first launch — pays nothing.
    //
    // The one shop that does migrate must fetch the ledger in a SINGLE call
    // first. Its chunks are deliberately absent from the startup payload, so
    // without this the migration reads them through the per-row fallback: 635
    // synchronous IPC round-trips on a five-year shop, which turned sign-in
    // into a forty-second blank screen.
    // Migration is performed by hydrateStockMovements before any route that
    // can mutate stock renders. Login itself never materializes the ledger.
    loadStoredStateFromDesktop(user.role === "owner");
    phase9Mark("authentication-state-loaded");
    skipHydrationFlushRef.current = true;
    setDesktopStorageHydrated(true);
    const updatedUser = normalizeUser(user);
    setUsers((list) =>
      list.some((item) => item.id === updatedUser.id)
        ? list.map((item) => (item.id === updatedUser.id ? updatedUser : item))
        : [updatedUser, ...list]
    );
    // Everything hydrated above is already durable. The login audit is the
    // one real mutation, so persist it explicitly while suppressing the
    // otherwise redundant full-state hydration flush.
    const loginAudit: AuditLog = {
      id: uid("audit"),
      action: "user_login",
      entityLabel: updatedUser.name,
      userId: updatedUser.id,
      userName: updatedUser.name,
      timestamp: new Date().toISOString(),
      details: "تسجيل دخول ناجح",
    };
    const durableAuditLogs = [loginAudit, ...lsGet<AuditLog[]>("auditLogs", [])].slice(0, 1000);
    setAuditLogs(durableAuditLogs);
    lsSet("auditLogs", durableAuditLogs);
    setAuth({
      isAuthenticated: true,
      username: updatedUser.username,
      userId: updatedUser.id,
    });
    phase9Mark("authentication-state-committed");
    return { ok: true };
  }, [loadStoredStateFromDesktop]);

  const login = useCallback(async (username: string, passwordRaw: string): Promise<LoginResult> => {
    const attemptKey = loginAttemptKey(username);
    if (window.desktopAPI?.auth) {
      phase9Mark("login-ipc-start");
      const result = await window.desktopAPI.auth.login(username, passwordRaw);
      phase9Mark("login-ipc-complete");
      if (!result.ok) return result;
      if (!result.user) return { ok: false, error: "not_authenticated" };
      return finalizeDesktopAuthentication(result.user);
    }

    const rateLimited = getRateLimitResult(attemptKey);
    if (rateLimited) return rateLimited;
    const user = users.find((u) => u.username === username);
    if (!user) return registerFailedLogin(attemptKey);
    if (!(await verifyFallbackPassword(user.passwordHash, passwordRaw))) {
      return registerFailedLogin(attemptKey);
    }
    fallbackLoginAttempts.delete(attemptKey);
    setAuth({ isAuthenticated: true, username, userId: user.id });
    logAudit("user_login", user.name, "تسجيل دخول ناجح (احتياطي)", undefined, user);
    return { ok: true };
  }, [finalizeDesktopAuthentication, logAudit, users]);

  const verifySecondFactor = useCallback(async (challengeId: string, code: string) => {
    if (!window.desktopAPI?.auth.verifySecondFactor) {
      return { ok: false, error: "not_authenticated" } as LoginResult;
    }
    const result = await window.desktopAPI.auth.verifySecondFactor(challengeId, code);
    if (!result.ok) return result;
    if (!result.user) return { ok: false, error: "not_authenticated" } as LoginResult;
    return finalizeDesktopAuthentication(result.user);
  }, [finalizeDesktopAuthentication]);

  const resumeDesktopSession = useCallback(async () => {
    if (!window.desktopAPI?.auth.getSession) {
      return { ok: false, error: "not_authenticated" } as LoginResult;
    }
    const result = await window.desktopAPI.auth.getSession();
    if (!result.ok || !result.user) {
      return { ok: false, error: "not_authenticated" } as LoginResult;
    }
    return finalizeDesktopAuthentication(result.user);
  }, [finalizeDesktopAuthentication]);
  const logout = useCallback(() => {
    const user = currentUserRef.current;
    if (user) {
      logAudit("user_logout", user.name, "تسجيل خروج ناجح", undefined, user);
    }
    setDesktopStorageHydrated(false);
    unloadedDeferredKeysRef.current = new Set(DEFERRED_COLLECTIONS);
    setCollectionState(Object.fromEntries(
      DEFERRED_COLLECTIONS.map((key) => [key, "unloaded"]),
    ) as Record<DeferredCollection, CollectionHydrationState>);
    if (window.desktopAPI?.auth.logout) {
      void window.desktopAPI.auth.logout();
      clearDesktopRendererState();
    }
    setIsLocked(false);
    setAuth({ isAuthenticated: false });
  }, [clearDesktopRendererState, logAudit]);

  const lockSession = useCallback(() => {
    setIsLocked(true);
    const authApi = window.desktopAPI?.auth;
    if (!authApi?.logout || screenLockRevocation.current) return;
    const revoke = async () => {
      try { await flushPendingWritesNow(true); }
      finally {
        // Main must revoke the same sender's session, challenges and queries
        // even if a pending renderer write could not be flushed.
        await authApi.logout();
      }
    };
    screenLockRevocation.current = revoke().finally(() => { screenLockRevocation.current = null; });
    void screenLockRevocation.current.catch(() => {});
  }, [flushPendingWritesNow]);

  const unlockSession = useCallback(async (username: string, password: string) => {
    await screenLockRevocation.current?.catch(() => {});
    const result = await login(username, password);
    if (result.ok) setIsLocked(false);
    return result;
  }, [login]);

  const activateLicense = useCallback(async (serial: string) => {
    if (!window.desktopAPI?.license) {
      const status: LicenseStatus = {
        state: "active",
        machineCode: "WEB-DEVELOPMENT",
        machineHash: "WEB-DEVELOPMENT",
      };
      setLicenseStatus(status);
      return { ok: true, status };
    }
    const prevLicense = licenseStatus?.license ?? null;
    const result = await window.desktopAPI.license.activate(serial);
    // Only update state on success — on failure the returned status reflects the
    // invalid serial being tried, not the existing stored license. Updating on
    // failure would wipe the valid license from the React state and kick the user out.
    if (result.ok) {
      setLicenseStatus(result.status);
      setSettings((current) => {
        let next = applyLicenseSettings(current, result.status);
        // On upgrade, auto-enable modules the new license unlocks that the previous
        // one didn't — so an upgraded package works immediately without the owner
        // toggling each feature. Features already allowed keep the owner's choice.
        const newLicense = result.status.license;
        if (newLicense) {
          const features: Record<string, boolean> = { ...(next.features ?? {}) };
          let changed = false;
          for (const f of FEATURES) {
            if (isAllowedByLicense(f.key, newLicense) && !isAllowedByLicense(f.key, prevLicense)) {
              features[f.key] = true;
              changed = true;
            }
          }
          if (changed) next = { ...next, features };
        }
        return next;
      });
    }
    return result;
  }, [licenseStatus]);

  const createOwner = useCallback(async (username: string, password: string, prepareMigration?: boolean) => {
    if (window.desktopAPI?.setup) {
      const result = await window.desktopAPI.setup.createOwner(username, password, prepareMigration);
      if (!result.ok || !result.user) return false;
      setDesktopOwnerExists(true);
      const storageReady = await reloadStorageCache();
      if (!storageReady) {
        await window.desktopAPI.auth.logout?.();
        return false;
      }
      loadStoredStateFromDesktop();
      if (!lsIsOldestFirst("stockMovements")) {
        await lsLoadCollection("stockMovements");
        const migrated = lsMigrateToOldestFirst<StockMovement>("stockMovements");
        if (migrated === null || !lsIsOldestFirst("stockMovements")) {
          await window.desktopAPI.auth.logout?.();
          return false;
        }
      }
      setDesktopStorageHydrated(true);
      const owner = normalizeUser(result.user);
      setUsers((list) => [owner, ...list.filter((u) => u.id !== owner.id)]);
      setAuth({
        isAuthenticated: true,
        username: owner.username,
        userId: owner.id,
      });
      return true;
    }
    return false;
  }, [loadStoredStateFromDesktop]);

  const resetDemo = useCallback(() => {
    lsClearAll();
    setAuth({ isAuthenticated: false });
    setSettings(seedSettings);
    setProducts(seedProducts.map(normalizeProduct));
    setSuppliers(seedSuppliers);
    setCustomers(seedCustomers);
    setPurchaseInvoices(seedPurchaseInvoices);
    setSalesInvoices(seedSalesInvoices);
    setStockMovements(seedStockMovements);
    setCashEntries(seedCashEntries);
    setNextProductCode(1000);
    setNextSupplierCode(nextSupplierCodeFromExisting(seedSuppliers));
    setNextCustomerCode(1);
    setUsers(seedUsers.map(normalizeUser));
    setSalesReturns([]);
    setPurchaseReturns([]);
    setDrivers([]);
    setOfflineEmployees([]);
    setOfflineTransactions([]);
    setAuditLogs([]);
    setQuotations([]);
    setStocktakes([]);
    setShifts([]);
    window.dispatchEvent(new Event("autoparts:pro-data-restored"));
  }, [setCustomers, setCashEntries, setPurchaseInvoices, setSalesInvoices]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    assertMoney(patch);
    logAudit("settings_updated", "إعدادات النظام", Object.keys(patch).join(", "));
    if (window.desktopAPI) {
      const {
        subscriptionType: _subscriptionType,
        subscriptionStartDate: _subscriptionStartDate,
        subscriptionMonths: _subscriptionMonths,
        warrantyType: _warrantyType,
        warrantyStartDate: _warrantyStartDate,
        warrantyMonths: _warrantyMonths,
        ...safePatch
      } = patch;
      void _subscriptionType;
      void _subscriptionStartDate;
      void _subscriptionMonths;
      void _warrantyType;
      void _warrantyStartDate;
      void _warrantyMonths;
      setSettings((s) => ({ ...s, ...safePatch }));
      return;
    }
    setSettings((s) => ({ ...s, ...patch }));
  }, [logAudit]);

  // Users
  const addUser: AppActions["addUser"] = (u) => {
    assertMoney(u);
    const user: AppUser = {
      ...normalizeUser(u as AppUser),
      permissions: normalizeUser(u as AppUser).permissions,
      id: uid("usr"),
      createdAt: new Date().toISOString(),
    };
    setUsers((list) => [user, ...list]);
    logAudit("user_created", user.name, `اسم الدخول: ${user.username} — الدور: ${user.role === "owner" ? "مالك" : "موظف"}`);
    return user;
  };
  const updateUser: AppActions["updateUser"] = (id, patch) => {
    assertMoney(patch);
    const before = users.find((u) => u.id === id);
    setUsers((list) =>
      list.map((u) =>
        u.id === id
          ? normalizeUser({ ...u, ...patch, permissions: patch.permissions ?? u.permissions })
          : u
      )
    );
    if (before) {
      const permissionsChanged =
        patch.permissions !== undefined &&
        JSON.stringify(patch.permissions) !== JSON.stringify(before.permissions);
      if (permissionsChanged) {
        logAudit("user_permissions_updated", patch.name || before.name, "تم تعديل صلاحيات المستخدم");
      } else {
        logAudit("user_updated", patch.name || before.name, "تعديل بيانات مستخدم");
      }
    }
  };
  const updateCurrentUserProfile: AppActions["updateCurrentUserProfile"] = useCallback(async ({
    name,
    currentPassword,
    newPassword,
  }) => {
    if (!currentUser) return { ok: false, error: "not_authenticated" };

    const cleanName = name.trim();
    if (!cleanName) return { ok: false, error: "invalid_name" };

    if (window.desktopAPI?.auth.updateProfile) {
      const result = await window.desktopAPI.auth.updateProfile(
        currentUser.id,
        cleanName,
        currentPassword || "",
        newPassword || ""
      );
      if (!result.ok) {
        return {
          ok: false,
          error:
            result.error === "invalid_current_password"
              ? "invalid_current_password"
              : result.error === "user_missing"
                ? "user_missing"
                : result.error === "not_authorized"
                  ? "not_authenticated"
                  : "password_too_short",
        };
      }
      if (result.user) {
        const updatedUser = normalizeUser(result.user);
        setUsers((list) =>
          list.map((user) => (user.id === updatedUser.id ? updatedUser : user))
        );
      }
      return { ok: true };
    }

    let nextPasswordHash: string | undefined;
    const wantsPasswordChange = Boolean(newPassword);
    if (wantsPasswordChange) {
      if (!newPassword || newPassword.length < 6) {
        return { ok: false, error: "password_too_short" };
      }
      if (window.desktopAPI?.auth.changePassword) {
        const result = await window.desktopAPI.auth.changePassword(
          currentUser.id,
          currentPassword || "",
          newPassword
        );
        if (!result.ok) {
          return {
            ok: false,
            error:
              result.error === "invalid_current_password"
                ? "invalid_current_password"
                : result.error === "user_missing"
                  ? "user_missing"
                  : "password_too_short",
          };
        }
        nextPasswordHash = result.user?.passwordHash;
      } else {
        const validCurrentPassword = await verifyFallbackPassword(
          currentUser.passwordHash,
          currentPassword || ""
        );
        if (!validCurrentPassword) {
          return { ok: false, error: "invalid_current_password" };
        }
        nextPasswordHash = await hashPassword(newPassword);
      }
    }

    setUsers((list) =>
      list.map((user) =>
        user.id === currentUser.id
          ? normalizeUser({
            ...user,
            name: cleanName,
            passwordHash: nextPasswordHash ?? user.passwordHash,
          })
          : user
      )
    );

    return { ok: true };
  }, [currentUser]);
  const deleteUser: AppActions["deleteUser"] = (id) => {
    const u = users.find((x) => x.id === id);
    if (!u || u.role === "owner") return false;
    const hasShifts = shifts.some((shift) => shift.cashierId === id);
    const hasInvoices = salesInvoices.some((inv) => inv.createdByUserId === id);
    if (hasShifts || hasInvoices) return false;
    setUsers((list) => list.filter((x) => x.id !== id));
    logAudit("user_deleted", u.name, `اسم الدخول: ${u.username}`);
    return true;
  };

  // Products
  const addProduct: AppActions["addProduct"] = (p) => {
    assertAdditionalInventoryUnits(p);
    assertMoney({ p });
    // BUG-01: respect an explicitly provided code (CSV import); otherwise
    // auto-generate from the ref-mirrored counter so bulk adds stay distinct.
    const provided = p.code?.trim();
    let code: string;
    if (provided) {
      code = provided;
      const num = Number(provided);
      if (Number.isInteger(num) && num >= nextProductCodeRef.current) {
        nextProductCodeRef.current = num + 1;
        setNextProductCode(num + 1);
      }
    } else {
      code = nextProductCodeRef.current.toString();
      nextProductCodeRef.current += 1;
      setNextProductCode(nextProductCodeRef.current);
    }
    const product: Product = {
      ...p,
      code,
      id: uid("prd"),
      createdAt: new Date().toISOString(),
    };
    setProducts((list) => [product, ...list]);
    const actor = currentUserRef.current;
    const branchId = isDesktop && actor?.role !== "owner" ? actor?.branchId : undefined;
    if (branchId && (product.quantity > 0 || (product.looseQuantity ?? 0) > 0)) {
      // Main inserts this opening allocation with the product. Keep the
      // renderer's branch availability aligned while that save is pending.
      window.dispatchEvent(new CustomEvent("autoparts:stock-committed", { detail: { branchStockPatches: [{
        branchId, productId: product.id, quantity: product.quantity, looseQuantity: product.looseQuantity,
      }] } }));
    }
    logAudit("product_created", product.name, `كود المنتج: ${product.code}`);
    return product;
  };
  const updateProduct: AppActions["updateProduct"] = (id, patch) => {
    assertMoney({ id, patch });
    // A quantity typed into the product form is a stock movement like any
    // other. Without this the ledger could no longer reconstruct the
    // product's stock, and nothing recorded where the difference went.
    const before = products.find((p) => p.id === id);
    if (before) assertAdditionalInventoryUnits({ ...before, ...patch }, before);
    const quantityDelta =
      before && patch.quantity !== undefined && patch.quantity !== before.quantity
        ? patch.quantity - before.quantity
        : 0;

    setProducts((list) =>
      list.map((p) => {
        if (p.id === id) {
          logAudit(
            "product_updated",
            p.name,
            quantityDelta !== 0
              ? `تعديل البيانات — الكمية: من ${before!.quantity} إلى ${patch.quantity} ${p.unit}`
              : "تعديل البيانات",
          );
          return { ...p, ...patch };
        }
        return p;
      })
    );

    if (quantityDelta !== 0 && before) {
      appendStockMovements([
        {
          id: uid("mov_edit"),
          productId: id,
          productName: patch.name ?? before.name,
          type: quantityDelta > 0 ? "adjustment-in" : "adjustment-out",
          quantity: quantityDelta,
          reason: "تعديل الكمية من بيانات المنتج",
          referenceType: "manual",
          date: todayISO(),
        },
      ]);
    }
  };
  const deleteProduct: AppActions["deleteProduct"] = (id) => {
    // prevent deletion if used in invoices, draft quotations or draft stocktakes
    // (BUG-07: a draft quotation would otherwise convert into an invoice whose
    // stock deduction is silently skipped for the missing product)
    const used =
      purchaseInvoices.some((inv) =>
        inv.lines.some((l) => l.productId === id)
      ) ||
      salesInvoices.some((inv) =>
        inv.lines.some((l) => l.productId === id)
      ) ||
      quotations.some(
        (q) => q.status === "draft" && q.lines.some((l) => l.productId === id)
      ) ||
      stocktakes.some(
        (s) => s.status === "draft" && s.items.some((i) => i.productId === id)
      );
    if (used) return false;
    const name = products.find((p) => p.id === id)?.name ?? id;
    setProducts((list) => list.filter((p) => p.id !== id));
    logAudit("product_deleted", name);
    return true;
  };

  const archiveProduct = useCallback((id: string, archived: boolean) => {
    setProducts((list) => list.map((p) => (p.id === id ? { ...p, archived } : p)));
    const name = products.find((p) => p.id === id)?.name ?? id;
    logAudit(archived ? "product_archived" : "product_restored", name);
  }, [products, logAudit]);



  const adjustStockLocal = (productId: string, delta: number, reason: string, looseDelta?: number) => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    const current = liveStateRef.current;
    const product = current.products.find(p => p.id === productId);
    if (!product) throw new Error("product_not_found");
    const plan = stockAdjustment(product, delta, looseDelta);
    const nextProducts = current.products.map(p=>p.id===productId?plan.product:p);
    const snapshot = shutdownPersistenceEntries(current, unloadedDeferredKeysRef.current);
    const branches = product.piecesPerUnit?adjustmentBranches((snapshot.branchStocks as BranchStock[]|undefined)??lsGet('branchStocks',[]),(snapshot.branches as Branch[]|undefined)??lsGet('branches',DEFAULT_BRANCHES),plan.product,product):reconcileBranchStocks(snapshot.branchStocks,nextProducts,snapshot.branches??DEFAULT_BRANCHES);
    const movement: StockMovement = {id:uid("mov"),productId,productName:product.name,type:delta*(product.piecesPerUnit||1)+(looseDelta||0)>=0?"adjustment-in":"adjustment-out",quantity:plan.quantity,looseDelta:plan.looseDelta,piecesPerUnit:plan.piecesPerUnit,reason,referenceType:"manual",date:todayISO()};
    // Publish synchronously so a second command cannot validate an old render snapshot.
    liveStateRef.current.products = nextProducts;
    setProducts(nextProducts);
    appendStockMovements([movement]);
    lsSetBatch({...stateOwnedPersistenceEntries(liveStateRef.current,unloadedDeferredKeysRef.current),branchStocks:branches});
    window.dispatchEvent(new CustomEvent('autoparts:stock-committed',{detail:{branchStockPatches:branches}}));
    logAudit("stock_adjusted",product.name,reason);
  };
  const adjustStock: AppActions["adjustStock"] = (productId, delta, reason, looseDelta, recovery) => {
    const commit = window.desktopAPI?.inventory?.adjust;
    if (!commit) return adjustStockLocal(productId, delta, reason, looseDelta);
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    saleCommitInFlightRef.current = true;
    const command = { productId, delta, reason, looseDelta, operationId: recovery?.operationId ?? crypto.randomUUID(), retainForRecovery: Boolean(recovery) };
    const send = (recoverOnly = false) => commit({ ...command, recoverOnly })
      .catch(() => { throw new Error("stock_adjustment_reply_lost"); });
    const start = async () => {
      // A replay must settle the authoritative revision before a renderer
      // snapshot can be flushed. A read-only miss can safely start the write.
      const recovered = recovery?.retry ? await send(true) : null;
      if (recovered && !recovered.ok && recovered.error !== "stock_adjustment_not_found") {
        throw new Error(recovered.error || "stock_adjustment_reply_lost");
      }
      const flush = recovered?.ok ? null : flushPendingWritesNow(true);
      const operation = withPendingPersistenceCollections(["products", "branchStocks", "stockMovements", "auditLogs"], async () => {
        if (flush && !await flush) throw new Error("pending_write_failed");
        const result = recovered?.ok ? recovered : await send();
        if (!result.ok) throw new Error(result.error || "stock_adjustment_failed");
        if (result.replayed) {
          try { await refreshFinancialState(result.revision); }
          catch { throw new Error("stock_adjustment_reply_lost"); }
          return;
        }
        const adopted = result.revision === undefined ||
          await window.desktopAPI?.storage.adoptFinancialRevision?.(result.revision).catch(() => false);
        if (!result.product || !adopted) {
          throw new Error("stock_adjustment_reply_lost");
        }
        adoptCommittedStorageRows(result.committedRows ?? {});
        const product = result.product;
        const products = liveStateRef.current.products.map(p => p.id === productId ? product : p);
        const auditLogs = result.audit ? [result.audit, ...liveStateRef.current.auditLogs] : liveStateRef.current.auditLogs;
        liveStateRef.current = { ...liveStateRef.current, products, auditLogs };
        setProducts(products);
        setAuditLogs(auditLogs);
        if (stockMovementsHydrated && result.movement) {
          const ledger = [result.movement, ...stockMovementsRef.current];
          stockMovementsRef.current = ledger;
          setStockMovements(ledger);
        }
        window.dispatchEvent(new Event("autoparts:stock-committed"));
      });
      saleDurabilityRef.current = operation.then(() => true, () => false);
      return operation;
    };
    return start().finally(() => { saleCommitInFlightRef.current = false; saleDurabilityRef.current = null; });
  };

  const applyMobileStockOps = useCallback(async (ops: MobileStockOp[]): Promise<MobileStockCommitResult> => {
    const commit = window.desktopAPI?.license?.commitMobileStockOps;
    if (!commit || !currentUserRef.current || saleCommitInFlightRef.current) return { ok: false, error: "not_ready" };
    // Checkout and automatic inventory application share a hard execution
    // lock. Persist pending desktop edits before main reads authoritative stock.
    saleCommitInFlightRef.current = true;
    try {
      if (!await flushPendingWritesNow()) return { ok: false, error: "flush_failed" };
      const operation = withPendingPersistenceCollections(["products", "branchStocks", "stockMovements", "auditLogs"], async () => {
        const result = await commit(ops);
        if (!result.ok) return result;
        adoptCommittedStorageRows(result.storageRows);
        if (result.products && result.auditLogs) {
          setProducts(result.products);
          setAuditLogs(result.auditLogs);
          liveStateRef.current = { ...liveStateRef.current, products: result.products, auditLogs: result.auditLogs };
          if (stockMovementsHydrated && result.movements) {
            const ledger = [...result.movements.slice().reverse(), ...stockMovementsRef.current];
            stockMovementsRef.current = ledger;
            setStockMovements(ledger);
          }
          window.dispatchEvent(new Event("autoparts:stock-committed"));
        }
        return result;
      });
      // Close waits for cache/state adoption as well as main's acknowledgement.
      saleDurabilityRef.current = operation.then(result => result.ok, () => false);
      return await operation;
    } finally { saleDurabilityRef.current = null; saleCommitInFlightRef.current = false; }
  }, [flushPendingWritesNow, stockMovementsHydrated]);

  // Suppliers
  const addSupplier: AppActions["addSupplier"] = (s) => {
    assertMoney({ s });
    // BUG-01: counter via ref — bulk adds in one handler get distinct codes.
    const sup: Supplier = {
      ...s,
      code: formatSupplierCode(nextSupplierCodeRef.current),
      id: uid("sup"),
      createdAt: new Date().toISOString(),
    };
    nextSupplierCodeRef.current += 1;
    setNextSupplierCode(nextSupplierCodeRef.current);
    setSuppliers((list) => [sup, ...list]);
    logAudit("supplier_created", sup.name, `كود المورد: ${sup.code}`);
    return sup;
  };
  const updateSupplier: AppActions["updateSupplier"] = (id, patch) => {
    assertMoney({ id, patch });
    setSuppliers((list) =>
      list.map((s) => {
        if (s.id !== id) return s;
        logAudit("supplier_updated", s.name, "تعديل البيانات");
        const editablePatch = { ...patch };
        delete editablePatch.code;
        return { ...s, ...editablePatch };
      })
    );
  };
  const deleteSupplier: AppActions["deleteSupplier"] = (id) => {
    const hasInvoices = purchaseInvoices.some((inv) => inv.supplierId === id);
    const hasProducts = products.some((p) => p.supplierId === id);
    if (hasInvoices || hasProducts) return false;
    const name = suppliers.find((s) => s.id === id)?.name ?? id;
    setSuppliers((list) => list.filter((s) => s.id !== id));
    logAudit("supplier_deleted", name);
    return true;
  };

  const archiveSupplier = useCallback((id: string, archived: boolean) => {
    setSuppliers((list) => list.map((s) => (s.id === id ? { ...s, archived } : s)));
    const name = suppliers.find((s) => s.id === id)?.name ?? id;
    logAudit(archived ? "supplier_archived" : "supplier_restored", name);
  }, [suppliers, logAudit]);

  const addCommissionTier: AppActions["addCommissionTier"] = (supplierId, tier) => {
    assertMoney({ supplierId, tier });
    setSuppliers(list => list.map(s => {
      if (s.id !== supplierId) return s;
      const newTier: CommissionTier = { ...tier, id: uid("tier") };
      return { ...s, commissionTiers: [...(s.commissionTiers || []), newTier] };
    }));
  };

  const updateCommissionTier: AppActions["updateCommissionTier"] = (supplierId, tierId, patch) => {
    assertMoney({ supplierId, tierId, patch });
    setSuppliers(list => list.map(s => {
      if (s.id !== supplierId) return s;
      return {
        ...s,
        commissionTiers: (s.commissionTiers || []).map(t => t.id === tierId ? { ...t, ...patch } : t)
      };
    }));
  };

  const deleteCommissionTier: AppActions["deleteCommissionTier"] = (supplierId, tierId) => {
    setSuppliers(list => list.map(s => {
      if (s.id !== supplierId) return s;
      return {
        ...s,
        commissionTiers: (s.commissionTiers || []).filter(t => t.id !== tierId)
      };
    }));
  };

  // Customers
  const addCustomer: AppActions["addCustomer"] = (c) => {
    assertMoney({ c });
    if (unloadedDeferredKeysRef.current.has("customers")) throw new Error("جارٍ تحميل بيانات العملاء؛ أعد المحاولة بعد اكتمال التحميل");
    const phone = assertCustomerPhoneAvailable(customersRef.current, c.phone);
    // BUG-01: respect a provided code, else generate from the ref-mirrored counter.
    const provided = c.code?.trim();
    let code: string;
    if (provided) {
      code = provided;
      const match = /^CUS-(\d+)$/i.exec(provided);
      if (match && Number(match[1]) >= nextCustomerCodeRef.current) {
        nextCustomerCodeRef.current = Number(match[1]) + 1;
        setNextCustomerCode(nextCustomerCodeRef.current);
      }
    } else {
      code = `CUS-${String(nextCustomerCodeRef.current).padStart(4, "0")}`;
      nextCustomerCodeRef.current += 1;
      setNextCustomerCode(nextCustomerCodeRef.current);
    }
    const cus: Customer = {
      ...c,
      phone: phone || undefined,
      code,
      id: uid("cus"),
      createdAt: new Date().toISOString(),
    };
    setCustomers((list) => [cus, ...list]);
    logAudit("customer_created", cus.name, `كود العميل: ${cus.code}`);
    return cus;
  };
  const updateCustomer: AppActions["updateCustomer"] = (id, patch) => {
    assertMoney({ id, patch });
    if (unloadedDeferredKeysRef.current.has("customers")) throw new Error("جارٍ تحميل بيانات العملاء؛ أعد المحاولة بعد اكتمال التحميل");
    const existing = customersRef.current.find(customer => customer.id === id);
    if (!existing) return;
    let cleanPatch = patch;
    if (Object.hasOwn(patch, "phone")) {
      const phone = normalizeCustomerPhone(patch.phone);
      if (phone !== normalizeCustomerPhone(existing.phone)) assertCustomerPhoneAvailable(customersRef.current, phone, id);
      cleanPatch = { ...patch, phone: phone || undefined };
    }
    setCustomers((list) =>
      list.map((c) => {
        if (c.id === id) {
          logAudit("customer_updated", c.name, "تعديل البيانات");
          return { ...c, ...cleanPatch };
        }
        return c;
      })
    );
  };
  const customerAddressWrites = useRef<Promise<unknown>>(Promise.resolve());
  const updateCustomerAddresses = useCallback<CatalogContextValue["updateCustomerAddresses"]>((id, update) => {
    const actorId = currentUserRef.current?.id;
    const operation = customerAddressWrites.current.then(async () => {
      if (!await hydrateCollections(["customers"], true) || currentUserRef.current?.id !== actorId) {
        throw new Error("تعذّر تحميل بيانات العميل لحفظ العنوان");
      }
      const current = customersRef.current.find(row => row.id === id && !row.archived);
      if (!current) throw new Error("سجل العميل غير متاح");
      const addresses = update(current.addresses ?? []);
      if (addresses === current.addresses) return current;
      const patch = { addresses, address: current.address || addresses[0]?.addressLine };
      const pending = customersRef.current.map(row => row.id === id ? { ...row, ...patch } : row);
      await withPendingPersistenceCollections(["customers"], async () => {
        if (!await lsSetBatchAwait({ customers: pending }, Boolean(window.desktopAPI))) {
          throw new Error("تعذّر حفظ عنوان التوصيل");
        }
        if (currentUserRef.current?.id === actorId) {
          setCustomers(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
          logAudit("customer_updated", current.name, "تعديل عنوان التوصيل");
        }
      });
      return { ...current, ...patch };
    });
    customerAddressWrites.current = operation.catch(() => undefined);
    return operation;
  }, [hydrateCollections, logAudit, setCustomers]);
  const deleteCustomer: AppActions["deleteCustomer"] = (id) => {
    const hasInvoices = salesInvoices.some((inv) => inv.customerId === id);
    if (hasInvoices) return false;
    const name = customers.find((c) => c.id === id)?.name ?? id;
    setCustomers((list) => list.filter((c) => c.id !== id));
    logAudit("customer_deleted", name);
    return true;
  };

  const archiveCustomer = useCallback((id: string, archived: boolean) => {
    setCustomers((list) => list.map((c) => (c.id === id ? { ...c, archived } : c)));
    const name = customers.find((c) => c.id === id)?.name ?? id;
    logAudit(archived ? "customer_archived" : "customer_restored", name);
  }, [customers, logAudit, setCustomers]);

  // Drivers
  const addDriver: AppActions["addDriver"] = (d) => {
    assertMoney({ d });
    const drv: Driver = {
      ...d,
      id: uid("drv"),
      createdAt: new Date().toISOString(),
    };
    setDrivers((list) => [drv, ...list]);
    logAudit("driver_created", drv.name, `هاتف: ${drv.phone}`);
    return drv;
  };
  const updateDriver: AppActions["updateDriver"] = (id, patch) => {
    assertMoney({ id, patch });
    setDrivers((list) =>
      list.map((d) => {
        if (d.id === id) {
          logAudit("driver_updated", patch.name || d.name, "تعديل بيانات سائق");
          return { ...d, ...patch };
        }
        return d;
      })
    );
  };
  const deleteDriver: AppActions["deleteDriver"] = (id) => {
    const hasInvoices = salesInvoices.some((inv) => inv.driverId === id);
    if (hasInvoices) return false;
    const name = drivers.find((d) => d.id === id)?.name ?? id;
    setDrivers((list) => list.filter((d) => d.id !== id));
    logAudit("driver_deleted", name);
    return true;
  };

  // Offline employees
  const addOfflineEmployee = (data: Omit<OfflineEmployee, "id" | "createdAt">): OfflineEmployee => {
    assertMoney(data);
    const emp: OfflineEmployee = { ...data, id: uid("oemp"), createdAt: new Date().toISOString() };
    setOfflineEmployees((list) => [emp, ...list]);
    return emp;
  };
  const updateOfflineEmployee = (id: ID, patch: Partial<Omit<OfflineEmployee, "id" | "createdAt">>) => {
    assertMoney(patch);
    setOfflineEmployees((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };
  const deleteOfflineEmployee = (id: ID) => {
    setOfflineEmployees((list) => list.filter((e) => e.id !== id));
    setOfflineTransactions((list) => list.filter((t) => t.employeeId !== id));
  };
  const addOfflineTransaction = (data: { employeeId: ID; type: OfflineEmployeeTransactionType; amount: number; month?: string; notes?: string; date: string }): OfflineEmployeeTransaction => {
    assertMoney(data);
    const tx: OfflineEmployeeTransaction = { ...data, id: uid("otx"), createdAt: new Date().toISOString() };
    setOfflineTransactions((list) => [tx, ...list]);
    return tx;
  };
  const deleteOfflineTransaction = (id: ID) => {
    setOfflineTransactions((list) => list.filter((t) => t.id !== id));
  };

  // Purchase invoices
  const addPurchaseInvoice: AppActions["addPurchaseInvoice"] = (inv) => {
    if (typeof inv.total !== "number" || !Number.isFinite(inv.total)) throw new Error("invalid_money:total");
    if (typeof inv.amountPaid !== "number" || !Number.isFinite(inv.amountPaid)) throw new Error("invalid_money:amountPaid");
    
    assertMoney({ inv });
    if (inv.amountPaid < 0 || inv.total < 0 || inv.lines.some((line) => line.quantity <= 0 || line.price < 0 || !sameFinancialValue(line.subtotal, line.quantity * line.price)) || !sameFinancialValue(inv.total, moneySum(inv.lines.map((line) => line.subtotal)))) throw new Error("invalid_purchase_financials");
    if (window.desktopAPI) throw new Error("desktop_purchase_requires_durable_command");
    const initialProducts = liveStateRef.current.products;
    const lines = inv.lines.map(line => {
      const product = initialProducts.find(item => item.id === line.productId);
      return product ? { ...line, ...captureLineUnit(product, line) } : line;
    });
    inv = { ...inv, lines };
    const id = uid("pur");
    // Cap amountPaid at total and surface any excess as supplier credit (overpayment).
    const amountPaid = Math.min(inv.amountPaid, inv.total);
    const overpayment = Math.max(0, moneySubtract(inv.amountPaid, inv.total));
    const status = computeStatus(inv.total, amountPaid);
    const remaining = Math.max(0, moneySubtract(inv.total, amountPaid));
    const full: PurchaseInvoice = {
      ...inv,
      id,
      amountPaid,
      status,
      remaining,
      overpayment: overpayment > 0 ? overpayment : undefined,
      createdAt: new Date().toISOString(),
    };
    setPurchaseInvoices((list) => [full, ...list]);
    logAudit("invoice_purchase_created", `${full.invoiceNumber} — ${full.supplierName}`, `الإجمالي: ${full.total}`);

    // stock increments — also rolls the real per-unit cost on each purchase
    // line (l.price) into the product's moving weighted-average cost, so
    // profit reports reflect what inventory actually cost rather than a
    // static, manually-edited purchasePrice that drifts once suppliers
    // change prices.
    setProducts((list) =>
      list.map((p) => {
        const matchingLines = inv.lines.filter((l) => l.productId === p.id);
        if (matchingLines.length === 0) return p;
        const { product } = receivePurchaseLines(p, matchingLines);
        const expiryDate = matchingLines.findLast(line => line.expiryDate)?.expiryDate;
        return expiryDate && p.hasExpiry ? { ...product, expiryDate } : product;
      })
    );

    // stock movements
    const movements: StockMovement[] = inv.lines.map((l, idx) => ({
      id: uid(`mov_p_${idx}`),
      productId: l.productId,
      productName: l.productName,
      type: "purchase",
      quantity: l.quantity,
      isRetailUnit:l.isRetailUnit,
      unit: l.unitConversion ? l.unit : undefined,
      unitConversion: l.unitConversion,
      piecesPerUnit:products.find(p=>p.id===l.productId)?.piecesPerUnit,
      reason: `فاتورة مشتريات ${inv.invoiceNumber}`,
      referenceId: id,
      referenceType: "purchase",
      date: inv.date,
    }));
    appendStockMovements(movements);

    // cash entry if paid
    if (inv.amountPaid > 0) {
      const ce: CashEntry = {
        id: uid("cash_p"),
        type: "purchase-payment",
        amount: -inv.amountPaid,
        description: `سداد فاتورة مشتريات ${inv.invoiceNumber} — ${inv.supplierName}`,
        referenceId: id,
        date: inv.date,
      };
      setCashEntries((list) => [attachCashEntryToActiveShift(ce), ...list]);
    }

    return full;
  };
  const pendingInvoiceCreate = (kind: InvoiceCreateKind) => {
    const user = currentUserRef.current;
    return Boolean(window.desktopAPI && user && localStorage.getItem(invoiceOperationKey(user.id, kind)));
  };
  const refreshFinancialState = useCallback(async (revision?: number) => {
    if (!await reloadStorageCache()) throw new Error("تعذّر قراءة الأرصدة المحفوظة. أعد المحاولة.");
    if (revision !== undefined && !await window.desktopAPI?.storage.adoptFinancialRevision?.(revision)) {
      throw new Error("تعذّر تأكيد الأرصدة الحالية. أعد المحاولة.");
    }
    skipHydrationFlushRef.current = true;
    unflushedChangesRef.current = false;
    loadStoredStateFromDesktop();
    window.dispatchEvent(new Event("autoparts:pro-data-restored"));
    window.dispatchEvent(new CustomEvent("autoparts:sale-committed", { detail: { shippingChanged: true } }));
  }, [loadStoredStateFromDesktop]);

  useEffect(() => {
    const lan = window.desktopAPI?.lan;
    if (!lan?.onRemoteRevision || !auth.isAuthenticated) return;
    let timer: number | null = null;
    let cancelled = false;
    let needsSessionCheck = false;
    const unsub = lan.onRemoteRevision((event) => {
      if (event.type === "resync") needsSessionCheck = true;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void (async () => {
          const loadedBefore = DEFERRED_COLLECTIONS.filter(
            (key) => !unloadedDeferredKeysRef.current.has(key),
          );
          try {
            // A later revision can replace the resync timer before it runs.
            if (needsSessionCheck) {
              needsSessionCheck = false;
              if (!(await window.desktopAPI?.auth.getSession())?.ok) {
                if (!cancelled) setIsLocked(true);
                return;
              }
            }
            await refreshFinancialState();
            if (!cancelled && loadedBefore.length > 0) {
              await hydrateCollections(loadedBefore);
            }
          } catch {
            // Keep UI usable if host is temporarily unreachable
          }
        })();
      }, 350);
    });
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      unsub();
    };
  }, [auth.isAuthenticated, hydrateCollections, refreshFinancialState]);
  const settleOpeningBalance: import("../types/dataImport").OpeningBalancesApi["settle"] = async (command) => {
    const settle = window.desktopAPI?.openingBalances?.settle;
    if (!settle) return { ok: false, error: "desktop_settlement_unavailable" };
    const result = await settle(command);
    if (result.ok) await refreshFinancialState(result.revision);
    return result;
  };
  const recoverPendingInvoiceCreate = async (kind: InvoiceCreateKind): Promise<SalesInvoice | PurchaseInvoice | null> => {
    const user = currentUserRef.current;
    const desktop = window.desktopAPI;
    if (!user || !desktop) return null;
    const key = invoiceOperationKey(user.id, kind);
    const recoverOperationId = localStorage.getItem(key);
    if (!recoverOperationId) return null;
    if (saleCommitInFlightRef.current) throw new Error("يوجد حفظ فاتورة قيد التنفيذ");
    saleCommitInFlightRef.current = true;
    try {
      const create = kind === "sale" ? desktop.sales?.create : desktop.purchases?.create;
      const result = await create?.({ recoverOperationId });
      if (result?.error === "invoice_operation_not_found") {
        clearPendingInvoice(key);
        return null;
      }
      if (!result?.ok || !result.invoice) throw new Error(financialInvoiceCreateError(result?.error ?? "invoice_recovery_failed"));
      await refreshFinancialState(result.revision);
      clearPendingInvoice(key);
      return result.invoice;
    } finally {
      saleCommitInFlightRef.current = false;
    }
  };
  const addPurchaseInvoiceAwait: AppActions["addPurchaseInvoiceAwait"] = async (inv) => {
    if (typeof inv.total !== "number" || !Number.isFinite(inv.total)) throw new Error("invalid_money:total");
    if (typeof inv.amountPaid !== "number" || !Number.isFinite(inv.amountPaid)) throw new Error("invalid_money:amountPaid");
    
    assertMoney(inv);
    if (!window.desktopAPI) return addPurchaseInvoice(inv);
    if (!window.desktopAPI.purchases?.create) throw new Error("purchase_api_unavailable");
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    const user = currentUserRef.current;
    if (!user) throw new Error("not_authorized");
    const key = invoiceOperationKey(user.id, "purchase");
    saleCommitInFlightRef.current = true;
    try {
      if (!await flushPendingWritesNow(true)) throw new Error("pending_write_failed");
      const result = await sendInvoiceCreate(key, window.desktopAPI.purchases.create, { invoice: inv });
      if (!result.ok || !result.invoice) throw new Error(financialInvoiceCreateError(result.error) ?? result.error ?? "purchase_failed");
      const patches = new Map((result.productPatches ?? []).map(row => [row.id, row]));
      const nextProducts = products.map(row => ({ ...row, ...patches.get(row.id) }));
      const nextInvoices = [result.invoice, ...purchaseInvoices];
      const nextCash = [...(result.cashEntries ?? []), ...cashEntries];
      const nextAudit = [...(result.auditEntries ?? []), ...auditLogs].slice(0, 1000);
      const nextMovements = [...(result.movements ?? []).slice().reverse(), ...stockMovements];
      adoptCommittedStorageRows(result.committedRows ?? {}, { products: nextProducts, purchaseInvoices: nextInvoices, cashEntries: nextCash, auditLogs: nextAudit, stockMovements: nextMovements });
      setProducts(nextProducts); setPurchaseInvoices(nextInvoices); setCashEntries(nextCash); setAuditLogs(nextAudit); setStockMovements(nextMovements);
      liveStateRef.current = { ...liveStateRef.current, products: nextProducts, purchaseInvoices: nextInvoices, cashEntries: nextCash, auditLogs: nextAudit, stockMovements: nextMovements };
      window.dispatchEvent(new CustomEvent("autoparts:stock-committed", { detail: { branchStockPatches: result.branchStockPatches ?? [] } }));
      if (result.revision !== undefined && !await window.desktopAPI.storage.adoptFinancialRevision?.(result.revision)) throw new Error("purchase_committed_reload_required");
      clearPendingInvoice(key);
      return result.invoice;
    } finally { saleCommitInFlightRef.current = false; }
  };
  const preparePurchaseEdit = (id: string, patch: Parameters<AppActions["updatePurchaseInvoice"]>[1]) => {
    assertMoney({ id, patch });
    const inv = liveStateRef.current.purchaseInvoices.find((i) => i.id === id);
    if (!inv) return;

    const state = liveStateRef.current;
    const storedMovements = lsGet<StockMovement[]>("stockMovements", []);
    const lock = invoiceEditLock(inv, state.purchaseReturns, storedMovements, "purchase", state.cashEntries, lsIsOldestFirst("stockMovements"));
    if (lock) {
      if (!isOnlyInvoiceNotesPatch(inv, patch)) throw new Error(`linked_invoice_edit_locked:${lock}`);
      return prepareInvoiceNotes(inv, patch.notes, state.purchaseInvoices, "purchaseInvoices", setPurchaseInvoices);
    }

    // Reverse old stock/cost contribution, apply the new one in one pass —
    // mirrors the same weighted-average blend addPurchaseInvoice uses, just
    // unwinding the old lines first.
    // Validate every derived obligation before touching stock, cash or ledger.
    const linesTotal = moneySum(patch.lines.map(line => line.subtotal));
    const fin = recomputePurchaseInvoiceAfterEdit({
      linesTotal,
      paidSoFar: moneyAdd(inv.amountPaid, inv.overpayment ?? 0),
    });

    const stockDeltas: Array<{ productId: string; quantity: number; isRetailUnit?: boolean }> = [];
    const currentProducts = liveStateRef.current.products;
    const nextProducts = currentProducts.map((p) => {
        const oldLines = inv.lines.filter((l) => l.productId === p.id);
        const newLines = patch.lines.filter((l) => l.productId === p.id);
        if (oldLines.length === 0 && newLines.length === 0) return p;
        const pieces = p.piecesPerUnit ?? 1;
        const oldBase = moneySum(oldLines.map(line => lineBaseUnits(p, line)));
        const newBase = moneySum(newLines.map(line => lineBaseUnits(p, line)));
        const oldQty = oldBase / pieces;
        const newQty = newBase / pieces;
        const oldValue = oldLines.reduce((sum, l) => sum + l.price * l.quantity, 0);
        const newValue = newLines.reduce((sum, l) => sum + l.price * l.quantity, 0);
        const delta = moneySubtract(newBase, oldBase);
        if (delta !== 0) stockDeltas.push({ productId: p.id, quantity: delta, isRetailUnit: Boolean(p.piecesPerUnit) || undefined });
        const stock = changeStockBaseUnits(p, p, delta);
        const qty = stock.quantity;
        const avgCost = applyWeightedAverageCostDelta({
          currentQty: stockBaseUnits(p) / pieces,
          currentAvgCost: p.avgCost ?? p.purchasePrice,
          removeQty: oldQty,
          removeValue: oldValue,
          addQty: newQty,
          addValue: newValue,
        });
        const lastNewExpiry = newLines.filter((l) => l.expiryDate).pop()?.expiryDate;
        const expiryDate = lastNewExpiry && p.hasExpiry ? lastNewExpiry : p.expiryDate;
        const latest = newLines.findLast(line => line.price > 0);
        const purchasePrice = latest ? latest.price * (pieces / lineUnitBaseQuantity(p, latest)) : p.purchasePrice;
        return qty !== p.quantity || stock.looseQuantity !== p.looseQuantity || avgCost !== p.avgCost || expiryDate !== p.expiryDate || purchasePrice !== p.purchasePrice
          ? { ...stock, avgCost, expiryDate, purchasePrice }
          : p;
      });
    // Plan the net delta against the invoice's receiving allocation before
    // publishing anything. Removing the whole old receipt would reject valid
    // price-only edits after consumption; clamping would invent consumed stock.
    const branchSnapshot = shutdownPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current);
    const branchRows = (branchSnapshot.branchStocks as BranchStock[] | undefined) ?? lsGet<BranchStock[]>("branchStocks", []);
    const branchList = (branchSnapshot.branches as Branch[] | undefined) ?? lsGet<Branch[]>("branches", DEFAULT_BRANCHES);
    const nextBranchStocks = stockDeltas.length
      ? returnBranchStocks(branchRows, branchList, inv.branchId, stockDeltas, currentProducts)
      : branchRows;
    assertMoney(nextProducts);

    // Preserve original receipts and returns. Invoice lines already exclude
    // purchase returns, so replacing the receipt with those net lines would
    // subtract prior returns twice. Signed edit deltas conserve the ledger.
    const movements = stockDeltas.map((l, i) => ({
        id: uid(`mov_upd_p_${i}`),
        productId: l.productId,
        productName: currentProducts.find(p => p.id === l.productId)!.name,
        type: "purchase" as const,
        quantity: l.quantity,
        isRetailUnit: l.isRetailUnit,
        piecesPerUnit: currentProducts.find(p => p.id === l.productId)?.piecesPerUnit,
        reason: `فاتورة مشتريات ${inv.invoiceNumber}`,
        referenceId: id,
        referenceType: "purchase" as const,
        branchId: inv.branchId,
        date: patch.date,
      }));

    // Carry the full amount paid so far (incl. any prior supplier credit) and
    // re-split against the new total — otherwise editing an invoice that has an
    // overpayment would silently drop that credit. Purchase returns are already
    // baked into patch.lines, so no separate returns term is needed here.

    const entries = {
      products: nextProducts,
      branchStocks: nextBranchStocks,
      purchaseInvoices: liveStateRef.current.purchaseInvoices.map((i) =>
        i.id === id
          ? {
            ...i,
            lines: patch.lines,
            total: fin.total,
            date: patch.date,
            notes: patch.notes,
            amountPaid: fin.amountPaid,
            remaining: fin.remaining,
            status: fin.status,
            overpayment: fin.overpayment > 0 ? fin.overpayment : undefined,
          }
          : i
      ),
      auditLogs: financialMutationAudit("invoice_purchase_updated", `${inv.invoiceNumber} — ${inv.supplierName}`, "تعديل الفاتورة"),
    };
    return { full: undefined, documentId: id, entries, movements, publish() {
      Object.assign(liveStateRef.current, entries);
      setProducts(entries.products);
      setPurchaseInvoices(entries.purchaseInvoices);
      setAuditLogs(entries.auditLogs);
    } };
  };
  const updatePurchaseInvoice: AppActions["updatePurchaseInvoice"] = (id, patch) => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    const plan = preparePurchaseEdit(id, patch);
    if (plan) publishFinancialMutation(plan, false);
  };
  const updatePurchaseInvoiceAwait = (id: string, patch: Parameters<AppActions["updatePurchaseInvoice"]>[1]) =>
    commitFinancialMutation("purchaseInvoices", id, () => preparePurchaseEdit(id, patch), "تعذّر حفظ تعديل فاتورة المشتريات.");

  const recordDurablePayment = async (kind: "sale" | "purchase", invoiceId: string, amount: number, paymentMethod: import("../types").PaymentMethod = "cash", notes?: string): Promise<import("../types").DurablePaymentReceipt> => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    saleCommitInFlightRef.current = true;
    try {
      const commit = window.desktopAPI?.payments?.record;
      if (!commit) throw new Error("desktop_payment_unavailable");
      const pending = pendingPaymentCommand(currentUserRef.current?.id ?? "anonymous", { kind, invoiceId, amount, paymentMethod, notes });
      const name = kind === "sale" ? "salesInvoices" : "purchaseInvoices";
      const operation = withPendingPersistenceCollections([name, "cashEntries", "auditLogs"], async () => {
        // Main reads the authoritative invoice. Never flush a renderer snapshot
        // as the source of a new receipt, nor publish an optimistic payment.
        const result = await commit(pending.command);
        if (!result.ok || !result.invoice) {
          if (result.committed === false) { try { localStorage.removeItem(pending.key); } catch { /* Native intent is definitively rejected. */ } }
          throw new Error(result.error || "payment_confirmation_unavailable");
        }
        adoptCommittedStorageRows(result.committedRows ?? {});
        // Complete deferred sources, retaining already-loaded local changes.
        if (isDesktop && !await hydrateCollections([name, "cashEntries"])) {
          throw new Error("payment_committed_reload_required");
        }
        const current = liveStateRef.current;
        const addedCash = result.cashEntries ?? [];
        const addedAudit = result.auditEntries ?? [];
        const cashIds = new Set(addedCash.map(entry => entry.id));
        const auditIds = new Set(addedAudit.map(entry => entry.id));
        const nextCash = [...addedCash, ...current.cashEntries.filter(entry => !cashIds.has(entry.id))];
        const nextAudit = [...addedAudit, ...current.auditLogs.filter(entry => !auditIds.has(entry.id))];
        if (kind === "sale") {
          const invoice = result.invoice as SalesInvoice;
          const nextInvoices = current.salesInvoices.map(item => item.id === invoice.id ? invoice : item);
          liveStateRef.current.salesInvoices = nextInvoices;
          setSalesInvoices(nextInvoices);
        } else {
          const invoice = result.invoice as PurchaseInvoice;
          const nextInvoices = current.purchaseInvoices.map(item => item.id === invoice.id ? invoice : item);
          liveStateRef.current.purchaseInvoices = nextInvoices;
          setPurchaseInvoices(nextInvoices);
        }
        liveStateRef.current.cashEntries = nextCash;
        liveStateRef.current.auditLogs = nextAudit;
        setCashEntries(nextCash);
        setAuditLogs(nextAudit);
        const operationId = result.operationId ?? pending.command.operationId;
        try { localStorage.setItem(pending.key, JSON.stringify({ ...pending.command, operationId })); } catch { /* Native scope recovers the token. */ }
        return { operationId, replayed: Boolean(result.replayed) };
      });
      saleDurabilityRef.current = operation.then(() => true, () => false);
      return await operation;
    } finally {
      saleDurabilityRef.current = null;
      saleCommitInFlightRef.current = false;
    }
  };

  const recordPurchasePayment: AppActions["recordPurchasePayment"] = (
    id,
    amount,
    paymentMethod,
    notes
  ) => {
    assertPaymentMethodAvailable(paymentMethod);
    if (typeof amount !== "number" || !Number.isFinite(amount)) throw new Error("invalid_money:amount");
    assertMoney({ amount });
    if (amount <= 0) return Promise.resolve(undefined);
    if (window.desktopAPI) return recordDurablePayment("purchase", id, amount, paymentMethod, notes);
    const current = liveStateRef.current;
    const original = current.purchaseInvoices.find((invoice) => invoice.id === id);
    if (!original) return Promise.resolve(undefined);
    cashAggregate([current.settings.openingBalance, ...current.cashEntries.map((entry) => entry.amount), -amount]);
    const entry: import("../types").PaymentLogEntry = {
      id: uid("plog"),
      date: todayISO(),
      amount,
      paymentMethod: paymentMethod ?? "cash",
      notes: notes?.trim() || undefined,
    };
    const nextInvoices = current.purchaseInvoices.map<PurchaseInvoice>((inv) => {
        if (inv.id !== id) return inv;
        const cappedAmount = Math.min(amount, inv.remaining);
        const excess = moneySubtract(amount, cappedAmount);
        const paid = moneyAdd(inv.amountPaid, cappedAmount);
        return {
          ...inv,
          amountPaid: paid,
          remaining: Math.max(0, moneySubtract(inv.total, paid)),
          status: computeStatus(inv.total, paid),
          overpayment: excess > 0 ? moneyAdd(inv.overpayment ?? 0, excess) : inv.overpayment,
          paymentLog: [...(inv.paymentLog ?? []), entry],
        };
      });
    const inv = original;
    if (inv) {
      const ce: CashEntry = {
        id: uid("cash_p"),
        type: "purchase-payment",
        amount: -amount,
        description: `دفعة على فاتورة مشتريات ${inv.invoiceNumber} — ${inv.supplierName}`,
        referenceId: id,
        date: todayISO(),
        paymentMethod,
      };
      const nextCash = [attachCashEntryToActiveShift(ce), ...current.cashEntries];
      liveStateRef.current = { ...liveStateRef.current, purchaseInvoices: nextInvoices, cashEntries: nextCash };
      setPurchaseInvoices(nextInvoices);
      setCashEntries(nextCash);
      logAudit("invoice_purchase_updated", `${inv.invoiceNumber} — ${inv.supplierName}`, `دفعة: ${amount}`);
    }
    return Promise.resolve(undefined);
  };
  const syncBranchStocksForInvoiceLines = (
    sourceBranchId: string | undefined,
    lines: InvoiceLine[],
    direction: 1 | -1,
    productsBefore: Product[],
    productsAfter: Product[],
  ) => {
    if (lines.length === 0) return;
    const snapshot = shutdownPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current);
    const branches = (snapshot.branches as Branch[] | undefined) ?? lsGet<Branch[]>("branches", DEFAULT_BRANCHES);
    const rawRows = (snapshot.branchStocks as BranchStock[] | undefined) ?? lsGet<BranchStock[]>("branchStocks", []);
    const targetBranchId =
      sourceBranchId ??
      (branches.length === 1
        ? branches[0]?.id
        : branches.find((b) => b.isMain)?.id ?? branches[0]?.id);
    if (!targetBranchId || !branches.some((b) => b.id === targetBranchId)) return;
    const validLines = lines.filter((l) => productsBefore.some((p) => p.id === l.productId));
    if (validLines.length === 0) return;
    const baseRows = rawRows.length > 0 ? rawRows : reconcileBranchStocks([], productsBefore, branches);
    let nextBranchStocks: BranchStock[];
    try {
      const changed = changeBranchLines(baseRows, targetBranchId, validLines, productsBefore, direction);
      const now = new Date().toISOString();
      const touchedIds = new Set(validLines.map((l) => l.productId));
      const stamped = changed.map((row) =>
        row.branchId === targetBranchId && touchedIds.has(row.productId) ? { ...row, updatedAt: now } : row,
      );
      nextBranchStocks = reconcileBranchStocks(stamped, productsAfter, branches);
    } catch {
      nextBranchStocks = reconcileBranchStocks(baseRows, productsAfter, branches);
    }
    lsSetBatch({ branchStocks: nextBranchStocks });
    window.dispatchEvent(new CustomEvent("autoparts:stock-committed", { detail: { branchStockPatches: nextBranchStocks } }));
  };

  const deletePurchaseInvoice: AppActions["deletePurchaseInvoice"] = (id) => {
    if (saleCommitInFlightRef.current) return false;
    const inv = purchaseInvoices.find((i) => i.id === id);
    if (!inv) return false;
    if (isDesktop && inv.paymentLog?.some(entry => entry.operationId)) return false;
    // A named-unit receipt must use the audited return path to reverse its branch allocation.
    if (inv.lines.some(line => line.unitConversion)) return false;
    // FIX-06: Block deleting purchase invoices that have returns (mirrors sales logic)
    if (purchaseReturns.some((r) => r.originalInvoiceId === id)) return false;
    // revert stock and its weighted-average cost contribution
    const productsBefore = liveStateRef.current.products;
    const nextProducts = productsBefore.map((p) => {
      const matchingLines = inv.lines.filter((x) => x.productId === p.id);
      if (matchingLines.length === 0) return p;
      const totalQty = matchingLines.reduce((sum, l) => sum + l.quantity, 0);
      const totalValue = matchingLines.reduce((sum, l) => sum + l.price * l.quantity, 0);
      return {
        ...p,
        quantity: Math.max(0, p.quantity - totalQty),
        avgCost: applyWeightedAverageCostDelta({
          currentQty: p.quantity,
          currentAvgCost: p.avgCost ?? p.purchasePrice,
          removeQty: totalQty,
          removeValue: totalValue,
        }),
      };
    });
    liveStateRef.current.products = nextProducts;
    setProducts(nextProducts);
    syncBranchStocksForInvoiceLines(inv.branchId, inv.lines, -1, productsBefore, nextProducts);
    setPurchaseInvoices((list) => list.filter((i) => i.id !== id));
    const removedMovements = removeStockMovementsByReference(id);
    setCashEntries((list) => list.filter((c) => c.referenceId !== id));
    logAudit(
      "invoice_purchase_deleted",
      `${inv.invoiceNumber} — ${inv.supplierName}`,
      `المدفوع: ${inv.amountPaid}`,
      {
        kind: "purchase-invoice",
        invoice: inv,
        cashEntries: cashEntries.filter((c) => c.referenceId === id),
        // Comes from the ledger removal itself. Filtering the in-memory cache
        // would produce an empty snapshot whenever the ledger has not been
        // hydrated — and the undo would then silently restore no movements.
        stockMovements: removedMovements,
      }
    );
    return true;
  };

  // Sales invoices
  const addSalesInvoice: AppActions["addSalesInvoice"] = async (inv, effects) => {
    if (effects && Object.hasOwn(effects, "customerCredit")) throw new Error("تم إلغاء الدفع من رصيد العميل؛ سجل وسيلة التحصيل الفعلية");
    assertPaymentMethodAvailable(inv.paymentMethod);
    if (typeof inv.total !== "number" || !Number.isFinite(inv.total)) throw new Error("invalid_money:total");
    if (typeof inv.amountReceived !== "number" || !Number.isFinite(inv.amountReceived)) throw new Error("invalid_money:amountReceived");
    
    assertMoney({ inv, effects });
    // The invoicing slice may keep this action while only catalog data has
    // changed. Compute the transaction from the latest committed store,
    // rather than that slice's older render closure.
    const { products, salesInvoices, cashEntries, auditLogs, shifts, quotations, settings } =
      liveStateRef.current;
    const currentUser = currentUserRef.current;
    if (saleCommitInFlightRef.current) {
      throw new Error("يوجد حفظ فاتورة مبيعات قيد التنفيذ");
    }
    if (
      isDesktop &&
      requiresCreditSalesFeature(
        inv.paymentType,
        inv.collectOnDelivery,
      ) &&
      !isFeatureEnabled(
        "creditSales",
        settings,
        licenseStatus?.license ?? null,
      )
    ) {
      throw new Error("ميزة البيع الآجل غير مفعّلة في الترخيص الحالي");
    }

    saleCommitInFlightRef.current = true;
    try {
      // Desktop POS deliberately enters with historical collections unloaded.
      // In that state submit a bounded command to the authoritative main
      // process; it allocates the invoice number and commits stock, branch
      // stock, cash, ledger, audit and projections in one SQL transaction.
      // Hydrating the invoice list must never switch desktop creation to the
      // renderer writer: only main allocates the real number atomically.
      if (window.desktopAPI?.sales?.create) {
        // A customer/product just added in the UI may still be inside the
        // debounce window. Main must see those durable prerequisites first.
        if (!await flushPendingWritesNow(true)) throw new Error("pending_write_failed");
        const invoiceCashierId = inv.createdByUserId ?? currentUser?.id;
        const currentShift = shifts.find(
          (shift) => shift.status === "open" && shift.cashierId === invoiceCashierId &&
            (!shift.branchId || shift.branchId === inv.branchId),
        );
        const rendererSaleStartedAt = performance.now();
        if (!currentUser) throw new Error("not_authorized");
        const key = invoiceOperationKey(currentUser.id, "sale");
        const result = await sendInvoiceCreate(key, window.desktopAPI.sales.create, {
          invoice: inv,
          invoiceId: effects?.invoiceId,
          shiftId: inv.shiftId ?? currentShift?.id,
          deliveryOrder: effects?.deliveryOrders?.[0],
          quotationId: effects?.quotationId,
        });
        if (!result.ok || !result.invoice) {
          const discountErrors: Record<string, string> = {
            discount_code_unavailable: "كود الخصم لم يعد متاحًا أو لا ينطبق على هذه الفاتورة",
            discount_code_value_changed: "تغيرت قيمة كود الخصم؛ أعد تطبيق الكود ثم حاول مرة أخرى",
            discount_code_limit_reached: "تم استنفاد عدد استخدامات كود الخصم",
            discount_code_customer_limit_reached: "استخدم العميل كود الخصم بالحد الأقصى",
          };
          throw new Error(financialInvoiceCreateError(result.error) || discountErrors[result.error || ""] || financialErrorMessage(result.error) || "تعذر حفظ فاتورة المبيعات كاملة");
        }
        const ipcResponseAt = performance.now();
        const patches = new Map((result.productPatches ?? []).map((product) => [product.id, product]));
        const nextProducts = products.map((product) => {
          const patch = patches.get(product.id);
          return patch ? { ...product, ...patch } : product;
        });
        const nextSalesInvoices = [result.invoice, ...salesInvoices.filter((item) => item.id !== result.invoice!.id)];
        const nextCashEntries = [...(result.cashEntries ?? []), ...cashEntries];
        const nextAuditLogs = [...(result.auditEntries ?? []), ...auditLogs].slice(0, 1000);
        const nextQuotations = effects?.quotationId
          ? quotations.map(quotation => quotation.id === effects.quotationId ? { ...quotation, status: "converted" as const, convertedInvoiceId: result.invoice!.id } : quotation)
          : quotations;
        adoptCommittedStorageRows(result.committedRows ?? {}, {
          products: nextProducts,
          auditLogs: nextAuditLogs,
          ...(collectionState.salesInvoices === "loaded" ? { salesInvoices: nextSalesInvoices } : {}),
          ...(collectionState.cashEntries === "loaded" ? { cashEntries: nextCashEntries } : {}),
          ...(effects?.quotationId ? { quotations: nextQuotations } : {}),
        });
        setProducts(nextProducts);
        setSalesInvoices(nextSalesInvoices);
        setCashEntries(nextCashEntries);
        setAuditLogs(nextAuditLogs);
        if (effects?.quotationId) setQuotations(nextQuotations);
        liveStateRef.current = {
          ...liveStateRef.current,
          products: nextProducts,
          salesInvoices: nextSalesInvoices,
          cashEntries: nextCashEntries,
          auditLogs: nextAuditLogs,
          quotations: nextQuotations,
        };
        setStockMovements((list) => list.length > 0 ? [...(result.movements ?? []).slice().reverse(), ...list] : list);
        window.dispatchEvent(new CustomEvent("autoparts:sale-committed", {
          detail: {
            shippingChanged: Boolean(effects?.deliveryOrders),
            branchStockPatches: result.branchStockPatches ?? [],
          },
        }));
        window.dispatchEvent(new CustomEvent("partflow:phase14b-sale-timing", {
          detail: {
            invoiceId: result.invoice.id,
            invoiceNumber: result.invoice.invoiceNumber,
            ipcDurationMs: ipcResponseAt - rendererSaleStartedAt,
            rendererSuccessHandlingMs: performance.now() - ipcResponseAt,
            main: result.timings ?? null,
          },
        }));
        if (result.revision !== undefined && !await window.desktopAPI.storage.adoptFinancialRevision?.(result.revision)) {
          throw new Error(financialInvoiceCreateError("invoice_reply_lost"));
        }
        clearPendingInvoice(key);
        return result.invoice;
      }

      if (inv.vat !== undefined) {
        const totals = calculateSalesTotals(inv.lines, inv.discount, inv.shippingFee, inv.vat);
        if (totals.invoiceNet !== inv.total) throw new Error("invalid_total");
        inv = { ...inv, vat: totals.vat };
      }
      const normalizedPayment = normalizeInitialSalesPayment({
        amountReceived: inv.amountReceived,
        overpayment: inv.overpayment,
        paymentType: inv.paymentType,
        paymentMethod: inv.paymentMethod,
        collectOnDelivery: inv.collectOnDelivery,
      });
      const id = effects?.invoiceId ?? uid("sal");
      const tender = splitSalesTender(inv.total, normalizedPayment.amountReceived, normalizedPayment.overpayment, inv.collectOnDelivery);
      assertWalkInSale(inv, tender);
      normalizedPayment.amountReceived = tender.paid;
      normalizedPayment.overpayment = tender.overpayment || undefined;
      const status = computeStatus(inv.total, tender.paid);
      const remaining = Math.max(
        0,
        moneySubtract(inv.total, normalizedPayment.amountReceived),
      );
      const invoicePriceType = inv.priceType ?? "wholesale";
      const enrichedLines = inv.lines.map((l) => {
        const lineWithPriceType = {
          ...l,
          priceType: l.priceType ?? (l.isRetailUnit ? "retail" : invoicePriceType),
        };
        const prod = products.find((p) => p.id === l.productId);
        return prod ? { ...lineWithPriceType, costPrice: saleLineCost(prod, l) } : lineWithPriceType;
      });
      const invoiceCashierId = inv.createdByUserId ?? currentUser?.id;
      const currentShift = shifts.find(
        (shift) => shift.status === "open" && shift.cashierId === invoiceCashierId,
      );
      const createdAt = new Date().toISOString();
      const branchSnapshot=shutdownPersistenceEntries(liveStateRef.current,unloadedDeferredKeysRef.current);
      const branchList=(branchSnapshot.branches as Branch[]|undefined)??lsGet('branches',DEFAULT_BRANCHES);
      const sourceBranch=inv.branchId??branchList.find(b=>b.isMain)?.id??branchList[0]?.id;
      const branchRows=(branchSnapshot.branchStocks as BranchStock[]|undefined)??lsGet('branchStocks',[]);
      const openingBranches=reconcileBranchStocks(branchRows,products,branchList);
      const saleBranches=effects?.branchStocks??changeBranchLines(openingBranches,sourceBranch!,enrichedLines.filter(l=>products.some(p=>p.id===l.productId)),products,-1);
      let full: SalesInvoice = {
        ...inv,
        ...normalizedPayment,
        ...(inv.customerId === WALK_IN_CUSTOMER.id ? { customerName: WALK_IN_CUSTOMER.name } : {}),
        branchId:sourceBranch,
        lines: enrichedLines,
        id,
        priceType: invoicePriceType,
        createdByUserId: inv.createdByUserId ?? currentUser?.id,
        shiftId: inv.shiftId ?? currentShift?.id,
        status,
        remaining,
        createdAt,
      };

      const initPaid = moneyAdd(full.amountReceived, full.overpayment ?? 0);
      if (initPaid > 0) {
        full = {
          ...full,
          paymentLog: [{
            id: uid("slog"),
            date: inv.date,
            amount: initPaid,
            paymentMethod: full.paymentMethod ?? "cash",
          }],
        };
      }

      const nextSalesInvoices = [full, ...salesInvoices];
      const nextProducts = products.map((product) => {
        const matchingLines = inv.lines.filter(
          (line) => line.productId === product.id,
        );
        return applySalesLinesToProductStock(product, matchingLines, "deduct");
      });
      const movements: StockMovement[] = inv.lines.map((line, index) => ({
        id: uid(`mov_s_${index}`),
        productId: line.productId,
        productName: line.productName,
        type: "sale",
        quantity: -line.quantity,
        isRetailUnit:line.isRetailUnit,
        unit: line.unitConversion ? line.unit : undefined,
        unitConversion: line.unitConversion,
        piecesPerUnit:products.find(p=>p.id===line.productId)?.piecesPerUnit,
        reason: `فاتورة مبيعات ${inv.invoiceNumber}`,
        referenceId: id,
        referenceType: "sale",
        date: inv.date,
      }));

      let nextCashEntries = cashEntries;
      // Credit applied above settles debt; only the original payment is cash.
      const totalCashReceived = initPaid;
      if (totalCashReceived > 0) {
        const cashShift = shifts.find(
          (shift) => shift.status === "open" && shift.cashierId === currentUser?.id,
        );
        const cashEntry: CashEntry = {
          id: uid("cash_s"),
          type: "sales-receipt",
          amount: totalCashReceived,
          description: `تحصيل فاتورة مبيعات ${inv.invoiceNumber} — ${inv.customerName}`,
          referenceId: id,
          date: inv.date,
          paymentMethod: full.paymentMethod,
          createdByUserId: currentUser?.id,
          shiftId: cashShift?.id,
          createdAt,
        };
        nextCashEntries = [cashEntry, ...cashEntries];
      }

      const auditEntries: AuditLog[] = [];
      const auditUser = currentUserRef.current;
      if (auditUser) {
        if (effects?.deliveryOrders?.[0]?.invoiceId === id) {
          const order = effects.deliveryOrders[0];
          auditEntries.push({
            id: uid("audit"),
            action: "invoice_sale_updated",
            entityLabel: inv.invoiceNumber,
            userId: auditUser.id,
            userName: auditUser.name,
            timestamp: createdAt,
            details: `إنشاء أمر توصيل ${order.orderNumber}`,
          });
        }
        auditEntries.push({
          id: uid("audit"),
          action: "invoice_sale_created",
          entityLabel: `${full.invoiceNumber} — ${full.customerName}`,
          userId: auditUser.id,
          userName: auditUser.name,
          timestamp: createdAt,
          details: `الإجمالي: ${full.total}`,
        });
      }
      const nextAuditLogs = [...auditEntries, ...auditLogs].slice(0, 1000);
      const nextQuotations = effects?.quotationId
        ? quotations.map((quotation) =>
            quotation.id === effects.quotationId
              ? { ...quotation, status: "converted" as const, convertedInvoiceId: id }
              : quotation,
          )
        : quotations;

      const persistence: Record<string, unknown> = {
        salesInvoices: nextSalesInvoices,
        products: nextProducts,
        cashEntries: nextCashEntries,
        auditLogs: nextAuditLogs,
        // Invoice forms without an explicit branch consume the default
        // allocation in this same transaction, rather than relying on the
        // Pro provider's later reconciliation/persistence effect.
        branchStocks:saleBranches,
      };
      if (effects?.deliveryOrders) persistence.deliveryOrders = effects.deliveryOrders;
      if (effects?.quotationId) persistence.quotations = nextQuotations;

      const durability = lsCommitSaleAwait(persistence, movements);
      saleDurabilityRef.current = durability;
      const committed = await durability;
      if (!committed) {
        throw new Error("تعذر حفظ فاتورة المبيعات كاملة. لم يتم تنفيذ أي جزء منها.");
      }

      setSalesInvoices(nextSalesInvoices);
      liveStateRef.current = {
        ...liveStateRef.current,
        salesInvoices: nextSalesInvoices,
        products: nextProducts,
        cashEntries: nextCashEntries,
        auditLogs: nextAuditLogs,
        quotations: nextQuotations,
      };
      setProducts(nextProducts);
      setCashEntries(nextCashEntries);
      setAuditLogs(nextAuditLogs);
      if (effects?.quotationId) setQuotations(nextQuotations);
      setStockMovements((list) =>
        list.length > 0 ? [...movements.slice().reverse(), ...list] : list,
      );
      window.dispatchEvent(new CustomEvent("autoparts:sale-committed", {
        detail: { shippingChanged: Boolean(effects?.deliveryOrders) },
      }));
      return full;
    } finally {
      saleCommitInFlightRef.current = false;
      saleDurabilityRef.current = null;
    }
  };
  const settleDeliveryOrderCod: AppActions["settleDeliveryOrderCod"] = async (orderId, paymentMethod) => {
    if (saleCommitInFlightRef.current) return { ok: false, error: "financial_commit_in_progress" };
    saleCommitInFlightRef.current = true;
    try {
      assertPaymentMethodAvailable(paymentMethod);
      if (!await hydrateCollections(["salesInvoices", "cashEntries"])) return { ok: false, error: "collection_load_failed" };
      const operation = withPendingPersistenceCollections(["salesInvoices", "cashEntries", "auditLogs", "deliveryOrders"], async () => {
        let result: import("../types").DeliverySettlementResult;
        if (isDesktop) {
          const commit = window.desktopAPI?.shipping?.settleCod;
          if (!commit) return { ok: false, error: "desktop_settlement_unavailable" };
          const current = liveStateRef.current;
          if (!await lsSetBatchAwait({ salesInvoices: current.salesInvoices, cashEntries: current.cashEntries, auditLogs: current.auditLogs }, true)) return { ok: false, error: "storage_write_failed" };
          result = await commit({ orderId, paymentMethod });
          if (!result.ok) return result;
          adoptCommittedStorageRows(result.committedRows ?? {});
        } else {
          const current = liveStateRef.current;
          const orders = lsGet<import("../types").DeliveryOrder[]>("deliveryOrders", []);
          const order = orders.find((item) => item.id === orderId);
          const invoice = current.salesInvoices.find((item) => item.id === order?.invoiceId);
          if (!order || !invoice) return { ok: false, error: !order ? "order_not_found" : "invoice_not_found" };
          if (order.method === "branch_driver" && order.shippingFee > 0 && !current.drivers.some((driver) => driver.id === order.driverId)) return { ok: false, error: "driver_not_found" };
          const calculated = calculateDeliverySettlement({ order, invoice, payoutEntry: current.cashEntries.find((entry) => entry.referenceId === `driver-delivery:${order.id}` && entry.amount < 0),
            paymentMethod, timestamp: new Date().toISOString(), makeId: uid });
          const cash = calculated.cashEntries.map(attachCashEntryToActiveShift);
          cashAggregate([current.settings.openingBalance, ...current.cashEntries.map((entry) => entry.amount), ...cash.map((entry) => entry.amount)]);
          const nextInvoices = current.salesInvoices.map((item) => item.id === invoice.id ? calculated.invoice : item);
          const nextCash = [...cash, ...current.cashEntries];
          const nextOrders = orders.map((item) => item.id === order.id ? calculated.order : item);
          if (!await lsSetBatchAwait({ salesInvoices: nextInvoices, cashEntries: nextCash, deliveryOrders: nextOrders })) return { ok: false, error: "storage_write_failed" };
          result = { ok: true, ...calculated, cashEntries: cash };
        }
        if (!result.invoice || !result.order) return { ok: false, error: "invalid_settlement_result" };
        const current = liveStateRef.current;
        const added = result.cashEntries ?? [];
        const cashIds = new Set(added.map((entry) => entry.id));
        setSalesInvoices(current.salesInvoices.map((item) => item.id === result.invoice!.id ? result.invoice! : item));
        setCashEntries([...added, ...current.cashEntries.filter((entry) => !cashIds.has(entry.id))]);
        if (result.auditEntries) {
          const audit = [...result.auditEntries, ...current.auditLogs];
          liveStateRef.current.auditLogs = audit;
          setAuditLogs(audit);
        }
        window.dispatchEvent(new Event("autoparts:delivery-settled"));
        return result;
      });
      saleDurabilityRef.current = operation.then((result) => result.ok, () => false);
      return await operation;
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "delivery_settlement_failed" };
    } finally { saleDurabilityRef.current = null; saleCommitInFlightRef.current = false; }
  };

  const recordSalesReceipt: AppActions["recordSalesReceipt"] = (id, amount, paymentMethod, notes) => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    assertPaymentMethodAvailable(paymentMethod);
    if (typeof amount !== "number" || !Number.isFinite(amount)) throw new Error("invalid_money:amount");
    assertMoney({ id, amount, paymentMethod, notes });
    if (amount <= 0) return Promise.resolve(undefined);
    if (window.desktopAPI) return recordDurablePayment("sale", id, amount, paymentMethod, notes);
    const current = liveStateRef.current;
    const original = current.salesInvoices.find((invoice) => invoice.id === id);
    if (!original) return Promise.resolve(undefined);
    if (original.collectOnDelivery && original.deliveryMethod === "branch_driver" && amount >= original.remaining && lsGet<import("../types").DeliveryOrder[]>("deliveryOrders", []).some((order) => order.invoiceId === id && order.method === "branch_driver" && order.shippingFee > 0 && !order.driverFeePaidAt)) {
      throw new Error("أكد توريد الأوردر من صفحة التوصيل لتسجيل التحصيل وصرف أجر السائق معًا");
    }
    cashAggregate([current.settings.openingBalance, ...current.cashEntries.map((entry) => entry.amount), amount]);
    const entry: import("../types").PaymentLogEntry = {
      id: uid("slog"),
      date: todayISO(),
      amount,
      paymentMethod: paymentMethod ?? "cash",
      notes: notes?.trim() || undefined,
    };
    const nextInvoices = current.salesInvoices.map<SalesInvoice>((inv) => {
        if (inv.id !== id) return inv;
        const cappedAmount = Math.min(amount, inv.remaining);
        const excess = moneySubtract(amount, cappedAmount);
        const received = moneyAdd(inv.amountReceived, cappedAmount);
        // Decrement the OUTSTANDING balance, not total − received. A sales return
        // keeps inv.total at the original amount but lowers inv.remaining to the
        // net owed; computing from total here would re-add the returned amount
        // (paying the remaining would wrongly leave the return still due).
        const newRemaining = Math.max(0, moneySubtract(inv.remaining, cappedAmount));
        return {
          ...inv,
          amountReceived: received,
          remaining: newRemaining,
          status: newRemaining <= 0 ? "paid" : "partial",
          overpayment: excess > 0 ? moneyAdd(inv.overpayment ?? 0, excess) : inv.overpayment,
          paymentLog: [...(inv.paymentLog ?? []), entry],
        };
      });
    const inv = original;
    if (inv) {
      const ce: CashEntry = {
        id: uid("cash_s"),
        type: "sales-receipt",
        amount,
        description: `دفعة على فاتورة مبيعات ${inv.invoiceNumber} — ${inv.customerName}`,
        referenceId: id,
        date: todayISO(),
        paymentMethod,
      };
      const nextCash = [attachCashEntryToActiveShift(ce), ...current.cashEntries];
      liveStateRef.current = { ...liveStateRef.current, salesInvoices: nextInvoices, cashEntries: nextCash };
      setSalesInvoices(nextInvoices);
      setCashEntries(nextCash);
      logAudit("invoice_sale_updated", `${inv.invoiceNumber} — ${inv.customerName}`, `دفعة: ${amount}`);
    }
    return Promise.resolve(undefined);
  };
  const prepareSaleEdit = (id: string, patch: Parameters<AppActions["updateSalesInvoice"]>[1]) => {
    assertMoney({ id, patch });
    const { salesInvoices, salesReturns, cashEntries } = liveStateRef.current;
    const inv = salesInvoices.find((s) => s.id === id);
    if (!inv || inv.cancelled) return;
    const lock = invoiceEditLock(inv, salesReturns, [], "sale", cashEntries);
    if (lock) {
      if (!isOnlyInvoiceNotesPatch(inv, patch)) throw new Error(`linked_invoice_edit_locked:${lock}`);
      return prepareInvoiceNotes(inv, patch.notes, salesInvoices, "salesInvoices", setSalesInvoices);
    }
    patch={...patch,lines:patch.lines.map(line=>{
      const product=liveStateRef.current.products.find(p=>p.id===line.productId);
      if(!product)throw new Error('product_not_found');
      return {...line,costPrice:editedSaleLineCost(product,line,inv.lines.find(old=>old.id===line.id)),subtotal:moneyMultiply(line.quantity,line.price)};
    })};
    const returnedByLine=new Map<string,number>();
    for(const ret of salesReturns.filter(r=>r.originalInvoiceId===id))for(const returned of ret.lines){
      const source=inv.lines.filter(line=>returned.sourceLineId?line.id===returned.sourceLineId:line.productId===returned.productId&&Boolean(line.isRetailUnit)===Boolean(returned.isRetailUnit));
      if(source.length!==1)throw new Error('returned_line_provenance_required');
      returnedByLine.set(source[0].id,moneyAdd(returnedByLine.get(source[0].id)||0,returned.quantity));
    }
    for(const [lineId,quantity] of returnedByLine){
      const previous=inv.lines.find(l=>l.id===lineId)!,next=patch.lines.find(l=>l.id===lineId);
      if(!next||Boolean(next.isRetailUnit)!==Boolean(previous.isRetailUnit)||next.quantity<quantity)throw new Error('cannot_change_returned_line_unit_or_quantity');
    }
    assertSalesPaymentTermsEditable(inv, patch);
    // Existing deferred invoices remain serviceable after a downgrade, but a
    // cash invoice cannot be converted to deferred without the add-on.
    if (
      isDesktop &&
      requiresCreditSalesFeature(
        patch.paymentType,
        patch.collectOnDelivery ?? inv.collectOnDelivery,
      ) &&
      inv.paymentType !== "account" &&
      !isFeatureEnabled(
        "creditSales",
        settings,
        licenseStatus?.license ?? null,
      )
    ) {
      throw new Error("ميزة البيع الآجل غير مفعّلة في الترخيص الحالي");
    }

    // Atomic stock update: restore old quantities and deduct new ones in a
    // single setProducts call to avoid intermediate re-renders with wrong
    // stock values (FIX-01: race condition).
    // Validate every derived obligation before touching stock, cash or ledger.
    const linesTotal = moneySum(patch.lines.map(line => line.subtotal));
    const shippingFee = patch.shippingFee ?? inv.shippingFee ?? 0;
    const vatInput = Object.hasOwn(patch, "vat") ? patch.vat : inv.vat;
    const taxTotals = vatInput === undefined ? undefined
      : calculateSalesTotals(patch.lines, patch.discount, shippingFee, vatInput);
    // Returns already applied to this invoice reduce what is owed; fold them into
    // the recompute so the edit doesn't silently re-add the returned amount.
    const returnsTotal = moneySum(salesReturns.filter(r => r.originalInvoiceId === id).map(r => r.total));
    const prevCash = moneyAdd(inv.amountReceived, inv.overpayment ?? 0);
    const fin = recomputeSalesInvoiceAfterEdit({
      linesTotal,
      discount: patch.discount ?? 0,
      shippingFee,
      totalWithVat: taxTotals?.invoiceNet,
      carriedPaid: patch.amountReceived,
      prevCash,
      returnsTotal,
    });
    assertWalkInSale({ ...inv, ...patch }, fin);

    const products=liveStateRef.current.products;
    const nextProducts=products.map(product=>{
      const old=inv.lines.filter(l=>l.productId===product.id),next=patch.lines.filter(l=>l.productId===product.id);
      if(!old.length&&!next.length)return product;
      return changeStockBaseUnits(product,product,moneySubtract(moneySum(old.map(l=>lineBaseUnits(product,l))),moneySum(next.map(l=>lineBaseUnits(product,l)))));
    });
    const branchSnapshot=shutdownPersistenceEntries(liveStateRef.current,unloadedDeferredKeysRef.current);
    const branchList=(branchSnapshot.branches as Branch[]|undefined)??lsGet('branches',DEFAULT_BRANCHES);
    const sourceBranch=inv.branchId??(branchList.length===1?branchList[0].id:undefined);
    const restored=returnBranchStocks((branchSnapshot.branchStocks as BranchStock[]|undefined)??lsGet('branchStocks',[]),branchList,sourceBranch,inv.lines,products);
    const nextBranchStocks=changeBranchLines(restored,sourceBranch!,patch.lines,products,-1);
    // Keep prior ledger entries. An edit posts only the change to the
    // original withdrawal, including the difference in loose pieces.
    const movements: StockMovement[] = nextProducts.flatMap((next, index) => {
      const old = products[index];
      const quantity = moneySubtract(next.quantity, old.quantity);
      const looseDelta = moneySubtract(next.looseQuantity ?? 0, old.looseQuantity ?? 0);
      if (quantity === 0 && looseDelta === 0) return [];
      const delta = moneyAdd(lineBaseUnits(old, { quantity }), looseDelta);
      return [{
        id: uid("mov_edit_s"), productId: next.id, productName: next.name, quantity, looseDelta,
        piecesPerUnit: next.piecesPerUnit, type: delta > 0 ? "adjustment-in" : "adjustment-out",
        branchId: sourceBranch, referenceId: id, referenceType: "sale", date: patch.date,
        reason: `تعديل فاتورة مبيعات ${inv.invoiceNumber}`,
      }];
    });
    const nextCash = fin.cashDelta === 0 ? cashEntries : [
      attachCashEntryToActiveShift({
        id: uid("cash_edit_s"),
        type: fin.cashDelta > 0 ? "sales-receipt" : "adjustment",
        amount: fin.cashDelta,
        description: `تعديل تحصيل فاتورة مبيعات ${inv.invoiceNumber} — ${inv.customerName}`,
        referenceId: id,
        date: todayISO(),
        paymentMethod: inv.paymentMethod,
      }),
      ...cashEntries,
    ];

    // FIX-02: Explicitly preserve paymentLog so it is never accidentally
    // overwritten by a patch that does not include it.
    const entries = {
      products: nextProducts,
      branchStocks: nextBranchStocks,
      cashEntries: nextCash,
      salesInvoices: salesInvoices.map((s) =>
        s.id === id
          ? {
            ...s, ...patch,
            paymentLog: s.paymentLog,
            amountReceived: fin.amountReceived,
            total: fin.total,
            vat: taxTotals?.vat,
            remaining: fin.remaining,
            status: fin.status,
            overpayment: fin.overpayment > 0 ? fin.overpayment : undefined,
          }
          : s
      ),
      auditLogs: financialMutationAudit("invoice_sale_updated", `${inv.invoiceNumber} — ${inv.customerName}`, "تعديل الفاتورة"),
    };
    return { full: undefined, documentId: id, entries, movements, publish() {
      Object.assign(liveStateRef.current, entries);
      setProducts(entries.products);
      setCashEntries(entries.cashEntries);
      setSalesInvoices(entries.salesInvoices);
      setAuditLogs(entries.auditLogs);
    } };
  };
  const updateSalesInvoice: AppActions["updateSalesInvoice"] = (id, patch) => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    const plan = prepareSaleEdit(id, patch);
    if (plan) publishFinancialMutation(plan, false);
  };
  const updateSalesInvoiceAwait = (id: string, patch: Parameters<AppActions["updateSalesInvoice"]>[1]) =>
    commitFinancialMutation("salesInvoices", id, () => prepareSaleEdit(id, patch), "تعذّر حفظ تعديل فاتورة المبيعات.");

  const prepareSaleCancellation = (id: string, refundMode?: "cash" | "credit") => {
    const { salesInvoices, salesReturns, cashEntries } = liveStateRef.current;
    const inv = salesInvoices.find((i) => i.id === id);
    if (!inv || inv.cancelled) return;

    const totalCollected = moneyAdd(inv.amountReceived, inv.overpayment ?? 0);
    const cancellationRefunds = refundMode === "cash" ? getSalesRefundPayments(inv, totalCollected, salesReturns, cashEntries) : [];
    if (refundMode === "cash" && cancellationRefunds.reduce((sum, payment) => sum + payment.amount, 0) + 0.005 < totalCollected) throw new Error("تعذر تحديد وسيلة التحصيل الأصلية لكل المبلغ المطلوب رده");
    // Only the units that have NOT already come back are restored.
    //
    // A sales return already put its own quantity back on the shelf, and the
    // invoice keeps its original lines (settleSalesInvoiceReturn leaves them
    // untouched on purpose). Restoring the full lines here therefore returned
    // the same goods twice: sell 10, return 4, cancel -> stock +14. That is
    // the double-count deleteSalesInvoice refuses outright; cancelling stays
    // available because it is a legitimate action, it just has to net off
    // what the returns already handled.
    let restorableLines=inv.lines.map(line=>({...line}));
    for(const ret of salesReturns.filter(r=>r.originalInvoiceId===id))for(const returned of ret.lines){
      let left=returned.quantity;
      for(const line of restorableLines.filter(l=>returned.sourceLineId?l.id===returned.sourceLineId:l.productId===returned.productId&&Boolean(l.isRetailUnit)===Boolean(returned.isRetailUnit))){
        const used=Math.min(left,line.quantity);line.quantity=moneySubtract(line.quantity,used);left=moneySubtract(left,used);
      }
    }
    restorableLines=restorableLines.filter(line=>line.quantity>0);
    const products=liveStateRef.current.products;
    const nextProducts=products.map(p=>applySalesLinesToProductStock(p,restorableLines.filter(l=>l.productId===p.id),'add'));
    const snapshot=shutdownPersistenceEntries(liveStateRef.current,unloadedDeferredKeysRef.current);
    const nextBranchStocks=returnBranchStocks((snapshot.branchStocks as BranchStock[]|undefined)??lsGet('branchStocks',[]),(snapshot.branches as Branch[]|undefined)??lsGet('branches',DEFAULT_BRANCHES),inv.branchId,restorableLines,products);
    const refunds = cancellationRefunds.map((payment) => attachCashEntryToActiveShift({
        id: uid("cash_cancel_s"), type: "adjustment" as const, amount: -payment.amount,
        description: `رد مبلغ إلغاء فاتورة مبيعات ${inv.invoiceNumber}`, referenceId: id,
        date: todayISO(), paymentMethod: payment.paymentMethod,
    }));
    if (totalCollected > 0 && !refundMode) throw new Error("اختر طريقة تسوية المبلغ المُحصَّل");
    const timestamp = new Date().toISOString();
    const cancelled = {
      ...inv, cancelled: true, cancelledAt: timestamp, remaining: 0, amountReceived: 0,
      overpayment: refundMode === "credit" && totalCollected > 0 ? totalCollected : undefined,
    };
    const auditDetails = totalCollected > 0 && refundMode
      ? refundMode === "cash"
        ? `ردّ نقدي ${totalCollected}`
        : `تحويل رصيد دائن ${totalCollected}`
      : undefined;
    const cancelDate = todayISO();
    const cancelMovements: StockMovement[] = restorableLines.map((l, idx) => ({
      id: uid(`mov_cancel_${idx}`),
      productId: l.productId,
      productName: l.productName,
      type: "return" as const,
      quantity: l.quantity,
      isRetailUnit:l.isRetailUnit,
      unit: l.unitConversion ? l.unit : undefined,
      unitConversion: l.unitConversion,
      piecesPerUnit:products.find(p=>p.id===l.productId)?.piecesPerUnit,
      reason: `إلغاء فاتورة مبيعات ${inv.invoiceNumber}`,
      referenceId: id,
      referenceType: "sale" as const,
      branchId: inv.branchId,
      date: cancelDate,
    }));
    const entries = {
      salesInvoices: salesInvoices.map(invoice => invoice.id === id ? cancelled : invoice),
      cashEntries: refunds.length ? [...refunds, ...cashEntries] : cashEntries,
      products: nextProducts,
      branchStocks: nextBranchStocks,
      auditLogs: financialMutationAudit("invoice_sale_cancelled", `${inv.invoiceNumber} — ${inv.customerName}`, auditDetails),
    };
    return { full: undefined, documentId: id, entries, movements: cancelMovements, publish() {
      Object.assign(liveStateRef.current, entries);
      setProducts(entries.products);
      setCashEntries(entries.cashEntries);
      setSalesInvoices(entries.salesInvoices);
      setAuditLogs(entries.auditLogs);
      window.dispatchEvent(new CustomEvent("autoparts:invoice-cancelled", { detail: { invoiceId: id } }));
    } };
  };
  const cancelSalesInvoice: AppActions["cancelSalesInvoice"] = (id, mode) => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    const plan = prepareSaleCancellation(id, mode);
    if (plan) publishFinancialMutation(plan, false);
  };
  const cancelSalesInvoiceAwait = (id: string, mode?: "cash" | "credit") =>
    commitFinancialMutation("salesInvoices", id, () => prepareSaleCancellation(id, mode), "تعذّر حفظ إلغاء الفاتورة.");
  const deleteSalesInvoice: AppActions["deleteSalesInvoice"] = (id) => {
    if (saleCommitInFlightRef.current) return false;
    const { salesInvoices, salesReturns, cashEntries } = liveStateRef.current;
    const inv = salesInvoices.find((i) => i.id === id);
    if (!inv) return false;
    if (isDesktop && inv.paymentLog?.some(entry => entry.operationId)) return false;
    // BUG-03: a return already restored part of this invoice's stock and may
    // have refunded cash; reversing the full original lines on delete would
    // double-count both. Returns must be removed first (no UI for that yet).
    if (salesReturns.some((r) => r.originalInvoiceId === id)) return false;
    if (!inv.cancelled) {
      const productsBefore = liveStateRef.current.products;
      const nextProducts = productsBefore.map((p) => {
        const matchingLines = inv.lines.filter((x) => x.productId === p.id);
        return applySalesLinesToProductStock(p, matchingLines, "add");
      });
      liveStateRef.current.products = nextProducts;
      setProducts(nextProducts);
      syncBranchStocksForInvoiceLines(inv.branchId, inv.lines, 1, productsBefore, nextProducts);
    }
    setSalesInvoices((list) => list.filter((i) => i.id !== id));
    const removedMovements = removeStockMovementsByReference(id);
    setCashEntries((list) => list.filter((c) => c.referenceId !== id));
    logAudit(
      "invoice_sale_deleted",
      `${inv.invoiceNumber} — ${inv.customerName}`,
      `المستلم: ${inv.amountReceived}`,
      {
        kind: "sales-invoice",
        invoice: inv,
        cashEntries: cashEntries.filter((c) => c.referenceId === id),
        // Comes from the ledger removal itself. Filtering the in-memory cache
        // would produce an empty snapshot whenever the ledger has not been
        // hydrated — and the undo would then silently restore no movements.
        stockMovements: removedMovements,
      }
    );
    return true;
  };

  // Restore a deleted invoice from its audit-log snapshot: re-insert the
  // invoice, its cash entries and stock movements, and re-apply the stock
  // effect the delete reversed. The snapshot is consumed so an entry can only
  // be restored once; blocked if the id or invoice number exists again.
  const restoreDeletedInvoice = (auditId: string): boolean => {
    const entry = auditLogs.find((a) => a.id === auditId);
    const snap = entry?.snapshot;
    if (!entry || !snap) return false;
    if (snap.kind === "sales-invoice") {
      const inv = snap.invoice as SalesInvoice;
      if (salesInvoices.some((i) => i.id === inv.id || i.invoiceNumber === inv.invoiceNumber)) {
        return false;
      }
      setSalesInvoices((list) => [inv, ...list]);
      if (!inv.cancelled) {
        const productsBefore = liveStateRef.current.products;
        const nextProducts = productsBefore.map((p) => {
          const matchingLines = inv.lines.filter((l) => l.productId === p.id);
          return applySalesLinesToProductStock(p, matchingLines, "deduct");
        });
        liveStateRef.current.products = nextProducts;
        setProducts(nextProducts);
        syncBranchStocksForInvoiceLines(inv.branchId, inv.lines, -1, productsBefore, nextProducts);
      }
    } else {
      const inv = snap.invoice as PurchaseInvoice;
      if (purchaseInvoices.some((i) => i.id === inv.id || i.invoiceNumber === inv.invoiceNumber)) {
        return false;
      }
      setPurchaseInvoices((list) => [inv, ...list]);
      const productsBefore = liveStateRef.current.products;
      const nextProducts = productsBefore.map((p) => {
        const totalQty = inv.lines
          .filter((l) => l.productId === p.id)
          .reduce((sum, l) => sum + l.quantity, 0);
        if (totalQty === 0) return p;
        return { ...p, quantity: p.quantity + totalQty };
      });
      liveStateRef.current.products = nextProducts;
      setProducts(nextProducts);
      syncBranchStocksForInvoiceLines(inv.branchId, inv.lines, 1, productsBefore, nextProducts);
    }
    setCashEntries((list) => [...snap.cashEntries, ...list]);
    appendStockMovements(snap.stockMovements);
    setAuditLogs((list) =>
      list.map((a) => (a.id === auditId ? { ...a, snapshot: undefined } : a))
    );
    logAudit("invoice_restored", entry.entityLabel, "استعادة من سجل النشاط");
    return true;
  };

  const clearAuditLogs = useCallback((daysOlderThan?: number) => {
    setAuditLogs((current) => {
      if (!daysOlderThan || daysOlderThan <= 0) {
        lsSet("auditLogs", []);
        return [];
      }
      const cutoff = Date.now() - daysOlderThan * 86400000;
      const filtered = current.filter((log) => new Date(log.timestamp).getTime() >= cutoff);
      lsSet("auditLogs", filtered);
      return filtered;
    });
  }, []);

  // Automatic pruning of old audit logs based on settings.auditLogPruneDays
  useEffect(() => {
    const days = settings.auditLogPruneDays;
    if (days && days > 0) {
      clearAuditLogs(days);
    }
  }, [settings.auditLogPruneDays, clearAuditLogs]);

  // Periodic pruning of auto-backup history to max 5 records & memory cache cleanup
  useEffect(() => {
    try {
      const history = lsGet<Array<{ id: string; timestamp: string }>>("inventory_auto_backups_history", []);
      if (Array.isArray(history) && history.length > 5) {
        const pruned = history.slice(0, 5);
        lsSet("inventory_auto_backups_history", pruned);
      }
      pruneStorageMemoryCache(1000);
    } catch {
      /* ignore storage pruning errors */
    }
  }, []);

  // Shifts
  const activeShift = useMemo(() => {
    if (!currentUser) return null;
    return shifts.find((s) => s.status === "open" && s.cashierId === currentUser.id) || null;
  }, [shifts, currentUser]);

  const openShift: AppActions["openShift"] = useCallback(
    (opts) => {
      const cashier = currentUserRef.current;
      if (!cashier) throw new Error("يجب تسجيل الدخول لفتح وردية");
      assertMoney(opts);
      const openingCash = Number(opts.openingCash);
      if (!Number.isFinite(openingCash) || openingCash < 0) {
        throw new Error("الرصيد الافتتاحي يجب أن يكون رقمًا صحيحًا لا يقل عن صفر");
      }
      const existing = shifts.find((s) => s.status === "open" && s.cashierId === cashier.id);
      if (existing) return existing;

      const nextNumber =
        (shifts.length > 0 ? Math.max(...shifts.map((s) => s.shiftNumber || 0)) : 0) + 1;
      const newShift: CashierShift = {
        id: uid("shift"),
        shiftNumber: nextNumber,
        cashierId: cashier.id,
        cashierName: cashier.name || cashier.username,
        cashierUsername: cashier.username,
        openedAt: new Date().toISOString(),
        status: "open",
        openingCash,
        expectedCash: openingCash,
        totalSalesCount: 0,
        totalSalesAmount: 0,
        totalCashAdditions: 0,
        totalCashSales: 0,
        totalVisaSales: 0,
        totalCreditSales: 0,
        totalRefunds: 0,
        totalExpenses: 0,
        salesInvoiceIds: [],
        note: opts.note?.trim(),
        branchId: opts.branchId,
        branchName: opts.branchName,
      };

      setShifts((prev) => [newShift, ...prev]);
      logAudit(
        "shift_opened",
        "وردية كاشير",
        `فتح وردية رقم #${nextNumber} — رصيد افتتاحي: ${newShift.openingCash}`,
        undefined,
        cashier
      );
      return newShift;
    },
    [shifts, logAudit]
  );

  const getShiftSummary: AppActions["getShiftSummary"] = useCallback(
    (shiftId) => {
      const shift = shifts.find((s) => s.id === shiftId);
      if (!shift) throw new Error("الوردية غير موجودة");
      return computeShiftSummary({ shift, salesInvoices, cashEntries, salesReturns });
    },
    [shifts, salesInvoices, cashEntries, salesReturns]
  );

  const shiftCloseInFlightRef = useRef(new Set<string>());
  const closeShift: AppActions["closeShift"] = useCallback(
    async (shiftId, closingCashActual, note, paymentActuals) => {
      if (shiftCloseInFlightRef.current.has(shiftId)) throw new Error("shift_close_in_progress");
      if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
      shiftCloseInFlightRef.current.add(shiftId);
      saleCommitInFlightRef.current = true;
      try {
      assertMoney({ closingCashActual });
      const shift = liveStateRef.current.shifts.find((item) => item.id === shiftId);
      if (!shift) throw new Error("الوردية غير موجودة");
      if (shift.status !== "open") throw new Error("هذه الوردية مقفولة بالفعل");
      const actor = currentUserRef.current;
      if (!actor) throw new Error("يجب تسجيل الدخول لتقفيل الوردية");
      if (actor.role !== "owner" && shift.cashierId !== actor.id) {
        throw new Error("لا يمكن للمستخدم تقفيل وردية كاشير آخر");
      }
      const closingCash = Number(closingCashActual);
      if (!Number.isFinite(closingCash) || closingCash < 0) {
        throw new Error("النقدية الفعلية يجب أن تكون رقمًا صحيحًا لا يقل عن صفر");
      }
      if (!await hydrateCollections(["salesInvoices", "cashEntries", "salesReturns"], true)) throw new Error("shift_financial_records_unavailable");
      if (liveStateRef.current.shifts.find(item => item.id === shiftId)?.status !== "open") throw new Error("هذه الوردية مقفولة بالفعل");
      // Display callbacks can have been captured before deferred hydration.
      // Closing is a command: use the complete live records just loaded above.
      const current = liveStateRef.current;
      const summary = computeShiftSummary({ shift, salesInvoices: current.salesInvoices, cashEntries: current.cashEntries, salesReturns: current.salesReturns });
      const reconciliation = paymentActuals ? reconcileShiftPayments(summary, paymentActuals) : {};
      const now = new Date().toISOString();
      const diff = moneySubtract(closingCash, summary.expectedCash);

      const updated: CashierShift = {
        ...summary,
        status: "closed",
        closedAt: now,
        ...reconciliation,
        closingCashActual: closingCash,
        difference: diff,
        note: note?.trim() || summary.note,
      };

      const nextShifts = liveStateRef.current.shifts.map(item => item.id === shiftId ? updated : item);
      const persisted = await lsSetBatchAwait({ ...shutdownPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current), shifts: nextShifts });
      if (!persisted) throw new Error("shift_close_persistence_failed");
      liveStateRef.current.shifts = nextShifts;
      setShifts(nextShifts);
      logAudit(
        "shift_closed",
        `إغلاق وردية كاشير #${updated.shiftNumber}`,
        `المتوقع: ${summary.expectedCash} | الفعلي: ${closingCash} | الفارق: ${diff}` +
          (paymentActuals ? ` | مطابقة غير النقدي: ${JSON.stringify(reconciliation)}` : "")
      );
      return updated;
      } finally {
        shiftCloseInFlightRef.current.delete(shiftId);
        saleCommitInFlightRef.current = false;
      }
    },
    [hydrateCollections, logAudit]
  );

  // Returns
  const prepareSalesReturn = (r: Parameters<AppActions["addSalesReturn"]>[0]) => {
    const { salesInvoices, salesReturns, products, cashEntries } = liveStateRef.current;
    if (typeof r.total !== "number" || !Number.isFinite(r.total)) throw new Error("invalid_money:total");
    
    assertMoney({ r });
    // Defense in depth (OBS-08): the UI blocks returns on cancelled invoices,
    // but a cancelled invoice already restored its stock — a return would
    // double-restore it and could refund cash from the retained credit.
    const original = salesInvoices.find((inv) => inv.id === r.originalInvoiceId);
    if (original?.cancelled) {
      throw new Error("لا يمكن إنشاء مرتجع لفاتورة ملغاة");
    }
    if (!original) throw new Error("الفاتورة الأصلية غير موجودة");
    const previousReturns = salesReturns.filter((item) => item.originalInvoiceId === original.id);
    const previousReturnsTotal = moneySum(previousReturns.map((item) => item.total));
    const priorLines = previousReturns.flatMap((item) => item.lines);
    const lines = validateReturnLines(original.lines, r.lines, priorLines,
      line => salesReturnUnitPrice(original, line),
      (line, quantity, prior) => salesReturnSubtotal(original, line, quantity, prior));
    if (r.customerId !== original.customerId || !sameFinancialValue(r.total, moneySum(lines.map((line) => line.subtotal)))) throw new Error("بيانات المرتجع لا تطابق الفاتورة الأصلية");
    for (const line of lines) {
      if (original.vat) {
        const source = original.lines.find(item => item.id === line.sourceLineId)!;
        line.vatAmount = salesReturnVatAllocation(original, source, line.quantity, priorLines).vatAmount;
        priorLines.push(line);
      } else {
        delete line.vatAmount;
      }
      const product = products.find((item) => item.id === line.productId);
      if (product?.returnable === false) throw new Error("هذا المنتج غير قابل للإرجاع");
      if (product) line.costPrice ??= saleLineCost(product, line);
    }
    r = { ...r, lines, originalInvoiceNumber: original.invoiceNumber, customerName: original.customerName };
    if (r.total < 0 || r.total > original.total - previousReturnsTotal + 0.005) throw new Error("قيمة المرتجع تتجاوز المتاح للإرجاع من الفاتورة");
    const canReduceDebt = canApplyDebtFirst(original);
    if (r.settlementMode === "debt-first" && !canReduceDebt) throw new Error("تغيّر رصيد الفاتورة. حدّث الفاتورة وأعد اختيار التسوية.");
    const refundCollected = r.refundCash !== false || !canReduceDebt;
    const settlement = settleSalesInvoiceReturn(original, { ...r, refundCash: refundCollected }, previousReturnsTotal);
    const refundPayments = getSalesRefundPayments(original, settlement.cashRefund, salesReturns, cashEntries);
    const refundAmount = moneySum(refundPayments.map((payment) => payment.amount));
    if (refundAmount < settlement.cashRefund && !sameFinancialValue(refundAmount, settlement.cashRefund)) throw new Error("تعذر تحديد وسيلة التحصيل الأصلية لكل المبلغ المطلوب رده");
    cashAggregate([liveStateRef.current.settings.openingBalance, ...cashEntries.map((entry) => entry.amount), -refundAmount]);
    assertMoney(lines);
    const nextProducts = products.map((product) => applySalesLinesToProductStock(product, r.lines.filter((line) => line.productId === product.id), "add"));
    const branchSnapshot = shutdownPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current);
    const nextBranchStocks = returnBranchStocks((branchSnapshot.branchStocks as BranchStock[]|undefined)??lsGet('branchStocks',[]), (branchSnapshot.branches as Branch[]|undefined)??lsGet('branches',DEFAULT_BRANCHES), original.branchId, r.lines, products);
    const id = uid("sr");
    const salesReturnNums = salesReturns.map((x) => parseInt(x.returnNumber.replace(/\D/g, ""), 10)).filter((n) => !isNaN(n));
    const currentMax = salesReturnNums.length ? salesReturnNums.reduce((a, b) => (a > b ? a : b), 0) : 0;
    const storedMax = parseInt(localStorage.getItem("seq_sales_return") || "0", 10);
    const absoluteMax = Math.max(currentMax, storedMax);
    const nextSRNum = absoluteMax + 1;
    const num = `SR-${nextSRNum.toString().padStart(4, "0")}`;

    const full: SalesReturn = {
      ...r,
      vatAmount: original.vat ? moneySum(lines.map(line => line.vatAmount ?? 0)) : undefined,
      vatRate: original.vat?.rate,
      settlementMode: refundCollected ? "original-payment" : "debt-first",
      creditCreated: refundCollected ? undefined : Math.max(0, moneySubtract(settlement.invoice.overpayment ?? 0, original.overpayment ?? 0)),
      refundCash: refundPayments.some((payment) => payment.paymentMethod === "cash"),
      refundPayments,
      refundAmount,
      id,
      returnNumber: num,
      createdAt: new Date().toISOString(),
    };
    const movements: StockMovement[] = r.lines.map((l, idx) => ({
      id: uid(`mov_sr_${idx}`),
      productId: l.productId,
      productName: l.productName,
      type: "return",
      quantity: l.quantity,
      referenceId: id,
      referenceType: "sale",
      branchId: original.branchId,
      isRetailUnit: l.isRetailUnit,
      unit: l.unitConversion ? l.unit : undefined,
      unitConversion: l.unitConversion,
      piecesPerUnit: products.find((p) => p.id === l.productId)?.piecesPerUnit,
      date: r.date,
      reason: `مرتجع مبيعات ${num}`,
    }));
    const nextCashEntries = refundPayments.length > 0
      ? [...refundPayments.map((payment) => attachCashEntryToActiveShift({
        id: uid("cash_sr"), type: "adjustment", amount: -payment.amount,
        description: `رد مبلغ مرتجع مبيعات ${num} — ${r.customerName}`,
        referenceId: id, date: r.date, paymentMethod: payment.paymentMethod, branchId: original.branchId,
      })), ...cashEntries] : cashEntries;
    const entries = {
      salesReturns: [full, ...salesReturns],
      products: nextProducts,
      salesInvoices: salesInvoices.map(inv => inv.id === original.id ? settlement.invoice : inv),
      cashEntries: nextCashEntries,
      branchStocks: nextBranchStocks,
      auditLogs: financialMutationAudit("return_sale_created", `${num} — ${r.customerName}`, `الإجمالي: ${r.total}`),
    };
    return { full, documentId: full.id, entries, movements, publish() {
      localStorage.setItem("seq_sales_return", nextSRNum.toString());
      Object.assign(liveStateRef.current, entries);
      setSalesReturns(entries.salesReturns);
      setProducts(entries.products);
      setSalesInvoices(entries.salesInvoices);
      setCashEntries(entries.cashEntries);
      setAuditLogs(entries.auditLogs);
      window.dispatchEvent(new CustomEvent("autoparts:sales-return-created", { detail: { invoiceId: original.id, returnId: full.id } }));
    } };
  };

  const preparePurchaseReturn = (r: Parameters<AppActions["addPurchaseReturn"]>[0]) => {
    const { purchaseInvoices, purchaseReturns, products } = liveStateRef.current;
    if (typeof r.total !== "number" || !Number.isFinite(r.total)) throw new Error("invalid_money:total");
    
    assertMoney({ r });
    const original = purchaseInvoices.find((invoice) => invoice.id === r.originalInvoiceId);
    if (!original) throw new Error("الفاتورة الأصلية غير موجودة");
    const lines = validateReturnLines(original.lines, r.lines);
    if (r.supplierId !== original.supplierId || !sameFinancialValue(r.total, moneySum(lines.map((line) => line.subtotal)))) throw new Error("بيانات المرتجع لا تطابق الفاتورة الأصلية");
    r = { ...r, lines, originalInvoiceNumber: original.invoiceNumber, supplierName: original.supplierName };
    const settledInvoice = settlePurchaseInvoiceReturn(original, r);
    const linesByProduct = new Map<string, typeof lines>();
    for (const line of lines) {
      if (!products.some(product => product.id === line.productId)) throw new Error("الرصيد المتاح بالمخزون غير كافٍ للإرجاع");
      const group = linesByProduct.get(line.productId) ?? [];
      group.push(line);
      linesByProduct.set(line.productId, group);
    }

    const inventoryCostAdjustments: NonNullable<PurchaseReturn["inventoryCostAdjustments"]> = [];
    const nextProducts = products.map(product => {
      const matchingLines = linesByProduct.get(product.id);
      if (!matchingLines) return product;
      const removedBaseUnits = moneySum(matchingLines.map(line => lineBaseUnits(product, line)));
      const nextStock = changeStockBaseUnits(product, product, -removedBaseUnits);
      const valuation = purchaseReturnValuation(product, removedBaseUnits, moneySum(matchingLines.map(line => line.subtotal)));
      if (valuation.adjustment) inventoryCostAdjustments.push({ productId: product.id, ...valuation.adjustment });
      return { ...nextStock, avgCost: valuation.avgCost };
    });
    const branchSnapshot = shutdownPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current);
    const nextBranchStocks = returnBranchStocks(
      branchSnapshot.branchStocks as BranchStock[] ?? [], branchSnapshot.branches as Branch[] ?? DEFAULT_BRANCHES,
      original.branchId, lines.map(line => ({ ...line, quantity: -line.quantity })), products,
    );
    const id = uid("pr");
    const purchaseReturnNums = purchaseReturns.map((x) => parseInt(x.returnNumber.replace(/\D/g, ""), 10)).filter((n) => !isNaN(n));
    const currentMax = purchaseReturnNums.length ? purchaseReturnNums.reduce((a, b) => (a > b ? a : b), 0) : 0;
    const storedMax = parseInt(localStorage.getItem("seq_purchase_return") || "0", 10);
    const absoluteMax = Math.max(currentMax, storedMax);
    const nextPRNum = absoluteMax + 1;
    const num = `PR-${nextPRNum.toString().padStart(4, "0")}`;

    const full: PurchaseReturn = {
      ...r,
      inventoryCostAdjustments: inventoryCostAdjustments.length > 0 ? inventoryCostAdjustments : undefined,
      id,
      returnNumber: num,
      createdAt: new Date().toISOString(),
    };
    const movements: StockMovement[] = r.lines.map((l, idx) => ({
      id: uid(`mov_pr_${idx}`),
      productId: l.productId,
      productName: l.productName,
      type: "return",
      quantity: -l.quantity,
      referenceId: id,
      referenceType: "purchase",
      isRetailUnit: l.isRetailUnit,
      unit: l.unitConversion ? l.unit : undefined,
      unitConversion: l.unitConversion,
      branchId: original.branchId,
      date: r.date,
      reason: `مرتجع توريد ${num}`,
    }));
    const entries = {
      purchaseReturns: [full, ...purchaseReturns],
      products: nextProducts,
      purchaseInvoices: purchaseInvoices.map(invoice => invoice.id === original.id ? settledInvoice : invoice),
      branchStocks: nextBranchStocks,
      auditLogs: financialMutationAudit("return_purchase_created", `${num} — ${r.supplierName}`,
        inventoryCostAdjustments.length
          ? `الإجمالي: ${r.total} · فرق تكلفة المخزون: ${moneySum(inventoryCostAdjustments.map(row => row.difference))}`
          : `الإجمالي: ${r.total}`),
    };
    return { full, documentId: full.id, entries, movements, publish() {
      localStorage.setItem("seq_purchase_return", nextPRNum.toString());
      Object.assign(liveStateRef.current, entries);
      setPurchaseReturns(entries.purchaseReturns);
      setProducts(entries.products);
      setPurchaseInvoices(entries.purchaseInvoices);
      setAuditLogs(entries.auditLogs);
    } };
  };

  function financialMutationAudit(action: AuditAction, entityLabel: string, details?: string, cashEntryId?: string): AuditLog[] {
    const user = currentUserRef.current;
    const history = liveStateRef.current.auditLogs;
    return user ? [{
      action, entityLabel, details, id: uid("audit"),
      userId: user.id, userName: user.name, timestamp: new Date().toISOString(),
      ...(cashEntryId ? { cashEntryId } : {}),
    }, ...history].slice(0, 1000) : history;
  }

  function prepareInvoiceNotes<T extends SalesInvoice | PurchaseInvoice>(
    invoice: T, notes: string | undefined, invoices: T[],
    entity: "salesInvoices" | "purchaseInvoices", publishInvoices: (rows: T[]) => void,
  ): FinancialMutation<void> {
    const rows = invoices.map(row => row.id === invoice.id ? { ...row, notes } : row);
    const auditLogs = financialMutationAudit(
      entity === "salesInvoices" ? "invoice_sale_updated" : "invoice_purchase_updated",
      invoice.invoiceNumber, "تعديل الملاحظات الداخلية",
    );
    const entries = { [entity]: rows, auditLogs };
    return {
      full: undefined, documentId: invoice.id, entries, movements: [],
      publish() {
        Object.assign(liveStateRef.current, entries);
        publishInvoices(rows);
        setAuditLogs(auditLogs);
      },
    };
  }

  type FinancialMutation<T> = {
    full: T;
    documentId: string;
    entries: Record<string, unknown> & { branchStocks?: BranchStock[] };
    movements: StockMovement[];
    publish: () => void;
  };
  function publishFinancialMutation<T>(plan: FinancialMutation<T>, durable: boolean): T {
    plan.publish();
    if (durable) {
      setStockMovements(list => list.length ? [...plan.movements.slice().reverse(), ...list] : list);
    } else {
      appendStockMovements(plan.movements);
      lsSetBatch({ ...stateOwnedPersistenceEntries(liveStateRef.current, unloadedDeferredKeysRef.current), ...(plan.entries.branchStocks ? { branchStocks: plan.entries.branchStocks } : {}) });
    }
    if (plan.entries.branchStocks) window.dispatchEvent(new CustomEvent("autoparts:stock-committed", { detail: { branchStockPatches: plan.entries.branchStocks } }));
    return plan.full;
  }
  async function commitFinancialMutation<T>(
    entity: FinancialMutationProof["entity"], invoiceId: string,
    prepare: () => FinancialMutation<T> | undefined, message: string,
  ): Promise<T> {
    if (saleCommitInFlightRef.current) throw new Error("يوجد حفظ قيد التنفيذ");
    if (!window.desktopAPI) {
      const plan = prepare();
      if (!plan) throw new Error(message);
      return publishFinancialMutation(plan, false);
    }
    const user = currentUserRef.current;
    const receipt = window.desktopAPI.storage.financialMutationReceipt;
    if (!user || !receipt) throw new Error(message);
    const pendingKey = `partflow_pending_mutation:${user.id}:${entity}:${invoiceId}`;
    saleCommitInFlightRef.current = true;
    try {
      const pending = localStorage.getItem(pendingKey);
      if (pending) {
        const previous = await receipt(pending);
        if (!previous.ok) throw new Error("تعذّر تأكيد نتيجة الحفظ السابق.");
        if (previous.document === null) throw new Error("سبق حفظ العملية، لكن المستند غير متاح في قاعدة البيانات الحالية.");
        if (previous.document) {
          await refreshFinancialState();
          localStorage.removeItem(pendingKey);
          return (entity.endsWith("Returns") || entity === "cashEntries" ? previous.document : undefined) as T;
        }
        localStorage.removeItem(pendingKey);
      }
      if (!await flushPendingWritesNow(true)) throw new Error("تعذّر تثبيت التغييرات السابقة");
      const plan = prepare();
      if (!plan) throw new Error(message);
      const operationId = crypto.randomUUID();
      localStorage.setItem(pendingKey, operationId);
      const write = lsCommitSaleAwait(plan.entries, plan.movements, { operationId, entity, documentId: plan.documentId }).then(saved => {
        if (!saved) throw new Error(message);
        const result = publishFinancialMutation(plan, true);
        localStorage.removeItem(pendingKey);
        return result;
      });
      saleDurabilityRef.current = write.then(() => true, () => false);
      return await write;
    } finally {
      saleDurabilityRef.current = null;
      saleCommitInFlightRef.current = false;
    }
  }
  const addSalesReturn: AppActions["addSalesReturn"] = (r) => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    return publishFinancialMutation(prepareSalesReturn(r), false);
  };
  const addPurchaseReturn: AppActions["addPurchaseReturn"] = (r) => {
    if (saleCommitInFlightRef.current) throw new Error("financial_commit_in_progress");
    return publishFinancialMutation(preparePurchaseReturn(r), false);
  };
  const addSalesReturnAwait = (r: Parameters<AppActions["addSalesReturn"]>[0]) =>
    commitFinancialMutation("salesReturns", r.originalInvoiceId, () => prepareSalesReturn(r), "تعذّر حفظ مرتجع المبيعات.");
  const addPurchaseReturnAwait = (r: Parameters<AppActions["addPurchaseReturn"]>[0]) =>
    commitFinancialMutation("purchaseReturns", r.originalInvoiceId, () => preparePurchaseReturn(r), "تعذّر حفظ مرتجع المشتريات.");

  // Stocktakes
  const addStocktake: AppActions["addStocktake"] = (s) => {
    const full: Stocktake = {
      ...s,
      id: uid("stk"),
      status: "draft",
      createdAt: new Date().toISOString(),
    };
    setStocktakes((list) => [full, ...list]);
    return full;
  };

  const updateStocktakeItems: AppActions["updateStocktakeItems"] = (stocktakeId, items) => {
    setStocktakes((list) =>
      list.map((s) => (s.id === stocktakeId ? { ...s, items } : s))
    );
  };

  const applyStocktake: AppActions["applyStocktake"] = (stocktakeId, counts) => {
    const stk = stocktakes.find((s) => s.id === stocktakeId);
    if (!stk || stk.status !== "draft") return;
    const items = counts ?? stk.items;
    items.forEach((item) => {
      if (item.countedQty === null && item.countedLoose == null) return;
      const prod = products.find((p) => p.id === item.productId);
      if (!prod) return;
      const delta = item.countedQty !== null ? item.countedQty - item.systemQty : 0;
      const looseDelta =
        prod.piecesPerUnit && item.countedLoose != null
          ? item.countedLoose - (item.systemLoose ?? 0)
          : 0;
      if (delta === 0 && looseDelta === 0) return;
      adjustStockLocal(item.productId, delta, `جرد دوري ${stk.date}`, looseDelta !== 0 ? looseDelta : undefined);
    });
    setStocktakes((list) =>
      list.map((s) =>
        s.id === stocktakeId
          ? { ...s, items, status: "applied", appliedAt: new Date().toISOString() }
          : s
      )
    );
  };

  const applyStocktakeAwait = async (id: string, counts: import("../types").StocktakeItem[]) => {
    if (!window.desktopAPI) return applyStocktake(id, counts);
    const apply = window.desktopAPI.inventory?.applyStocktake;
    if (!apply || saleCommitInFlightRef.current) throw new Error("تعذّر بدء اعتماد الجرد");
    saleCommitInFlightRef.current = true;
    try {
      if (!await flushPendingWritesNow(true)) throw new Error("تعذّر تثبيت مسودة الجرد");
      const result = await withPendingPersistenceCollections(["products", "branchStocks", "stocktakes", "stockMovements"], () =>
        apply({ id, counts }).catch(() => apply({ id, counts })));
      if (!result.ok || !result.stocktakes || !result.branchStocks) {
        if (result.error === "stocktake_stock_changed") throw new Error("تغيّر رصيد الفرع منذ إنشاء الجرد. أنشئ جردًا من الأرصدة الحالية.");
        throw new Error("تعذّر اعتماد الجرد. راجع الكميات والفرع ثم أعد المحاولة.");
      }
      const patches = new Map(result.productPatches?.map(product => [product.id, product]));
      const nextProducts = liveStateRef.current.products.map(product => {
        const patch = patches.get(product.id);
        return patch ? { ...product, ...patch } : product;
      });
      adoptCommittedStorageRows(result.committedRows ?? {}, { products: nextProducts, stocktakes: result.stocktakes, branchStocks: result.branchStocks });
      liveStateRef.current.products = nextProducts;
      liveStateRef.current.stocktakes = result.stocktakes;
      setProducts(nextProducts);
      setStocktakes(result.stocktakes);
      setStockMovements(list => list.length && result.movements ? [...result.movements.slice().reverse(), ...list] : list);
      window.dispatchEvent(new CustomEvent("autoparts:stock-committed", { detail: { branchStockPatches: result.branchStocks } }));
      if (result.revision !== undefined && !await window.desktopAPI.storage.adoptFinancialRevision?.(result.revision)) {
        throw new Error("تعذّر تأكيد اعتماد الجرد. أعد المحاولة من الجردة نفسها.");
      }
    } finally {
      saleCommitInFlightRef.current = false;
    }
  };

  const deleteStocktake: AppActions["deleteStocktake"] = (stocktakeId) => {
    setStocktakes((list) => list.filter((s) => s.id !== stocktakeId));
  };

  // Quotations
  const addQuotation: AppActions["addQuotation"] = (q) => {
    assertMoney({ q });
    const full: Quotation = {
      ...q,
      id: uid("quot"),
      status: "draft",
      createdAt: new Date().toISOString(),
    };
    setQuotations((list) => [full, ...list]);
    logAudit("quotation_created", `${full.id} — ${full.customerName}`, `الإجمالي: ${full.total}`);
    return full;
  };

  const updateQuotation: AppActions["updateQuotation"] = (id, patch) => {
    assertMoney({ id, patch });
    setQuotations((list) =>
      list.map((q) => {
        if (q.id === id && q.status === "draft") {
          logAudit("quotation_updated", q.customerName, "تعديل عرض أسعار");
          return { ...q, ...patch };
        }
        return q;
      })
    );
  };

  const deleteQuotation: AppActions["deleteQuotation"] = (id) => {
    const name = quotations.find((q) => q.id === id)?.customerName ?? id;
    setQuotations((list) => list.filter((q) => q.id !== id));
    logAudit("quotation_deleted", name);
  };

  const convertQuotation: AppActions["convertQuotation"] = async (quotationId, opts, effects) => {
    const { quotations, products } = liveStateRef.current;
    const quot = quotations.find((q) => q.id === quotationId);
    if (!quot) throw new Error("Quotation not found");
    if (quot.status === "converted") throw new Error("Quotation already converted");
    // Enforce stock availability using base units (covers wholesale, retail pieces, and 3rd+ units).
    const requiredByProduct = new Map<string, number>();
    const shortages: string[] = [];
    const missingProductIds = new Set<string>();
    quot.lines.forEach((l) => {
      const prod = products.find((p) => p.id === l.productId);
      if (!prod) {
        if (!missingProductIds.has(l.productId)) {
          missingProductIds.add(l.productId);
          shortages.push(`${l.productName ?? l.productId}: المنتج لم يعد موجودًا`);
        }
        return;
      }
      requiredByProduct.set(
        l.productId,
        (requiredByProduct.get(l.productId) ?? 0) + lineBaseUnits(prod, l),
      );
    });
    requiredByProduct.forEach((requiredBase, productId) => {
      const prod = products.find((p) => p.id === productId);
      if (!prod) return;
      const availableBase = stockBaseUnits(prod);
      if (requiredBase > availableBase) {
        shortages.push(`${prod.name}: متاح ${availableBase} / مطلوب ${requiredBase}`);
      }
    });
    if (shortages.length > 0) {
      throw new Error(`المخزون غير كافٍ — ${shortages.join(" • ")}`);
    }
    const conversion = quotationConversionFields(quot, opts.amountReceived);
    return addSalesInvoice({
      invoiceNumber: opts.invoiceNumber,
      date: opts.date,
      customerId: quot.customerId,
      customerName: quot.customerName,
      customerVehicleId: quot.customerVehicleId,
      vehicleLabel: quot.vehicleLabel,
      branchId: quot.branchId,
      branchName: quot.branchName,
      priceTierId: quot.priceTierId,
      priceTierName: quot.priceTierName,
      driverId: opts.driverId,
      driverName: opts.driverName,
      lines: quot.lines,
      total: conversion.total,
      discount: quot.discount,
      amountReceived: conversion.amountReceived,
      overpayment: conversion.overpayment,
      paymentType: opts.paymentType,
      priceType: opts.priceType,
      paymentDueDate: opts.paymentDueDate,
      notes: quot.notes,
      createdByUserId: undefined,
    }, { ...effects, quotationId });
  };

  // Cashbox
  const prepareCashEntry = (entry: Parameters<AppActions["addCashEntry"]>[0]): FinancialMutation<CashEntry> => {
    assertPaymentMethodAvailable(entry.paymentMethod);
    if (typeof entry.amount !== "number" || !Number.isFinite(entry.amount)) throw new Error("invalid_money:amount");
    
    assertMoney({ entry });
    const currentCash = liveStateRef.current.cashEntries;
    cashAggregate([liveStateRef.current.settings.openingBalance, ...currentCash.map((item) => item.amount), entry.amount]);
    const full = attachCashEntryToActiveShift({
      id: entry.id ?? uid("cash"),
      type: entry.type,
      amount: entry.amount,
      description: entry.description,
      referenceId: entry.referenceId,
      date: entry.date,
      paymentMethod: entry.paymentMethod,
    });
    const cashEntries = [full, ...currentCash];
    const manual = entry.type === "manual-add" || entry.type === "manual-remove" ||
      (entry.type === "adjustment" && !entry.referenceId);
    const auditLogs = manual
      ? financialMutationAudit(entry.amount >= 0 ? "cash_manual_add" : "cash_manual_remove",
          full.description ?? "", `المبلغ ${Math.abs(full.amount)}`, full.id)
      : undefined;
    const entries = { cashEntries, ...(auditLogs ? { auditLogs } : {}) };
    return {
      full, entries, documentId: full.id, movements: [],
      publish() {
        Object.assign(liveStateRef.current, entries);
        setCashEntries(cashEntries);
        if (auditLogs) setAuditLogs(auditLogs);
      },
    };
  };
  const addCashEntry: AppActions["addCashEntry"] = (entry) => {
    const plan = prepareCashEntry(entry);
    plan.publish();
    return plan.full;
  };
  const addCashEntryAwait: AppActions["addCashEntryAwait"] = (entry) =>
    commitFinancialMutation("cashEntries", "cashbox", () => prepareCashEntry(entry), "تعذّر حفظ حركة الخزنة.");

  // Derived
  const currentCashBalance = useCallback(() => {
    return cashAggregate([settings.openingBalance, ...cashEntries.map((entry) => entry.amount)]);
  }, [settings.openingBalance, cashEntries]);

  // ── Per-customer money, indexed once ────────────────────────────────────
  //
  // These two used to walk the WHOLE invoice history on every call, and their
  // callers call them once per customer: the dashboard sums receivables across
  // every customer, the dues page lists them, and the reports page does it ten
  // separate times. On a five-year shop that is 25,000 x 48,483 — about 1.2
  // BILLION iterations per screen.
  //
  // It was the single most expensive thing in the product. A CPU profile of
  // sign-in put 116 of its 122 seconds inside calculateCustomerAccountBalance,
  // and the same call explains /dues at 371s and the financial and analytics
  // reports at 441s and 415s. One pass over the invoices turns every one of
  // those call sites into a map lookup.
  const customerMoney = useMemo(() => {
    phase9Mark("customer-money-index-start", { invoices: salesInvoices.length });
    const totals = new Map<string, { balance: number; credit: number }>();
    for (const invoice of salesInvoices) {
      let entry = totals.get(invoice.customerId);
      if (!entry) {
        entry = { balance: 0, credit: 0 };
        totals.set(invoice.customerId, entry);
      }
      // customerCredit counts overpayment on every invoice, cancelled included.
      entry.credit += invoice.overpayment ?? 0;
      // calculateCustomerAccountBalance excludes cancelled invoices, and
      // excludes collect-on-delivery because that is the carrier's money until
      // it is settled, not the customer's debt.
      if (!invoice.cancelled && !invoice.collectOnDelivery) {
        entry.balance += invoice.remaining - (invoice.overpayment ?? 0);
      }
    }
    phase9Mark("customer-money-index-complete", { customers: totals.size });
    return totals;
  }, [salesInvoices]);

  const customerBalance = useCallback(
    (customerId: string) => customerMoney.get(customerId)?.balance ?? 0,
    [customerMoney]
  );

  const customerCredit = useCallback(
    (customerId: string) => customerMoney.get(customerId)?.credit ?? 0,
    [customerMoney]
  );

  const settleSupplierDues = useCallback(
    (supplierId: string): number => {
      const purchaseInvoices = liveStateRef.current.purchaseInvoices;
      const supplierInvoices = purchaseInvoices.filter(
        (inv) => inv.supplierId === supplierId
      );
      const targets = supplierInvoices
        .filter((inv) => inv.remaining > 0)
        .sort((a, b) => a.date.localeCompare(b.date));
      const sources = supplierInvoices
        .filter((inv) => (inv.overpayment ?? 0) > 0)
        .sort((a, b) => b.date.localeCompare(a.date));
      if (targets.length === 0 || sources.length === 0) return 0;

      const updates = new Map<string, Partial<PurchaseInvoice>>();
      let creditPool = moneySum(sources.map((inv) => inv.overpayment ?? 0));
      let totalSettled = 0;

      for (const target of targets) {
        if (creditPool <= 0) break;
        const apply = Math.min(creditPool, target.remaining);
        const newPaid = moneyAdd(target.amountPaid, apply);
        updates.set(target.id, {
          amountPaid: newPaid,
          remaining: Math.max(0, moneySubtract(target.total, newPaid)),
          status: computeStatus(target.total, newPaid),
        });
        creditPool = moneySubtract(creditPool, apply);
        totalSettled = moneyAdd(totalSettled, apply);
      }

      let toReduce = totalSettled;
      for (const source of sources) {
        if (toReduce <= 0) break;
        const credit = source.overpayment ?? 0;
        const reduced = Math.min(toReduce, credit);
        const existing = updates.get(source.id) ?? {};
        updates.set(source.id, { ...existing, overpayment: Math.max(0, moneySubtract(credit, reduced)) || undefined });
        toReduce = moneySubtract(toReduce, reduced);
      }

      if (totalSettled === 0) return 0;

      setPurchaseInvoices((list) =>
        list.map((inv) => {
          const patch = updates.get(inv.id);
          return patch ? { ...inv, ...patch } : inv;
        })
      );

      const supplierName =
        purchaseInvoices.find((inv) => inv.supplierId === supplierId)?.supplierName ?? supplierId;
      logAudit("invoice_purchase_updated", supplierName, `تسوية رصيد مورد دائن: ${totalSettled}`);
      return totalSettled;
    },
    [logAudit, setPurchaseInvoices]
  );

  // Indexed for the same reason customerBalance is: the suppliers page and the
  // reports call this once per supplier.
  const supplierBalances = useMemo(() => {
    phase9Mark("supplier-balance-index-start", { invoices: purchaseInvoices.length });
    const totals = new Map<string, number>();
    for (const invoice of purchaseInvoices) {
      totals.set(
        invoice.supplierId,
        (totals.get(invoice.supplierId) ?? 0) + invoice.remaining - (invoice.overpayment ?? 0),
      );
    }
    phase9Mark("supplier-balance-index-complete", { suppliers: totals.size });
    return totals;
  }, [purchaseInvoices]);

  const supplierBalance = useCallback(
    (supplierId: string) => supplierBalances.get(supplierId) ?? 0,
    [supplierBalances]
  );

  const supplierCredit = useCallback(
    (supplierId: string) => {
      return purchaseInvoices
        .filter((p) => p.supplierId === supplierId)
        .reduce((a, p) => a + (p.overpayment ?? 0), 0);
    },
    [purchaseInvoices]
  );

  const calculateSupplierCommission: AppActions["calculateSupplierCommission"] = useCallback((supplierId) => {
    const supplier = suppliers.find(s => s.id === supplierId);
    if (!supplier || !supplier.commissionTiers) return [];

    const now = new Date();
    const todayStr = localISODate(now);

    return supplier.commissionTiers.map(tier => {
      const startDate = new Date();
      startDate.setDate(now.getDate() - tier.periodDays);
      const startDateStr = localISODate(startDate);

      const purchasesSum = purchaseInvoices
        .filter(inv => inv.supplierId === supplierId && inv.date >= startDateStr && inv.date <= todayStr)
        .reduce((sum, inv) => sum + inv.total, 0);

      // Purchase returns already mutate canonical invoice lines and total.
      // Separate return records are traceability, not a second commission deduction.
      const totalPurchases = Math.max(0, purchasesSum);

      let earned = 0;
      if (totalPurchases >= tier.threshold) {
        if (tier.commissionType === "percentage") {
          earned = (totalPurchases * tier.commissionValue) / 100;
        } else {
          earned = tier.commissionValue;
        }
      }

      return {
        tierId: tier.id,
        threshold: tier.threshold,
        periodDays: tier.periodDays,
        totalPurchases,
        earned,
        commissionType: tier.commissionType,
        commissionValue: tier.commissionValue,
      };
    });
  }, [suppliers, purchaseInvoices]);

  const employeeSalesStats: AppActions["employeeSalesStats"] = useCallback(
    (userId, month) => {
      const employee = users.find((u) => u.id === userId);
      const [yearStr, monStr] = month.split("-");
      const year = parseInt(yearStr, 10);
      const mon = parseInt(monStr, 10);
      // BUG-04: build boundaries from the LOCAL calendar
      const monthStart = localISODate(new Date(year, mon - 1, 1));
      const monthEnd = localISODate(new Date(year, mon, 0));

      const totalCollected = employeeCollectedCash(
        salesInvoices,
        salesReturns,
        cashEntries,
        userId,
        monthStart,
        monthEnd,
      );

      const monthConfig = employee?.monthlyConfigs?.[month];
      const commissionPct = monthConfig?.commissionPct ?? employee?.salesCommissionPct ?? 0;
      const target = monthConfig?.target ?? employee?.monthlySalesTarget ?? 0;
      const commissionEarned = employeeCommission(totalCollected, commissionPct);
      const salary = employee?.monthlySalary ?? 0;

      const MONTH_NAMES = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
      return {
        totalCollected,
        commissionEarned,
        commissionPct,
        target,
        salary,
        totalEarnings: salary + commissionEarned,
        monthLabel: `${MONTH_NAMES[mon - 1]} ${year}`,
      };
    },
    [users, salesInvoices, salesReturns, cashEntries]
  );

  // Batched counterpart of employeeSalesStats — a report page listing every
  // employee for a month should call this once, not employeeSalesStats once
  // per employee (see employeeCollectedCashBatch for why that was slow).
  const employeeSalesStatsBatch: AppActions["employeeSalesStatsBatch"] = useCallback(
    (userIds, month) => {
      const [yearStr, monStr] = month.split("-");
      const year = parseInt(yearStr, 10);
      const mon = parseInt(monStr, 10);
      const monthStart = localISODate(new Date(year, mon - 1, 1));
      const monthEnd = localISODate(new Date(year, mon, 0));
      const MONTH_NAMES = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
      const monthLabel = `${MONTH_NAMES[mon - 1]} ${year}`;

      const collectedByUser = employeeCollectedCashBatch(
        salesInvoices,
        salesReturns,
        cashEntries,
        userIds,
        monthStart,
        monthEnd,
      );

      const result = new Map<string, ReturnType<AppActions["employeeSalesStats"]>>();
      for (const userId of userIds) {
        const employee = users.find((u) => u.id === userId);
        const totalCollected = collectedByUser.get(userId) ?? 0;
        const monthConfig = employee?.monthlyConfigs?.[month];
        const commissionPct = monthConfig?.commissionPct ?? employee?.salesCommissionPct ?? 0;
        const target = monthConfig?.target ?? employee?.monthlySalesTarget ?? 0;
        const commissionEarned = employeeCommission(totalCollected, commissionPct);
        const salary = employee?.monthlySalary ?? 0;
        result.set(userId, {
          totalCollected,
          commissionEarned,
          commissionPct,
          target,
          salary,
          totalEarnings: salary + commissionEarned,
          monthLabel,
        });
      }
      return result;
    },
    [users, salesInvoices, salesReturns, cashEntries]
  );

  // --- Backup & Export ---

  const buildBackupData = useCallback(async () => {
    // The ledger is deliberately absent from the startup cache. Fetch its
    // authoritative rows before creating any backup; otherwise an unopened
    // inventory-history screen would turn a complete shop into a plausible
    // looking backup with an empty ledger.
    await Promise.all([
      lsLoadCollection("stockMovements"),
      ...DEFERRED_COLLECTIONS.map((key) => lsLoadCollection(key)),
    ]);
    // SECURITY: Strip passwordHash from exported user data
    const safeUsers = redactUserPasswordHashes(users);
    const importArchive = await window.desktopAPI?.dataImport?.archive?.();
    return {
      version: "1.0",
      timestamp: new Date().toISOString(),
      state: {
        ...importArchive,
        settings, products, suppliers,
        customers: lsGet<Customer[]>("customers", []),
        purchaseInvoices: lsGet<PurchaseInvoice[]>("purchaseInvoices", []),
        salesInvoices: lsGet<LegacySalesInvoice[]>("salesInvoices", []).map(normalizeSalesInvoice),
        autoPartsStarterCatalogVersion: Math.max(AUTO_PARTS_STARTER_CATALOG_VERSION, lsGet<number>("autoPartsStarterCatalogVersion", 0)),
        // Read from STORAGE, not the in-memory cache. The cache is empty on
        // most launches, so exporting it would produce a backup with no stock
        // ledger at all — a file that looks complete and restores a shop whose
        // inventory no longer reconciles with its own invoices.
        // Exported newest-first, the order backups have always used.
        stockMovements: lsGet<StockMovement[]>("stockMovements", []).slice().reverse(),
        cashEntries: lsGet<CashEntry[]>("cashEntries", []),
        nextProductCode, nextSupplierCode, nextCustomerCode, users: safeUsers,
        salesReturns: lsGet<SalesReturn[]>("salesReturns", []),
        purchaseReturns: lsGet<PurchaseReturn[]>("purchaseReturns", []),
        drivers,
        auditLogs: lsGet<AuditLog[]>("auditLogs", []),
        quotations: lsGet<Quotation[]>("quotations", []),
        stocktakes, shifts,
        offlineEmployees, offlineTransactions,
        vehicleCatalogSchemaVersion: lsGet<number>("vehicleCatalogSchemaVersion", 1),
        vehicleCatalogPreferences: lsGet("vehicleCatalogPreferences", {
          includeAllMakes: true,
          selectedCountryCodes: [],
          selectedMakeIds: [],
        }),
        vehicleMakes: lsGet("vehicleMakes", []),
        vehicleModels: lsGet("vehicleModels", []),
        vehicleGenerations: lsGet("vehicleGenerations", []),
        vehicleEngines: lsGet("vehicleEngines", []),
        productFitments: lsGet("productFitments", []),
        productAlternatives: lsGet("productAlternatives", []),
        customerVehicles: lsGet("customerVehicles", []),
        warrantyClaims: lsGet("warrantyClaims", []),
        branches: lsGet("branches", []),
        branchStocks: lsGet("branchStocks", []),
        stockTransfers: lsGet("stockTransfers", []),
        priceTiers: lsGet("priceTiers", []),
        marketingCampaigns: lsGet("marketingCampaigns", []),
        marketingContactLog: lsGet("marketingContactLog", []),
        shippingProviders: lsGet("shippingProviders", []),
        shippingRates: lsGet("shippingRates", []),
        deliveryOrders: lsGet("deliveryOrders", []),
      }
    };
  }, [settings, products, suppliers, nextProductCode, nextSupplierCode, nextCustomerCode, users, drivers, stocktakes, shifts, offlineEmployees, offlineTransactions]);

  const exportBackup: AppActions["exportBackup"] = useCallback(async (passphrase?: string) => {
    logAudit("backup_created", "تصدير نسخة احتياطية يدوية", "صيغة hwbak");
    const content = JSON.stringify(await buildBackupData(), null, 2);
    const canEncrypt = Boolean(window.desktopAPI?.backup?.encryptContent);
    let fileContent = content;
    let fileName = `backup_${todayISO()}.hwbak`;
    if (canEncrypt) {
      const result = await window.desktopAPI!.backup!.encryptContent!(content, passphrase);
      if (!result.ok || !result.encrypted) {
        // Never fall through to plaintext under a name that implies
        // encryption — abort instead of silently shipping an unencrypted
        // file full of customer/financial data as "backup_....hwbak".
        return false;
      }
      fileContent = result.encrypted;
    } else {
      // No desktop backup bridge (web/dev mode) — export honestly as plain
      // JSON instead of using the .hwbak extension for unencrypted content.
      fileName = `backup_${todayISO()}.json`;
    }
    const blob = new Blob([fileContent], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    return true;
  }, [buildBackupData, logAudit]);

  // Write a full backup to the configured folder (local / external / network).
  // `dirOverride` lets the Settings page back up to a freshly-picked path before it is saved.
  const backupToPath: AppActions["backupToPath"] = useCallback(async (dirOverride?: string) => {
    const dir = (dirOverride ?? settings.backupPath)?.trim();
    if (!dir) return { ok: false, error: "no_path" };
    if (!window.desktopAPI?.backup) return { ok: false, error: "not_desktop" };
    const content = JSON.stringify(await buildBackupData(), null, 2);
    const result = await window.desktopAPI.backup.writeFile(dir, backupFileName(new Date()), content);
    if (result.ok) {
      setSettings((s) => ({ ...s, lastBackupDate: new Date().toISOString() }));
    }
    return result;
  }, [settings.backupPath, buildBackupData]);

  // Check external-backup eligibility at startup and while the app remains
  // open. The selected frequency is an elapsed interval since the last
  // successful write, not a wall-clock time-of-day promise.
  const externalAutoBackupInFlightRef = useRef(false);
  useEffect(() => {
    if (!isDesktop || currentUser?.role !== "owner") return;

    async function checkAndBackupToPath() {
      if (externalAutoBackupInFlightRef.current || currentUserRef.current?.role !== "owner") return;
      const current = liveStateRef.current.settings;
      const due = isAutoBackupDue({
        enabled: advancedSecurityEnabled && current.autoBackupEnabled,
        backupPath: current.backupPath ?? "",
        frequency: current.autoBackupFrequency,
        lastBackupDate: current.lastBackupDate,
        now: Date.now(),
      });
      if (!due) return;

      externalAutoBackupInFlightRef.current = true;
      try {
        const result = await backupToPath(current.backupPath);
        if (!result.ok) {
          logAudit("backup_failed", "فشل النسخ الاحتياطي التلقائي إلى المجلد الخارجي", result.error ?? "unknown_error");
        }
      } finally {
        externalAutoBackupInFlightRef.current = false;
      }
    }

    return startAutoBackupChecks(() => {
      void checkAndBackupToPath();
    });
  }, [
    isDesktop,
    currentUser?.role,
    advancedSecurityEnabled,
    settings.autoBackupEnabled,
    settings.backupPath,
    backupToPath,
    logAudit,
  ]);

  // Backup-on-close: when the main process is about to close the window it
  // pings us; take a backup to the configured folder (owner + path required),
  // then tell main it can finish closing.
  useEffect(() => {
    const appApi = window.desktopAPI?.app;
    if (!isDesktop || !appApi?.onRunCloseBackup) return;
    const off = appApi.onRunCloseBackup(async () => {
      try {
        // Durably flush any state still sitting in the 2s debounce window
        // first — win.destroy() below skips that pending timer entirely, so
        // without this the most recent sale/payment is lost even on a clean
        // shutdown, not just on a crash.
        await flushPendingWritesNow();
        if (advancedSecurityEnabled && settings.backupOnClose && settings.backupPath?.trim() && currentUser?.role === "owner") {
          await backupToPath();
        }
      } catch {
        /* never block the quit on a flush/backup failure */
      } finally {
        appApi.closeBackupDone();
      }
    });
    return off;
  }, [isDesktop, advancedSecurityEnabled, settings.backupOnClose, settings.backupPath, currentUser, backupToPath, flushPendingWritesNow]);

  const importBackup: AppActions["importBackup"] = useCallback(async (file, passphrase?: string) => {
    try {
      const text = await file.text();
      let plaintext = text;
      // Detect encrypted envelope and decrypt via IPC; fall back to plain JSON
      // for old plaintext backups. v1 = app-key, v2/v3 = passphrase-protected
      // (v3 also compresses the payload).
      const envelope = JSON.parse(text);
      if ([1, 2, 3].includes(envelope?.v) && envelope?.enc === "aes-256-gcm") {
        if (!window.desktopAPI?.backup?.decryptContent) return false;
        const result = await window.desktopAPI.backup.decryptContent(text, passphrase);
        if (!result.ok || !result.plaintext) return false;
        plaintext = result.plaintext;
      }
      const data = JSON.parse(plaintext);
      if (!data.state || !data.version) return false;

      // SECURITY: Validate required structure keys
      const s = data.state;
      const requiredKeys = ["products", "customers", "suppliers"];
      if (!requiredKeys.some(k => Array.isArray(s[k]))) return false;

      // Write ALL imported data directly to SQLite (bypass 2s debounce) so a
      // page reload reads the correct data instead of empty seed state.
      const batchFlush: Record<string, unknown> = {};
      if (s.settings) batchFlush.settings = applyLicenseSettings(s.settings, licenseStatus);
      batchFlush.autoPartsStarterCatalogVersion = Math.max(AUTO_PARTS_STARTER_CATALOG_VERSION,
        Number.isSafeInteger(s.autoPartsStarterCatalogVersion) ? s.autoPartsStarterCatalogVersion : 0);
      if (Array.isArray(s.products)) batchFlush.products = s.products.map(normalizeProduct);
      if (Array.isArray(s.suppliers)) batchFlush.suppliers = s.suppliers;
      if (Array.isArray(s.customers)) batchFlush.customers = s.customers;
      if (Array.isArray(s.purchaseInvoices)) batchFlush.purchaseInvoices = s.purchaseInvoices;
      if (Array.isArray(s.salesInvoices)) batchFlush.salesInvoices = s.salesInvoices.map(normalizeSalesInvoice);
      // A backup holds the ledger newest-first, the order it was exported in.
      // Storage keeps it oldest-first so appends stay cheap, so reverse on the
      // way in — otherwise every movement recorded after a restore would be
      // filed at the wrong end of history.
      if (Array.isArray(s.stockMovements)) {
        batchFlush.stockMovements = s.stockMovements.slice().reverse();
      }
      if (Array.isArray(s.cashEntries)) batchFlush.cashEntries = s.cashEntries;
      if (Array.isArray(s.salesReturns)) batchFlush.salesReturns = s.salesReturns;
      if (Array.isArray(s.purchaseReturns)) batchFlush.purchaseReturns = s.purchaseReturns;
      if (Array.isArray(s.drivers)) batchFlush.drivers = s.drivers;
      if (Array.isArray(s.auditLogs)) batchFlush.auditLogs = s.auditLogs;
      if (Array.isArray(s.quotations)) batchFlush.quotations = s.quotations;
      if (Array.isArray(s.stocktakes)) batchFlush.stocktakes = s.stocktakes;
      if (Array.isArray(s.shifts)) batchFlush.shifts = s.shifts;
      if (typeof s.vehicleCatalogSchemaVersion === "number") batchFlush.vehicleCatalogSchemaVersion = s.vehicleCatalogSchemaVersion;
      if (s.vehicleCatalogPreferences && typeof s.vehicleCatalogPreferences === "object") {
        batchFlush.vehicleCatalogPreferences = s.vehicleCatalogPreferences;
      }
      if (Array.isArray(s.vehicleMakes)) batchFlush.vehicleMakes = s.vehicleMakes;
      if (Array.isArray(s.vehicleModels)) batchFlush.vehicleModels = s.vehicleModels;
      if (Array.isArray(s.vehicleGenerations)) batchFlush.vehicleGenerations = s.vehicleGenerations;
      if (Array.isArray(s.vehicleEngines)) batchFlush.vehicleEngines = s.vehicleEngines;
      if (Array.isArray(s.productFitments)) batchFlush.productFitments = s.productFitments;
      if (Array.isArray(s.productAlternatives)) batchFlush.productAlternatives = s.productAlternatives;
      if (Array.isArray(s.customerVehicles)) batchFlush.customerVehicles = s.customerVehicles;
      if (Array.isArray(s.warrantyClaims)) batchFlush.warrantyClaims = s.warrantyClaims;
      if (Array.isArray(s.branches)) batchFlush.branches = s.branches;
      if (Array.isArray(s.branchStocks)) batchFlush.branchStocks = s.branchStocks;
      for (const name of ["openingBalances", "openingSettlements", "importReceipts"]) {
        if (Array.isArray(s[name])) batchFlush[name] = s[name];
      }
      if (Array.isArray(s.stockTransfers)) batchFlush.stockTransfers = s.stockTransfers;
      if (Array.isArray(s.priceTiers)) batchFlush.priceTiers = s.priceTiers;
      if (Array.isArray(s.marketingCampaigns)) batchFlush.marketingCampaigns = s.marketingCampaigns;
      if (Array.isArray(s.marketingContactLog)) batchFlush.marketingContactLog = s.marketingContactLog;
      if (Array.isArray(s.shippingProviders)) batchFlush.shippingProviders = s.shippingProviders;
      if (Array.isArray(s.shippingRates)) batchFlush.shippingRates = s.shippingRates;
      if (Array.isArray(s.deliveryOrders)) batchFlush.deliveryOrders = s.deliveryOrders;
      if (Array.isArray(s.offlineEmployees)) batchFlush.offlineEmployees = s.offlineEmployees;
      if (Array.isArray(s.offlineTransactions)) batchFlush.offlineTransactions = s.offlineTransactions;
      if (Array.isArray(s.users)) {
        const hasValidPw = s.users.every((u: Record<string, unknown>) => typeof u.passwordHash === "string" && u.passwordHash !== "[REDACTED]");
        if (hasValidPw) batchFlush.users = s.users.map(normalizeUser);
      }
      // Compute and flush code counters
      const _ip: Product[] = Array.isArray(s.products) ? s.products.map(normalizeProduct) : [];
      const _is = Array.isArray(s.suppliers) ? s.suppliers : [];
      const _ic = Array.isArray(s.customers) ? s.customers : [];
      const _npc = typeof s.nextProductCode === "number"
        ? s.nextProductCode
        : _ip.length > 0 ? _ip.reduce((mx, p) => { const n = Number(String(p.code ?? "").trim()); return Number.isInteger(n) ? Math.max(mx, n) : mx; }, 999) + 1
          : nextProductCode;
      const _nsc = typeof s.nextSupplierCode === "number"
        ? Math.max(s.nextSupplierCode, nextSupplierCodeFromExisting(_is))
        : _is.length > 0 ? nextSupplierCodeFromExisting(_is) : nextSupplierCode;
      const _ncc = typeof s.nextCustomerCode === "number"
        ? s.nextCustomerCode
        : _ic.length > 0 ? _ic.reduce((mx: number, c: Record<string, unknown>) => { const m = /^CUS-(\d+)$/i.exec(String(c.code ?? "").trim()); return m ? Math.max(mx, Number(m[1])) : mx; }, 0) + 1
          : nextCustomerCode;
      batchFlush.nextProductCode = _npc;
      batchFlush.nextSupplierCode = _nsc;
      batchFlush.nextCustomerCode = _ncc;
      // Publish settings and ledger state only after SQLite accepts the snapshot.
      const persisted = await lsSetBatchAwait(batchFlush, false, "restore-backup");
      if (!persisted) return false;

      if (s.settings) setSettings(applyLicenseSettings(s.settings, licenseStatus));
      if (Array.isArray(s.products)) setProducts(s.products.map(normalizeProduct));
      if (Array.isArray(s.suppliers)) setSuppliers(s.suppliers);
      if (Array.isArray(s.customers)) setCustomers(s.customers);
      if (Array.isArray(s.purchaseInvoices)) setPurchaseInvoices(s.purchaseInvoices);
      if (Array.isArray(s.salesInvoices)) {
        setSalesInvoices(s.salesInvoices.map(normalizeSalesInvoice));
      }
      // The ledger is not put into the in-memory cache here — the batch write
      // below is what restores it, and screens hydrate from storage on demand.
      setStockMovements([]);
      setStockMovementsHydrated(false);
      if (Array.isArray(s.cashEntries)) setCashEntries(s.cashEntries);
      const importedProducts: Product[] = Array.isArray(s.products) ? s.products : [];
      if (typeof s.nextProductCode === "number") {
        setNextProductCode(s.nextProductCode);
      } else if (importedProducts.length > 0) {
        // derive the counter from numeric product codes (same fallback the
        // supplier/customer counters already had) so future auto-codes can't collide
        const maxCode = importedProducts.reduce((max, p) => {
          const num = Number(String(p.code ?? "").trim());
          return Number.isInteger(num) ? Math.max(max, num) : max;
        }, 999);
        setNextProductCode(maxCode + 1);
      }
      const importedSuppliers = Array.isArray(s.suppliers) ? s.suppliers : [];
      if (typeof s.nextSupplierCode === "number") {
        setNextSupplierCode(Math.max(s.nextSupplierCode, nextSupplierCodeFromExisting(importedSuppliers)));
      } else if (importedSuppliers.length > 0) {
        setNextSupplierCode(nextSupplierCodeFromExisting(importedSuppliers));
      }
      const importedCustomers = Array.isArray(s.customers) ? s.customers : [];
      if (typeof s.nextCustomerCode === "number") {
        setNextCustomerCode(s.nextCustomerCode);
      } else if (importedCustomers.length > 0) {
        const maxCode = importedCustomers.reduce((max: number, c: Record<string, unknown>) => {
          const match = /^CUS-(\d+)$/i.exec(String(c.code ?? "").trim());
          return match ? Math.max(max, Number(match[1])) : max;
        }, 0);
        setNextCustomerCode(maxCode + 1);
      }
      // SECURITY: Users with [REDACTED] passwords are NOT imported — keep current users
      if (Array.isArray(s.users)) {
        const hasValidPasswords = s.users.every((u: Record<string, unknown>) => typeof u.passwordHash === "string" && u.passwordHash !== "[REDACTED]");
        if (hasValidPasswords) setUsers(s.users.map(normalizeUser));
      }
      if (Array.isArray(s.salesReturns)) setSalesReturns(s.salesReturns);
      if (Array.isArray(s.purchaseReturns)) setPurchaseReturns(s.purchaseReturns);
      if (Array.isArray(s.drivers)) setDrivers(s.drivers);
      if (Array.isArray(s.auditLogs)) setAuditLogs(s.auditLogs);
      if (Array.isArray(s.quotations)) setQuotations(s.quotations);
      if (Array.isArray(s.stocktakes)) setStocktakes(s.stocktakes);
      if (Array.isArray(s.shifts)) setShifts(s.shifts);

      window.dispatchEvent(new Event("autoparts:vehicle-catalog-restored"));
      window.dispatchEvent(new Event("autoparts:pro-data-restored"));
      logAudit("backup_restored", "استعادة نسخة احتياطية", file.name);

      return true;
    } catch {
      return false;
    }
  }, [licenseStatus, nextProductCode, nextSupplierCode, nextCustomerCode, setCustomers, setCashEntries, setPurchaseInvoices, setSalesInvoices, logAudit]);

  const exportToExcel: AppActions["exportToExcel"] = useCallback((type) => {
    let rows: (string | number | undefined)[][] = [];
    let headers: string[] = [];

    if (type === "products") {
      headers = ["الكود", "رقم القطعة", "أرقام OEM", "الباركود", "الاسم", "ماركة القطعة", "الفئة", "موقع الرف", "الكمية", "سعر الشراء", "سعر الجملة", "سعر التجزئة", "الضمان بالشهور"];
      rows = products.map(p => [p.code, p.partNumber, p.oemNumbers?.join(" | "), p.barcode, p.name, p.partBrand, p.category, p.rackLocation, p.quantity, p.purchasePrice, p.wholesalePrice, p.retailPrice, p.warrantyMonths]);
    } else if (type === "customers") {
      headers = ["الاسم", "الهاتف", "العنوان", "الرصيد"];
      rows = customers.map(c => [c.name, c.phone, c.address, customerBalance(c.id)]);
    } else if (type === "suppliers") {
      headers = ["الاسم", "الهاتف", "الرصيد"];
      rows = suppliers.map(s => [s.name, s.phone, supplierBalance(s.id)]);
    } else if (type === "sales") {
      headers = ["رقم الفاتورة", "التاريخ", "العميل", "الإجمالي", "المُحصَّل", "المتبقي", "الحالة", "ملغاة"];
      rows = salesInvoices.map(s => [
        s.invoiceNumber, s.date, s.customerName, s.total,
        s.amountReceived + (s.overpayment ?? 0), s.remaining,
        s.status, s.cancelled ? "نعم" : "لا",
      ]);
    } else if (type === "purchases") {
      headers = ["رقم الفاتورة", "التاريخ", "المورد", "الإجمالي", "الحالة"];
      rows = purchaseInvoices.map(p => [p.invoiceNumber, p.date, p.supplierName, p.total, p.status]);
    } else if (type === "stock") {
      headers = ["الكود", "المنتج", "الكمية", "القطع المفردة", "عدد القطع بالوحدة", "قيمة المخزون"];
      rows = products.map(p => [p.code, p.name, p.quantity, p.looseQuantity ?? 0, p.piecesPerUnit ?? 1, inventoryValue(p).purchase]);
    } else if (type === "supplierDues") {
      headers = ["رقم الفاتورة", "التاريخ", "المورد", "الهاتف", "الإجمالي", "المدفوع", "المتبقي", "الحالة", "عمر الفاتورة بالأيام"];
      rows = purchaseInvoices
        .filter((p) => p.remaining > 0)
        .sort((a, b) => {
          const byDate = a.date.localeCompare(b.date);
          return byDate !== 0 ? byDate : b.remaining - a.remaining;
        })
        .map((p) => {
          const supplier = suppliers.find((s) => s.id === p.supplierId);
          const issuedAt = new Date(p.date);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          issuedAt.setHours(0, 0, 0, 0);
          const ageDays = Number.isNaN(issuedAt.getTime())
            ? 0
            : Math.max(0, Math.floor((today.getTime() - issuedAt.getTime()) / (1000 * 60 * 60 * 24)));
          return [
            p.invoiceNumber,
            p.date,
            p.supplierName,
            supplier?.phone,
            p.total,
            p.amountPaid,
            p.remaining,
            p.status,
            ageDays,
          ];
        });
    } else if (type === "customerDues") {
      headers = ["العميل", "الهاتف", "المبلغ المستحق"];
      rows = customers
        .map((c) => ({ c, bal: customerBalance(c.id) }))
        .filter(({ bal }) => bal > 0)
        .sort((a, b) => b.bal - a.bal)
        .map(({ c, bal }) => [c.name, c.phone, bal]);
    } else if (type === "commissions") {
      headers = ["المورد", "إجمالي المشتريات", "البونص المستحق"];
      rows = suppliers.map(s => {
        const comms = calculateSupplierCommission(s.id);
        const totalEarned = comms.reduce((a, c) => a + c.earned, 0);
        const totalPurch = comms[0]?.totalPurchases || 0;
        return [s.name, totalPurch, totalEarned];
      });
    }

    const sheetNames: Record<typeof type, string> = {
      products: "\u0627\u0644\u0645\u0646\u062A\u062C\u0627\u062A",
      customers: "\u0627\u0644\u0639\u0645\u0644\u0627\u0621",
      suppliers: "\u0627\u0644\u0645\u0648\u0631\u062F\u064A\u0646",
      sales: "\u0627\u0644\u0645\u0628\u064A\u0639\u0627\u062A",
      purchases: "\u0627\u0644\u0645\u0634\u062A\u0631\u064A\u0627\u062A",
      stock: "\u0627\u0644\u0645\u062E\u0632\u0648\u0646",
      supplierDues: "\u0645\u0633\u062A\u062D\u0642\u0627\u062A \u0627\u0644\u0645\u0648\u0631\u062F\u064A\u0646",
      customerDues: "\u0645\u0633\u062A\u062D\u0642\u0627\u062A \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
      commissions: "\u0639\u0645\u0648\u0644\u0627\u062A \u0627\u0644\u0645\u0648\u0631\u062F\u064A\u0646",
    };
    const bytes = buildXlsx([{ name: sheetNames[type], headers, rows }]);
    const blob = new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${type}_export_${todayISO()}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
  }, [products, customers, suppliers, salesInvoices, purchaseInvoices, customerBalance, supplierBalance, calculateSupplierCommission]);

  const value: AppContextValue = useMemo(
    () => ({
      auth,
      licenseStatus,
      isDesktop,
      ownerExists,
      ownerCheckPending,
      settings,
      products,
      suppliers,
      customers,
      purchaseInvoices,
      salesInvoices,
      stockMovements,
      stockMovementsHydrated,
      hydrateStockMovements,
      stockMovementCount,
      cashEntries,
      nextProductCode,
      nextSupplierCode,
      nextCustomerCode,
      salesReturns,
      purchaseReturns,
      drivers,
      users,
      currentUser,
      login,
      logout,
      refreshLicenseStatus,
      activateLicense,
      createOwner,
      resetDemo,
      updateSettings,
      addUser,
      updateUser,
      updateCurrentUserProfile,
      deleteUser,
      addProduct,
      updateProduct,
      deleteProduct,
      adjustStock,
      applyMobileStockOps,
      addSupplier,
      updateSupplier,
      deleteSupplier,
      addCommissionTier,
      updateCommissionTier,
      deleteCommissionTier,
      addCustomer,
      updateCustomer,
      deleteCustomer,
      addDriver,
      updateDriver,
      deleteDriver,
      addPurchaseInvoiceAwait, addPurchaseInvoice,
      updatePurchaseInvoice,
      recordPurchasePayment,
      deletePurchaseInvoice,
      addSalesInvoice,
      updateSalesInvoice,
      recordSalesReceipt,
      settleDeliveryOrderCod,
      cancelSalesInvoice,
      deleteSalesInvoice,
      addSalesReturn,
      addPurchaseReturn,
      addCashEntry,
      addCashEntryAwait,
      restoreDeletedInvoice,
      currentCashBalance,
      customerBalance,
      customerCredit,
      settleSupplierDues,
      supplierBalance,
      supplierCredit,
      quotations,
      addQuotation,
      updateQuotation,
      convertQuotation,
      deleteQuotation,
      stocktakes,
      addStocktake,
      updateStocktakeItems,
      applyStocktake,
      deleteStocktake,
      shifts,
      activeShift,
      openShift,
      closeShift,
      getShiftSummary,
      auditLogs,
      calculateSupplierCommission,
      employeeSalesStats,
      employeeSalesStatsBatch,
      exportBackup,
      importBackup,
      backupToPath,
      exportToExcel,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      auth,
      licenseStatus,
      isDesktop,
      ownerExists,
      ownerCheckPending,
      settings,
      products,
      suppliers,
      customers,
      purchaseInvoices,
      salesInvoices,
      stockMovements,
      cashEntries,
      nextProductCode,
      nextSupplierCode,
      nextCustomerCode,
      salesReturns,
      purchaseReturns,
      drivers,
      auditLogs,
      quotations,
      stocktakes,
      users,
      currentUser,
      login,
      refreshLicenseStatus,
      activateLicense,
      createOwner,
      updateCurrentUserProfile,
      calculateSupplierCommission,
      employeeSalesStats,
      employeeSalesStatsBatch,
      exportBackup,
      importBackup,
      backupToPath,
      exportToExcel,
    ]
  );

  // F3-6: settings, the audit log, and session/auth are also exposed through
  // dedicated contexts so their consumers re-render independently of the main store.
  const settingsValue = useMemo(() => ({ settings, updateSettings }), [settings, updateSettings]);

  // Quality grades, part conditions and warranty terms are editable by the
  // shop, and their labels are read from a dozen pure formatters that have no
  // access to settings. Publishing the resolved labels once here keeps every
  // one of those screens showing the shop's own wording. See
  // registerProductOptionLabels in lib/format.
  useEffect(() => {
    const labels: Record<string, string> = {};
    for (const list of ["qualityGrades", "conditions", "warranties"] as const) {
      for (const option of resolveProductOptions(list, settings.productOptions)) {
        labels[`${list}:${option.value.toLowerCase()}`] = option.label;
      }
    }
    registerProductOptionLabels(labels);
  }, [settings.productOptions]);
  // restoreDeletedInvoice is a plain function (same pattern as catalog actions);
  // every path that mutates invoices also appends an audit entry, so memoizing
  // on auditLogs alone always captures fresh state.
  const auditLogValue = useMemo(
    () => ({ auditLogs, restoreDeletedInvoice, clearAuditLogs, logAudit }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [auditLogs, logAudit, clearAuditLogs]
  );
  const authValue = useMemo(
    () => ({
      auth,
      currentUser,
      isDesktop,
      licenseStatus,
      ownerExists,
      ownerCheckPending,
      isLocked,
      login,
      verifySecondFactor,
      resumeDesktopSession,
      logout,
      lockSession,
      unlockSession,
      createOwner,
      activateLicense,
      refreshLicenseStatus,
      updateCurrentUserProfile,
    }),
    [
      auth,
      currentUser,
      isDesktop,
      licenseStatus,
      ownerExists,
      ownerCheckPending,
      isLocked,
      login,
      verifySecondFactor,
      resumeDesktopSession,
      logout,
      lockSession,
      unlockSession,
      createOwner,
      activateLicense,
      refreshLicenseStatus,
      updateCurrentUserProfile,
    ]
  );

  // F3-6: Users slice — users array + CRUD (plain functions, data-only deps).
  const usersValue = useMemo(
    () => ({ users, addUser, updateUser, deleteUser }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users]
  );

  // F3-6: Reporting slice — derived selectors only (all are stable useCallbacks).
  const reportingValue = useMemo(
    () => ({ customerBalance, customerCredit, supplierBalance, supplierCredit, calculateSupplierCommission, employeeSalesStats, employeeSalesStatsBatch, exportToExcel }),
    [customerBalance, customerCredit, supplierBalance, supplierCredit, calculateSupplierCommission, employeeSalesStats, employeeSalesStatsBatch, exportToExcel]
  );

  // F3-6: Invoicing slice — sales/purchase invoices, returns, cashbox, stock movements + actions.
  // Same intentional pattern as catalogValue: memoize on data arrays only.
  const invoicingValue = useMemo(
    () => ({
      quotations, addQuotation, updateQuotation, convertQuotation, deleteQuotation,
      salesInvoices, purchaseInvoices, salesReturns, purchaseReturns, cashEntries, stockMovements,
      stockMovementsHydrated, hydrateStockMovements, stockMovementCount,
      shifts, activeShift, openShift, closeShift, getShiftSummary,
      addSalesInvoice, pendingInvoiceCreate, recoverPendingInvoiceCreate, updateSalesInvoice, updateSalesInvoiceAwait, recordSalesReceipt, settleDeliveryOrderCod, cancelSalesInvoice, cancelSalesInvoiceAwait,
      deleteSalesInvoice, settleSupplierDues,
      addPurchaseInvoiceAwait, addPurchaseInvoice, updatePurchaseInvoice, updatePurchaseInvoiceAwait, recordPurchasePayment, deletePurchaseInvoice,
      addSalesReturn, addPurchaseReturn, addSalesReturnAwait, addPurchaseReturnAwait,
      addCashEntry, addCashEntryAwait, currentCashBalance, settleOpeningBalance,
    }),
    // currentCashBalance is a useCallback that also depends on settings.openingBalance,
    // so it must be a dep here — otherwise editing the opening balance leaves consumers
    // (Cashbox "الرصيد الحالي", Dashboard) holding a stale balance closure until the next
    // cash entry or a restart. Other actions are plain functions and stay omitted by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quotations, salesInvoices, purchaseInvoices, salesReturns, purchaseReturns, cashEntries, stockMovements, stockMovementsHydrated, hydrateStockMovements, stockMovementCount, shifts, activeShift, currentCashBalance, loadStoredStateFromDesktop]
  );

  // F3-6: Catalog slice — products / suppliers / customers / drivers + their CRUD actions.
  // Actions are plain functions (not useCallback), so we omit them from deps intentionally
  // (same pattern as the main value useMemo above) and only invalidate on data changes.
  const catalogValue = useMemo(
    () => ({
      products, suppliers, customers, drivers, stocktakes,
      offlineEmployees, offlineTransactions,
      nextProductCode, nextSupplierCode, nextCustomerCode,
      addProduct, updateProduct, deleteProduct, archiveProduct, adjustStock, applyMobileStockOps,
      addSupplier, updateSupplier, deleteSupplier, archiveSupplier,
      addCommissionTier, updateCommissionTier, deleteCommissionTier,
      addCustomer, updateCustomer, updateCustomerAddresses, deleteCustomer, archiveCustomer,
      addDriver, updateDriver, deleteDriver,
      addOfflineEmployee, updateOfflineEmployee, deleteOfflineEmployee,
      addOfflineTransaction, deleteOfflineTransaction,
      addStocktake, updateStocktakeItems, applyStocktake, applyStocktakeAwait, deleteStocktake,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [products, suppliers, customers, drivers, stocktakes, offlineEmployees, offlineTransactions, nextProductCode, nextSupplierCode, nextCustomerCode, applyMobileStockOps, updateCustomerAddresses]
  );

  const shiftsValue = useMemo(
    () => ({ shifts, activeShift, openShift, closeShift, getShiftSummary }),
    [shifts, activeShift, openShift, closeShift, getShiftSummary]
  );
  const hydrationValue = useMemo(
    () => ({ collectionState, hydrateCollections, areCollectionsLoaded }),
    [collectionState, hydrateCollections, areCollectionsLoaded],
  );

  return (
    <HydrationContext.Provider value={hydrationValue}>
    <SettingsContext.Provider value={settingsValue}>
      <AuditLogContext.Provider value={auditLogValue}>
        <ShiftsContext.Provider value={shiftsValue}>
          <AuthContext.Provider value={authValue}>
            <CatalogContext.Provider value={catalogValue}>
              <VehicleCatalogProvider>
                <AutoPartsProProvider>
                  <UsersContext.Provider value={usersValue}>
                    <InvoicingContext.Provider value={invoicingValue}>
                      <ShippingProvider>
                        <ReportingContext.Provider value={reportingValue}>
                          <AppContext.Provider value={value}>{children}</AppContext.Provider>
                        </ReportingContext.Provider>
                      </ShippingProvider>
                    </InvoicingContext.Provider>
                  </UsersContext.Provider>
                </AutoPartsProProvider>
              </VehicleCatalogProvider>
            </CatalogContext.Provider>
          </AuthContext.Provider>
        </ShiftsContext.Provider>
      </AuditLogContext.Provider>
    </SettingsContext.Provider>
    </HydrationContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
