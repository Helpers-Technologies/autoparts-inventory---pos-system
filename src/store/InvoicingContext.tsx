import { createContext, useContext } from "react";
import type {
  CashEntry,
  CashierShift,
  ID,
  InvoiceLine,
  PaymentMethod,
  PurchaseInvoice,
  PurchaseReturn,
  Quotation,
  SalesInvoice,
  SalesReturn,
  StockMovement,
  SalesCommitEffects,
} from "../types";

export interface InvoicingContextValue {
  settleOpeningBalance: import("../types/dataImport").OpeningBalancesApi["settle"];
  quotations: Quotation[];
  addQuotation: (q: Omit<Quotation, "id" | "createdAt" | "status">) => Quotation;
  updateQuotation: (
    id: string,
    patch: Pick<
      Quotation,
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
  salesInvoices: SalesInvoice[];
  purchaseInvoices: PurchaseInvoice[];
  salesReturns: SalesReturn[];
  purchaseReturns: PurchaseReturn[];
  cashEntries: CashEntry[];
  /** Cached ledger — empty until `hydrateStockMovements` is called. */
  stockMovements: StockMovement[];
  stockMovementsHydrated: boolean;
  hydrateStockMovements: () => Promise<StockMovement[]>;
  stockMovementCount: () => number;
  shifts: CashierShift[];
  activeShift: CashierShift | null;
  openShift: (opts: { openingCash: number; note?: string; branchId?: string; branchName?: string }) => CashierShift;
  closeShift: (shiftId: ID, closingCashActual: number, note?: string, paymentActuals?: CashierShift["closingPaymentMethodActuals"]) => Promise<CashierShift>;
  getShiftSummary: (shiftId: ID) => CashierShift;
  addSalesInvoice: (
    inv: Omit<SalesInvoice, "id" | "createdAt" | "status" | "remaining">,
    effects?: SalesCommitEffects,
  ) => Promise<SalesInvoice>;
  pendingInvoiceCreate: (kind: import("../lib/invoiceOperation").InvoiceCreateKind) => boolean;
  recoverPendingInvoiceCreate: (kind: import("../lib/invoiceOperation").InvoiceCreateKind) => Promise<SalesInvoice | PurchaseInvoice | null>;
  updateSalesInvoice: (
    id: string,
    patch: Omit<SalesInvoice, "id" | "createdAt" | "customerId" | "customerName" | "status" | "remaining">
  ) => void;
  updateSalesInvoiceAwait: (...args: Parameters<InvoicingContextValue["updateSalesInvoice"]>) => Promise<void>;
  recordSalesReceipt: (id: string, amount: number, paymentMethod?: PaymentMethod, notes?: string) => Promise<import('../types').DurablePaymentReceipt | undefined>;
  settleDeliveryOrderCod: (orderId: string, paymentMethod: PaymentMethod) => Promise<import("../types").DeliverySettlementResult>;
  cancelSalesInvoice: (id: string, refundMode?: "cash" | "credit") => void;
  cancelSalesInvoiceAwait: (...args: Parameters<InvoicingContextValue["cancelSalesInvoice"]>) => Promise<void>;
  deleteSalesInvoice: (id: string) => boolean;
  settleSupplierDues: (supplierId: string) => number;
  addPurchaseInvoice: (
    inv: Omit<PurchaseInvoice, "id" | "createdAt" | "status" | "remaining">
  ) => PurchaseInvoice;
  addPurchaseInvoiceAwait: (inv: Omit<PurchaseInvoice, "id" | "createdAt" | "status" | "remaining">) => Promise<PurchaseInvoice>;
  updatePurchaseInvoice: (
    id: string,
    patch: { lines: InvoiceLine[]; date: string; notes?: string }
  ) => void;
  updatePurchaseInvoiceAwait: (...args: Parameters<InvoicingContextValue["updatePurchaseInvoice"]>) => Promise<void>;
  recordPurchasePayment: (id: string, amount: number, paymentMethod?: PaymentMethod, notes?: string) => Promise<import('../types').DurablePaymentReceipt | undefined>;
  deletePurchaseInvoice: (id: string) => boolean;
  addSalesReturn: (
    r: Omit<SalesReturn, "id" | "createdAt" | "returnNumber">
  ) => SalesReturn;
  addPurchaseReturn: (
    r: Omit<PurchaseReturn, "id" | "createdAt" | "returnNumber">
  ) => PurchaseReturn;
  addSalesReturnAwait: (r: Omit<SalesReturn, "id" | "createdAt" | "returnNumber">) => Promise<SalesReturn>;
  addPurchaseReturnAwait: (r: Omit<PurchaseReturn, "id" | "createdAt" | "returnNumber">) => Promise<PurchaseReturn>;
  addCashEntry: (entry: Omit<CashEntry, "id"> & { id?: string }) => CashEntry;
  addCashEntryAwait: (entry: Parameters<InvoicingContextValue["addCashEntry"]>[0]) => Promise<CashEntry>;
  currentCashBalance: () => number;
}

export const InvoicingContext = createContext<InvoicingContextValue | null>(null);

export function useInvoicing(): InvoicingContextValue {
  const ctx = useContext(InvoicingContext);
  if (!ctx) throw new Error("useInvoicing must be used within AppProvider");
  return ctx;
}
