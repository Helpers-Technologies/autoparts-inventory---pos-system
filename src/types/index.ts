export type ID = string;

export type PaymentStatus = "paid" | "partial" | "unpaid";
export type SalesPaymentType = "cash" | "account";
export type SalesPriceType = "wholesale" | "retail";
export type SahlPriceTier = "sahlPrice3" | "sahlPrice4";
export type DiscountCodeType = "percentage" | "fixed";

export interface DiscountCode {
  id: ID;
  code: string;
  name: string;
  type: DiscountCodeType;
  value: number;
  maxDiscount?: number;
  minOrderTotal?: number;
  startsAt?: string;
  expiresAt?: string;
  usageLimit?: number;
  perCustomerLimit?: number;
  allowedPriceTypes?: SalesPriceType[];
  active: boolean;
  createdAt: string;
}
export type MfaPolicyMode =
  "disabled" | "optional" | "required_owner" | "required_all";
export type LoginResult = {
  ok: boolean;
  error?:
    | "invalid_credentials"
    | "rate_limited"
    | "second_factor_required"
    | "mfa_enrollment_required"
    | "invalid_code"
    | "code_reused"
    | "challenge_expired"
    | "invalid_challenge"
    | "not_authenticated"
    | "terminal_branch_mismatch"
    | "terminal_revoked"
    | "lan_host_unreachable"
    | "lan_tls_fingerprint_mismatch";
  remainSeconds?: number;
  attemptsRemaining?: number;
  requiresSecondFactor?: boolean;
  requiresMfaEnrollment?: boolean;
  challengeId?: string;
  expiresAt?: string;
  methods?: Array<"totp" | "recovery_code">;
  manualKey?: string;
  otpauthUri?: string;
};

export interface MfaPolicy {
  mode: MfaPolicyMode;
}

export interface MfaStatus {
  enabled: boolean;
  required: boolean;
  available: boolean;
  recoveryCodesRemaining: number;
  policy: MfaPolicy;
}

export interface MfaUserStatus extends MfaStatus {
  userId: string;
  name: string;
  username: string;
  role: UserRole;
}

export type MfaActionError =
  | "not_authorized"
  | "invalid_input"
  | "invalid_password"
  | "invalid_code"
  | "code_reused"
  | "challenge_expired"
  | "invalid_challenge"
  | "rate_limited"
  | "already_enabled"
  | "not_enabled"
  | "required_by_policy"
  | "feature_disabled"
  | "feature_not_licensed"
  | "user_missing"
  | "cannot_reset_owner"
  | "invalid_policy"
  | "users_not_enrolled";

export type UserRole = "owner" | "employee";
export type ActivationState =
  "inactive" | "active" | "expired" | "machine_mismatch" | "clock_tampered";

export type TrialUsageKey =
  | "salesInvoices"
  | "products"
  | "purchaseInvoices"
  | "parties"
  | "returns"
  | "quotations";

export type TrialUsage = Record<TrialUsageKey, number>;
export type TrialQuotas = Record<TrialUsageKey, number>;
export type TrialWorkspaceMode = "real" | "demo";
export type TrialCatalogTier = "starter" | "pro" | "business" | "enterprise";

export interface TrialStatus {
  active: boolean;
  state: "inactive" | "trial_active" | "trial_exhausted" | "expired" | "blocked" | "machine_mismatch" | "clock_tampered";
  trialId?: string;
  trialCode?: string;
  readOnly: boolean;
  tamperDetected: boolean;
  previewTier: TrialCatalogTier;
  workspaceMode: TrialWorkspaceMode;
  usage: TrialUsage;
  quotas: TrialQuotas;
  tourBonusClaimed: boolean;
  demoWritesUsed: number;
  demoWritesMax: number;
  expiresAt?: string;
  message?: string;
}

export interface LicensePayload {
  licenseId: string;
  machineHash: string;
  subscriptionType: "limited" | "lifetime";
  subscriptionStartDate: string;
  subscriptionExpiresAt: string | null;
  warrantyStartDate: string | null;
  warrantyExpiresAt: string | null;
  /** Optional package label (informational), e.g. "basic" | "pro". */
  plan?: string;
  /**
   * Optional whitelist of enabled feature keys (the package the client bought).
   * Signed into the serial, so it is tamper-proof. Absent/empty ⇒ all features
   * allowed (back-compat with serials issued before feature packaging).
   */
  features?: string[];
  issuedAt: string;
  signature: string;
}

export interface LicenseStatus {
  state: ActivationState;
  mode?: "licensed" | "trial";
  machineCode: string;
  machineHash: string;
  license?: LicensePayload;
  trial?: TrialStatus;
  message?: string;
}

export interface BranchLicenseStatus {
  machineCode: string;
  branchCount: number;
  branchLimit: number;
  availableSlots: number;
  activatedSlots: number;
  legacySlots: number;
}

export type BranchLicenseError =
  | "not_authorized"
  | "license_inactive"
  | "invalid_code"
  | "machine_mismatch"
  | "code_already_used"
  | "slot_already_available"
  | "activation_required"
  | "invalid_branch"
  | "desktop_required";

export interface BranchActivationResult {
  ok: boolean;
  status?: BranchLicenseStatus;
  error?: BranchLicenseError;
}

export interface UserPermissions {
  pos: {
    view: boolean;
    createSale: boolean;
    openShift: boolean;
    closeShift: boolean;
    viewShifts: boolean;
    supervisorOverride: boolean;
    applyDiscount: boolean;
    holdCart: boolean;
  };
  products: {
    view: boolean;
    add: boolean;
    edit: boolean;
    delete: boolean;
    printBarcode: boolean;
  };
  inventory: {
    view: boolean;
    adjust: boolean;
    stocktakes: boolean;
    transfers: boolean;
  };
  purchaseInvoices: {
    view: boolean;
    add: boolean;
    edit: boolean;
    pay: boolean;
    delete: boolean;
    purchasingAssistant: boolean;
  };
  salesInvoices: {
    view: boolean;
    add: boolean;
    edit: boolean;
    receive: boolean;
    cancel: boolean;
    delete: boolean;
  };
  customers: { view: boolean; add: boolean; edit: boolean; delete: boolean };
  suppliers: {
    view: boolean;
    add: boolean;
    edit: boolean;
    delete: boolean;
    commissions: boolean;
  };
  drivers: { view: boolean; add: boolean; edit: boolean; delete: boolean };
  returns: { view: boolean; add: boolean; approve: boolean };
  alerts: { view: boolean };
  cashbox: {
    view: boolean;
    add: boolean;
    spend: boolean;
    editOpeningBalance: boolean;
  };
  reports: { view: boolean; analytics: boolean; export: boolean };
  einvoicing: { view: boolean; configure: boolean; submit: boolean; cancel: boolean };
}

export interface MonthlyEmployeeConfig {
  target?: number;
  commissionPct?: number;
  bonus?: number;
  penalty?: number;
  advance?: number;
}

export interface AppUser {
  id: ID;
  name: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  permissions: UserPermissions;
  /**
   * The branch this user is restricted to (POS, shifts, stock views…).
   * Absent ⇒ unrestricted (all branches) — always true for "owner", and can
   * be left unset for employees who legitimately need multi-branch access.
   */
  branchId?: ID;
  monthlySalary?: number;
  salesCommissionPct?: number;
  monthlySalesTarget?: number;
  monthlyConfigs?: Record<string, MonthlyEmployeeConfig>;
  createdAt: string;
}

export type CommissionType = "percentage" | "fixed";

export interface CommissionTier {
  id: ID;
  threshold: number;
  commissionType: CommissionType;
  commissionValue: number;
  periodDays: number;
}

export interface Supplier {
  id: ID;
  code?: string;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  commissionNote?: string;
  commissionTiers?: CommissionTier[];
  archived?: boolean;
  createdAt: string;
}

export interface Customer {
  id: ID;
  code?: string;
  name: string;
  phone?: string;
  address?: string;
  /** Structured delivery addresses. Legacy `address` remains as the primary
   * display value so old invoices and imports continue to work. */
  addresses?: CustomerAddress[];
  shippingDirection?: "qibli" | "bahri";
  /** Consent captured by the shop before sending promotional messages. */
  marketingConsent?: "unknown" | "opted_in" | "opted_out";
  /** Maximum allowed outstanding balance (on-account sales). Unset/0 ⇒ no limit enforced. */
  creditLimit?: number;
  /** Tax Registration Number (VAT / RIN) for B2B e-Invoicing (optional). */
  taxId?: string;
  /** Commercial Registration Number for B2B e-Invoicing (optional). */
  crNumber?: string;
  /** Structured fiscal address for B2B e-Invoicing (optional). */
  taxAddress?: CustomerTaxAddress;
  notes?: string;
  archived?: boolean;
  createdAt: string;
}

export interface CustomerAddress {
  id: ID;
  label: string;
  recipientName?: string;
  phone?: string;
  /** Optional recipient email forwarded to the shipping provider. */
  recipientEmail?: string;
  governorate: string;
  city: string;
  district?: string;
  addressLine: string;
  landmark?: string;
  buildingNumber?: string;
  floor?: string;
  apartment?: string;
  postalCode?: string;
  isDefault?: boolean;
  /** Provider-specific address identifiers, populated from Bosta coverage data. */
  bosta?: {
    cityId?: string;
    cityName?: string;
    zoneId?: string;
    zoneName?: string;
    districtId?: string;
    districtName?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface Driver {
  id: ID;
  name: string;
  phone?: string;
  licenseNumber?: string;
  salary?: number;
  monthlyConfigs?: Record<string, MonthlyEmployeeConfig>;
  createdAt: string;
}

export interface Product {
  id: ID;
  code: string;
  name: string;
  /** Optional part number for auto parts. */
  partNumber?: string;
  /** Optional brand / manufacturer for auto parts. */
  partBrand?: string;
  /** Optional shelf / rack location. */
  rackLocation?: string;
  /** Optional OEM part numbers list. */
  oemNumbers?: string[];
  /** Optional scannable barcode (EAN/UPC/Code-128). Used by the POS scan input. */
  barcode?: string;
  category: string;
  unit: string;
  retailUnit?: string;
  purchasePrice: number;
  /**
   * Moving weighted-average unit cost, maintained from the real per-unit
   * cost recorded on purchase-invoice lines (as opposed to purchasePrice,
   * which is a user-editable standard/list cost used for pricing floors).
   * Falls back to purchasePrice wherever unset (new/legacy products before
   * their first purchase invoice under this scheme).
   */
  avgCost?: number;
  wholesalePrice: number;
  retailPrice: number;
  sahlPrice3?: number;
  sahlPrice4?: number;
  piecesPerUnit?: number;
  additionalUnits?: AdditionalInventoryUnit[];
  quantity: number;
  looseQuantity?: number;
  minStock: number;
  hasExpiry: boolean;
  expiryDate?: string;
  supplierId?: ID;
  notes?: string;
  archived?: boolean;
  warrantyMonths?: number;
  condition?: "new" | "used" | "refurbished" | "remanufactured";
  qualityGrade?: string;
  originCountry?: string;
  reorderQuantity?: number;
  manufacturer?: string;
  position?: string;
  /** Whether a customer can return this product for a refund/credit. Defaults
   * to true when unset, so existing products stay returnable unless someone
   * explicitly marks them otherwise (e.g. electrical parts, special orders). */
  /** E-Invoicing item code standard (GS1 or EGS for Egypt ETA). Optional & backward-compatible. */
  einvoicingItemType?: "GS1" | "EGS";
  /** E-Invoicing item code (GS1 GTIN or EGS code like EG-123456789-PART01). */
  einvoicingItemCode?: string;
  returnable?: boolean;
  createdAt: string;
}

export interface InventoryUnitConversion {
  unitId: string;
  baseQuantity: number;
}

export interface AdditionalInventoryUnit {
  id: string;
  name: string;
  baseQuantity: number;
}

export interface InvoiceLine {
  id: ID;
  productId: ID;
  productName: string;
  partNumber?: string;
  partBrand?: string;
  unit: string;
  quantity: number;
  price: number;
  priceType?: SalesPriceType;
  sahlPriceTier?: SahlPriceTier;
  /** Purchase cost per unit at time of sale — used for gross profit calculation. */
  costPrice?: number;
  expiryDate?: string;
  warrantyMonths?: number;
  subtotal: number;
  isRetailUnit?: boolean;
  unitConversion?: InventoryUnitConversion;
}

export interface PurchaseInvoice {
  printTemplate?: import("@partflow/print-template").PrintTemplateSnapshot;
  id: ID;
  invoiceNumber: string;
  date: string;
  supplierId: ID;
  supplierName: string;
  lines: InvoiceLine[];
  total: number;
  amountPaid: number;
  remaining: number;
  overpayment?: number;
  status: PaymentStatus;
  notes?: string;
  paymentLog?: PaymentLogEntry[];
  branchId?: ID;
  createdAt: string;
}

export interface SalesVatInput {
  mode: "inclusive" | "exclusive";
  rate: number;
}

export interface SalesVat extends SalesVatInput {
  taxableBase: number;
  amount: number;
  shippingBase: number;
  shippingTax: number;
  lines: { lineId: ID; taxableBase: number; amount: number }[];
}

export interface SalesInvoice {
  printTemplate?: import("@partflow/print-template").PrintTemplateSnapshot;
  id: ID;
  invoiceNumber: string;
  date: string;
  customerId: ID;
  customerName: string;
  driverId?: ID;
  driverName?: string;
  deliveryMethod?: DeliveryMethod;
  deliveryAddress?: CustomerAddressSnapshot;
  shippingProviderId?: ID;
  shippingProviderName?: string;
  shippingFee?: number;
  deliveryOrderId?: ID;
  /** The carrier collects the invoice amount on delivery; this is not a licensed credit sale. */
  collectOnDelivery?: boolean;
  lines: InvoiceLine[];
  total: number;
  vat?: SalesVat;
  discount?: number;
  discountCodeId?: ID;
  discountCode?: string;
  amountReceived: number;
  remaining: number;
  overpayment?: number;
  paymentType: SalesPaymentType;
  paymentMethod?: PaymentMethod;
  paymentMethodLabel?: string;
  priceType: SalesPriceType;
  paymentDueDate?: string;
  expectedCollectionMethod?: ExpectedCollectionMethod;
  status: PaymentStatus;
  notes?: string;
  cancelled?: boolean;
  paymentLog?: PaymentLogEntry[];
  customerVehicleId?: ID;
  vehicleLabel?: string;
  branchId?: ID;
  branchName?: string;
  priceTierId?: ID;
  priceTierName?: string;
  /** Display-only fiscal status snapshot (authoritative state lives in encrypted SQLite). */
  einvoice?: {
    platform?: EInvoicingPlatform;
    environment?: EInvoicingEnvironment;
    status?: EInvoicingDocumentStatus;
    uuid?: string;
    longId?: string;
    qr?: string;
    verificationUrl?: string;
  };
  createdByUserId?: ID;
  shiftId?: ID;
  createdAt: string;
}

export interface SalesCommitEffects {
  /** Preallocated so related rows can reference the invoice in the same commit. */
  invoiceId?: ID;
  /** Fully derived branch rows after the sale. */
  branchStocks?: BranchStock[];
  /** Fully derived delivery-order rows after the sale. */
  deliveryOrders?: DeliveryOrder[];
  /** Set when the sale converts an existing quotation. */
  quotationId?: ID;
}

export type DeliveryMethod = "pickup" | "branch_driver" | "shipping_company";

export interface CustomerAddressSnapshot {
  addressId?: ID;
  label?: string;
  recipientName: string;
  phone: string;
  recipientEmail?: string;
  governorate: string;
  city: string;
  district?: string;
  addressLine: string;
  landmark?: string;
  buildingNumber?: string;
  floor?: string;
  apartment?: string;
  postalCode?: string;
  bosta?: CustomerAddress["bosta"];
}

export type ShippingProviderKind = "manual" | "bosta";

export interface ShippingProvider {
  id: ID;
  name: string;
  kind: ShippingProviderKind;
  /** Locally stored company logo used in POS provider cards. */
  logoDataUrl?: string;
  phone?: string;
  trackingUrlTemplate?: string;
  active: boolean;
  supportsCashOnDelivery: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShippingRate {
  id: ID;
  providerId: ID;
  governorate: string;
  city?: string;
  district?: string;
  fee: number;
  cashOnDeliveryFee?: number;
  returnFee?: number;
  estimatedDaysMin?: number;
  estimatedDaysMax?: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type DeliveryOrderStatus =
  | "draft"
  | "ready"
  | "assigned"
  | "pickup_requested"
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "exception"
  | "returned"
  | "cancelled";

export interface DeliveryStatusEvent {
  id: ID;
  status: DeliveryOrderStatus;
  label: string;
  occurredAt: string;
  source: "system" | "user" | "bosta";
  externalCode?: number;
  note?: string;
}

export interface DeliveryOrder {
  id: ID;
  orderNumber: string;
  invoiceId: ID;
  invoiceNumber: string;
  customerId: ID;
  customerName: string;
  branchId?: ID;
  branchName?: string;
  method: Exclude<DeliveryMethod, "pickup">;
  address: CustomerAddressSnapshot;
  shippingFee: number;
  codAmount: number;
  codSettledAmount?: number;
  codSettledAt?: string;
  codSettlementMethod?: PaymentMethod;
  driverFeePaidAmount?: number;
  driverFeePaidAt?: string;
  driverFeeCashEntryId?: ID;
  driverFeeCashChunkIndex?: number;
  driverId?: ID;
  driverName?: string;
  providerId?: ID;
  providerName?: string;
  status: DeliveryOrderStatus;
  externalShipmentId?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  externalStateCode?: number;
  bostaSubmission?: { reference: string; state: "pending" | "confirmed"; eventAt?: number };
  promisedDate?: string;
  exceptionReason?: string;
  packageType?: "SMALL" | "MEDIUM" | "LARGE" | "Light Bulky" | "Heavy Bulky";
  itemsCount?: number;
  packageDescription?: string;
  allowOpenPackage?: boolean;
  notes?: string;
  events: DeliveryStatusEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface DeliverySettlementResult {
  ok: boolean;
  error?: string;
  amount?: number;
  driverFeePaid?: number;
  invoice?: SalesInvoice;
  order?: DeliveryOrder;
  cashEntries?: CashEntry[];
  auditEntries?: AuditLog[];
  committedRows?: Record<string, string>;
}

export interface BostaIntegrationConfig {
  enabled: boolean;
  autoTrackingEnabled?: boolean;
  autoTrackingIntervalMinutes?: number;
  businessLocationId?: string;
  webhookUrl?: string;
  webhookHeaderName?: string;
  webhookHeaderConfigured?: boolean;
  webhookHeaderHint?: string;
  webhookRelayReady?: boolean;
  webhookPollTokenConfigured?: boolean;
  webhookPollTokenHint?: string;
  defaultPackageType: DeliveryOrder["packageType"];
  allowOpenPackage: boolean;
  configured: boolean;
  apiKeyHint?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
}

export interface CashierShift {
  id: ID;
  shiftNumber: number;
  cashierId: ID;
  cashierName: string;
  cashierUsername: string;
  openedAt: string;
  closedAt?: string;
  status: "open" | "closed";
  openingCash: number;
  closingCashActual?: number;
  /** Actual non-cash collections confirmed at shift close. Absent on legacy shifts. */
  closingPaymentMethodActuals?: Partial<Record<PaymentMethod, number>>;
  paymentMethodDifferences?: Partial<Record<PaymentMethod, number>>;
  expectedCash: number;
  difference?: number;
  note?: string;
  totalSalesCount: number;
  totalSalesAmount: number;
  /** نقدية دخلت الدرج بخلاف تحصيلات المبيعات (عهدة/إضافة يدوية/مرتجع مشتريات). */
  totalCashAdditions?: number;
  totalCashSales: number;
  /** @deprecated Kept for old records only — every non-cash, non-credit method used to be lumped in here as "Visa". New shifts populate {@link paymentMethodTotals} instead. */
  totalVisaSales: number;
  totalCreditSales: number;
  /** Per-method breakdown of non-cash, non-credit sales (bank/vodafone/instapay/other), keyed by the real {@link PaymentMethod}. */
  paymentMethodTotals?: Partial<Record<PaymentMethod, number>>;
  totalRefunds: number;
  totalExpenses: number;
  salesInvoiceIds: ID[];
  branchId?: ID;
  branchName?: string;
}

export type StockMovementType =
  "purchase" | "sale" | "adjustment-in" | "adjustment-out" | "return";

export interface ReturnLine {
  /** Original unit cost snapshot, used to reverse COGS. */
  costPrice?: number;
  id: ID;
  sourceLineId?: ID;
  productId: ID;
  productName: string;
  unit: string;
  quantity: number;
  price: number;
  priceType?: SalesPriceType;
  subtotal: number;
  vatAmount?: number;
  isRetailUnit?: boolean;
  unitConversion?: InventoryUnitConversion;
}

export interface SalesReturn {
  id: ID;
  returnNumber: string;
  date: string;
  originalInvoiceId: ID;
  originalInvoiceNumber: string;
  customerId: ID;
  customerName: string;
  lines: ReturnLine[];
  total: number;
  vatAmount?: number;
  vatRate?: number;
  refundCash: boolean;
  settlementMode?: "debt-first" | "original-payment";
  creditCreated?: number;
  /** Actual refunds through the original payment channels. */
  refundPayments?: { paymentMethod: PaymentMethod; amount: number }[];
  refundAmount?: number;
  /** Payment channels returned by paginated history summaries. */
  refundPaymentMethods?: PaymentMethod[];
  notes?: string;
  createdAt: string;
}

export interface PurchaseReturn {
  id: ID;
  returnNumber: string;
  date: string;
  originalInvoiceId: ID;
  originalInvoiceNumber: string;
  supplierId: ID;
  supplierName: string;
  lines: ReturnLine[];
  total: number;
  inventoryCostAdjustments?: Array<{
    productId: ID;
    inventoryCost: number;
    supplierCredit: number;
    difference: number;
  }>;
  notes?: string;
  createdAt: string;
}

export interface StockMovement {
  id: ID;
  productId: ID;
  productName: string;
  type: StockMovementType;
  quantity: number;
  unit?: string;
  /** Sale/return quantity is in the sold unit; true identifies individual pieces. */
  isRetailUnit?: boolean;
  unitConversion?: InventoryUnitConversion;
  reason?: string;
  referenceId?: ID;
  referenceType?: "purchase" | "sale" | "manual" | "stocktake" | "transfer";
  branchId?: ID;
  date: string;
  looseDelta?: number;
  piecesPerUnit?: number;
  openingUnitCost?: number;
}

export interface StocktakeItem {
  productId: ID;
  productName: string;
  systemQty: number;
  countedQty: number | null;
  /** Snapshot of the product's piecesPerUnit — set only for piece-enabled products. */
  piecesPerUnit?: number;
  /** Loose pieces in the system at snapshot time (piece-enabled products only). */
  systemLoose?: number;
  /** Counted loose pieces (piece-enabled products only). */
  countedLoose?: number | null;
}

export type StocktakeStatus = "draft" | "applied";

export interface Stocktake {
  id: ID;
  date: string;
  status: StocktakeStatus;
  branchId?: ID;
  notes?: string;
  items: StocktakeItem[];
  appliedAt?: string;
  createdAt: string;
}

export type QuotationStatus = "draft" | "converted";

export interface Quotation {
  id: ID;
  quotationNumber: string;
  date: string;
  validUntil?: string;
  customerId: ID;
  customerName: string;
  lines: InvoiceLine[];
  total: number;
  discount?: number;
  notes?: string;
  status: QuotationStatus;
  convertedInvoiceId?: ID;
  customerVehicleId?: ID;
  vehicleLabel?: string;
  branchId?: ID;
  branchName?: string;
  priceTierId?: ID;
  priceTierName?: string;
  /** Display-only fiscal status snapshot (authoritative state lives in encrypted SQLite). */
  einvoice?: {
    platform?: EInvoicingPlatform;
    environment?: EInvoicingEnvironment;
    status?: EInvoicingDocumentStatus;
    uuid?: string;
    longId?: string;
    qr?: string;
    verificationUrl?: string;
  };
  createdAt: string;
}

import type { ProductOptionSettings } from "../lib/productOptions";

export type CashEntryType =
  | "sales-receipt"
  | "purchase-payment"
  | "manual-add"
  | "manual-remove"
  | "adjustment";

export type PaymentMethod =
  // "other" and "bank" are retained only for historical records; new payments reject them.
  "cash" | "bank" | "card" | "vodafone" | "instapay" | "cheque" | "other" | "credit";

export interface InstallmentAllocation {
  paymentOperationId: string;
  amount: number;
  date: string;
  chequeId?: string;
}

export interface InstallmentItem {
  id: string;
  sequence: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  remaining: number;
  status: "pending" | "partial" | "paid" | "overdue" | "cancelled";
  allocations: InstallmentAllocation[];
}

export interface InstallmentAdjustment {
  id: string;
  at: string;
  reason: "sales_return" | "cheque_bounced" | "manual_reschedule";
  returnId?: string;
  chequeId?: string;
  paymentOperationId?: string;
  delta: number;
  actorId: string;
}

export interface InstallmentSchedule {
  id: string;
  invoiceId: string;
  invoiceNumber?: string;
  customerId: string;
  customerName: string;
  branchId: string;
  originalScheduledTotal: number;
  items: InstallmentItem[];
  adjustments: InstallmentAdjustment[];
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
  updatedAt: string;
}

export type ChequeStatus = "received" | "issued" | "deposited" | "cleared" | "bounced" | "cancelled";

export interface ChequeHistoryEntry {
  from?: ChequeStatus;
  to: ChequeStatus;
  at: string;
  userId: string;
  userName: string;
  note?: string;
}

export interface ChequeRecord {
  id: string;
  direction: "incoming" | "outgoing";
  chequeNumber: string;
  bankName: string;
  partyId: string;
  partyName: string;
  invoiceId?: string;
  invoiceNumber?: string;
  branchId: string;
  amount: number;
  issueDate: string;
  dueDate: string;
  status: ChequeStatus;
  notes?: string;
  clearedAt?: string;
  bouncedAt?: string;
  clearingOperationId?: string;
  clearingCashEntryId?: string;
  reversalOperationId?: string;
  reversalCashEntryId?: string;
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
  updatedAt: string;
  history: ChequeHistoryEntry[];
}

export type ExpectedCollectionMethod = "cash" | "card" | "instapay" | "vodafone";

export interface DurablePaymentReceipt {
  operationId: string;
  replayed: boolean;
}

export interface PaymentLogEntry {
  id: ID;
  date: string;
  amount: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  operationId?: string;
}

export interface CashEntry {
  id: ID;
  type: CashEntryType;
  amount: number;
  description: string;
  referenceId?: ID;
  branchId?: ID;
  date: string;
  paymentMethod?: PaymentMethod;
  /** الوردية التي حدثت خلالها الحركة، لمنع خلط خزنة أكثر من كاشير. */
  shiftId?: ID;
  createdByUserId?: ID;
  createdAt?: string;
}

export interface Settings {
  /** Shop-editable pick lists behind the product form. See lib/productOptions. */
  productOptions?: ProductOptionSettings;
  companyName: string;
  companyNameAr: string;
  ownerName: string;
  ownerPhone: string;
  /** Public shop phone printed on invoices; separate from the owner's private contact. */
  shopPhone?: string;
  discountCodes?: DiscountCode[];
  invoiceFooter: string;
  /** Custom WhatsApp message template for sales/purchase invoices. */
  whatsappInvoiceTemplate?: string;
  currency: string;
  lowStockThreshold: number;
  arabicLabels: boolean;
  openingBalance: number;
  printPaperSize: "A4" | "A5";
  printTemplates?: Partial<import("@partflow/print-template").PrintTemplateSnapshot>;
  logoText: string;
  logoImage: string;
  autoBackupEnabled: boolean;
  autoBackupFrequency: "daily" | "weekly" | "monthly";
  lastBackupDate: string;
  /** Timestamp of the last internal (in-browser localStorage) safety backup.
   *  Kept separate from `lastBackupDate` which tracks external file-system
   *  backups — otherwise the 30-minute internal timer gives false confidence
   *  that the real backup (to an external drive/network share) ran recently. */
  lastInternalBackupDate: string;
  /** Destination folder for automatic backups (local, external drive, or network/NAS share). */
  backupPath: string;
  invoicesSavePath: string;
  subscriptionType: "limited" | "lifetime";
  subscriptionStartDate: string;
  subscriptionMonths: number;
  warrantyType: "none" | "limited";
  warrantyStartDate: string;
  warrantyMonths: number;
  /** Minutes of inactivity before session locks. 0 = disabled. */
  idleLockMinutes: number;
  /** Days after which an unpaid supplier invoice is flagged overdue in alerts. */
  paymentTermDays: number;
  /** Take an automatic backup to the configured folder when the app closes. */
  backupOnClose: boolean;
  /** Days before product expiry to show alert (default 14). */
  expiryAlertDays?: number;
  /** Days after purchase date within which sales returns are allowed (default 14). */
  maxReturnDays?: number;
  /** Days after which old activity log entries are automatically pruned (0 = keep all). */
  auditLogPruneDays?: number;
  /**
   * Owner-controlled per-module visibility. Keys are FeatureKey (see
   * lib/features.ts). Missing key ⇒ that module's default state. This is the
   * "hide" layer; the license still caps what can be enabled.
   */
  features?: Record<string, boolean>;
}

export interface OfflineEmployee {
  id: ID;
  name: string;
  idNumber?: string;
  basicSalary: number;
  jobTitle?: string;
  phone?: string;
  notes?: string;
  archived?: boolean;
  createdAt: string;
}

export type OfflineEmployeeTransactionType =
  "salary" | "advance" | "incentive" | "deduction" | "advance-deduction";

export interface OfflineEmployeeTransaction {
  id: ID;
  employeeId: ID;
  type: OfflineEmployeeTransactionType;
  amount: number;
  month?: string;
  notes?: string;
  date: string;
  createdAt: string;
}

export interface ActivityItem {
  id: ID;
  icon: string;
  title: string;
  subtitle?: string;
  date: string;
  amount?: number;
  type: "sale" | "purchase" | "stock" | "cash" | "other";
}

export type AuditAction =
  | "invoice_sale_created"
  | "invoice_sale_updated"
  | "invoice_sale_cancelled"
  | "invoice_sale_deleted"
  | "invoice_purchase_created"
  | "invoice_purchase_updated"
  | "invoice_purchase_deleted"
  | "return_sale_created"
  | "return_purchase_created"
  | "stock_adjusted"
  | "product_created"
  | "product_updated"
  | "product_deleted"
  | "product_archived"
  | "product_restored"
  | "customer_created"
  | "customer_updated"
  | "customer_deleted"
  | "customer_archived"
  | "customer_restored"
  | "supplier_created"
  | "supplier_updated"
  | "supplier_deleted"
  | "supplier_archived"
  | "supplier_restored"
  | "driver_created"
  | "driver_updated"
  | "driver_deleted"
  | "cash_manual_add"
  | "cash_manual_remove"
  | "shift_opened"
  | "shift_closed"
  | "invoice_restored"
  | "user_login"
  | "user_logout"
  | "settings_updated"
  | "backup_created"
  | "backup_failed"
  | "backup_restored"
  | "quotation_created"
  | "quotation_updated"
  | "quotation_deleted"
  | "stocktake_created"
  | "branch_created"
  | "branch_updated"
  | "branch_deleted"
  | "user_created"
  | "user_updated"
  | "user_permissions_updated"
  | "user_deleted"
  | "stock_transfer_created"
  | "einvoicing_configured"
  | "einvoicing_submitted"
  | "einvoicing_cancelled";

export type EInvoicingPlatform = "zatca" | "eta";
export type EInvoicingEnvironment = "sandbox" | "simulation" | "production";
export type EInvoicingDocumentStatus =
  | "draft"
  | "queued"
  | "submitting"
  | "cleared"
  | "reported"
  | "valid"
  | "rejected"
  | "invalid"
  | "failed_retryable"
  | "cancelled";

export interface CustomerTaxAddress {
  country?: string;
  governorate?: string;
  city?: string;
  district?: string;
  street?: string;
  buildingNumber?: string;
  postalCode?: string;
  additionalNumber?: string;
  floor?: string;
  room?: string;
  landmark?: string;
}

export interface EInvoicingSecretStatus {
  isConfigured: boolean;
  masked: string;
}

export interface EInvoicingConfigView {
  branchId: string;
  platform: EInvoicingPlatform;
  environment: EInvoicingEnvironment;
  enabled: boolean;
  config: Record<string, unknown>;
  secrets: Record<string, EInvoicingSecretStatus>;
  chain: { icv: number; pih: string; updatedAt: string | null };
  updatedAt: string | null;
}

export interface EInvoicingDocumentSummary {
  id: string;
  sourceType: "salesInvoice" | "salesReturn";
  sourceId: string;
  sourceNumber: string;
  branchId: string;
  platform: EInvoicingPlatform;
  environment: EInvoicingEnvironment;
  docType: "invoice" | "credit_note" | "debit_note";
  docSubtype: "standard" | "simplified" | "receipt";
  status: EInvoicingDocumentStatus;
  icv: number | null;
  pih: string | null;
  invoiceHash: string | null;
  uuid: string | null;
  longId: string | null;
  submissionId: string | null;
  qr: string | null;
  verificationUrl: string | null;
  taxSnapshot: {
    vatRate?: number;
    taxInclusive?: boolean;
    taxExclusiveAmount?: number;
    taxExclusiveAmountText?: string;
    taxAmount?: number;
    taxAmountText?: string;
    payableAmount?: number;
    payableAmountText?: string;
  } | null;
  errors: Array<{ code?: string; category?: string; target?: string; message: string }>;
  warnings: Array<{ code?: string; category?: string; message: string }>;
  attempts: number;
  nextAttemptAt: string | null;
  deadlineAt: string | null;
  submittedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  hasSignedPayload: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EInvoicingStats {
  counts: Record<string, number>;
  overdueCount: number;
  nearDeadlineCount: number;
}

/**
 * Full snapshot captured when an invoice is deleted — everything the delete
 * removed (the invoice, its cash entries, its stock movements) so the audit
 * log can restore the operation exactly.
 */
export interface AuditSnapshot {
  kind: "sales-invoice" | "purchase-invoice";
  invoice: SalesInvoice | PurchaseInvoice;
  cashEntries: CashEntry[];
  stockMovements: StockMovement[];
}

export interface AuditLog {
  id: ID;
  action: AuditAction;
  entityLabel: string;
  userId: ID;
  userName: string;
  timestamp: string;
  details?: string;
  cashEntryId?: ID;
  /** Present on restorable deletions; cleared once the entry is restored. */
  snapshot?: AuditSnapshot;
}

export interface CustomerVehicle {
  id: ID;
  customerId: ID;
  vin?: string;
  plateNumber?: string;
  makeId: ID;
  modelId?: ID;
  generationId?: ID;
  engineId?: ID;
  year?: number;
  /** @deprecated Retired from the UI — the engine record carries the code. Kept so existing vehicles are not rewritten. */
  engineCode?: string;
  color?: string;
  /** @deprecated Retired from the UI — a parts shop never reads it back. Kept so existing vehicles are not rewritten. */
  mileageKm?: number;
  notes?: string;
  archived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type WarrantyClaimStatus =
  | "open"
  | "inspecting"
  | "supplier"
  | "approved"
  | "rejected"
  | "replaced"
  | "compensated";

export interface WarrantyClaim {
  id: ID;
  invoiceId: ID;
  invoiceNumber: string;
  invoiceLineId: ID;
  customerId: ID;
  customerName: string;
  productId: ID;
  productName: string;
  supplierId?: ID;
  complaint: string;
  serialNumber?: string;
  status: WarrantyClaimStatus;
  /** Set once the "replaced" transition has deducted a replacement unit from stock — guards against double-deduction. */
  stockDeducted?: boolean;
  /** Cost of the replacement unit given to the customer (product avgCost/purchasePrice at the time of replacement). */
  replacementCost?: number;
  /** Cash paid back to the customer as a warranty settlement instead of replacing the part. */
  compensationAmount?: number;
  /** Cash-entry reference; its presence prevents paying the same compensation twice. */
  compensationCashEntryId?: ID;
  compensatedAt?: string;
  openedAt: string;
  updatedAt: string;
}

export interface Branch {
  id: ID;
  code: string;
  name: string;
  isMain: boolean;
  active: boolean;
  address?: string;
  phone?: string;
  createdAt: string;
}

export interface BranchCreationResult extends BranchActivationResult {
  branch?: Branch;
}

export interface BranchStock {
  branchId: ID;
  productId: ID;
  quantity: number;
  looseQuantity?: number;
  updatedAt: string;
}

export type PriceTierBasis = "cost" | "wholesale" | "retail";

export interface PriceTier {
  id: ID;
  name: string;
  basis: PriceTierBasis;
  adjustmentPct: number;
  minMarginPct: number;
  isDefault?: boolean;
  active: boolean;
  createdAt: string;
}

export interface ProductFitment {
  id: ID;
  productId: ID;
  makeId: ID;
  modelId?: ID;
  generationId?: ID;
  engineId?: ID;
  yearFrom?: number;
  yearTo?: number;
  notes?: string;
  createdAt: string;
}

export interface StockTransfer {
  id: ID;
  transferNumber: string;
  fromBranchId: ID;
  toBranchId: ID;
  productId: ID;
  productName: string;
  quantity: number;
  date: string;
  status: "completed" | "pending" | string;
  unit?: string;
  unitConversion?: InventoryUnitConversion;
  notes?: string;
  createdAt: string;
}

export interface VehicleMake {
  id: ID;
  name: string;
  nameAr?: string;
  slug: string;
  logoPath?: string;
  priority?: number;
  active: boolean;
  source: string;
  sourceUrl?: string;
  countryCode?: string;
  country?: string;
  createdAt?: string;
}

export interface VehicleModel {
  id: ID;
  makeId: ID;
  name: string;
  nameAr?: string;
  vehicleType?: string;
  sourceId?: number;
  active: boolean;
  source: string;
  createdAt?: string;
}

export interface VehicleGeneration {
  id: ID;
  modelId: ID;
  name: string;
  yearFrom?: number;
  yearTo?: number;
  bodyTypes?: string[];
  active: boolean;
  createdAt: string;
}

export interface VehicleEngine {
  id: ID;
  generationId: ID;
  name: string;
  code?: string;
  capacityCc?: number;
  fuelType?: "petrol" | "diesel" | "hybrid" | "electric" | "other";
  powerHp?: number;
  active: boolean;
  createdAt: string;
}

export type PartAlternativeRelation =
  "equivalent" | "economy" | "premium" | "superseded";

export interface ProductAlternative {
  id: ID;
  productId: ID;
  alternativeProductId: ID;
  relation: PartAlternativeRelation;
  notes?: string;
  createdAt: string;
}

export interface VehicleCatalogPreferences {
  includeAllMakes: boolean;
  selectedCountryCodes: string[];
  selectedMakeIds: ID[];
  updatedAt?: string;
}
