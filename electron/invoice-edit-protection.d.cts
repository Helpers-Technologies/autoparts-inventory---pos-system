import type { CashEntry, PurchaseInvoice, SalesInvoice, StockMovement } from "../src/types";
export type InvoiceEditLock = "return" | "payment" | "stock";
export function invoiceEditLock(
  invoice: SalesInvoice | PurchaseInvoice | undefined,
  returns: Array<{ originalInvoiceId: string }>,
  movements?: StockMovement[],
  kind?: "sale" | "purchase",
  cashEntries?: CashEntry[],
  oldestFirst?: boolean,
): InvoiceEditLock | undefined;
export function isOnlyInvoiceNotesPatch(invoice: SalesInvoice | PurchaseInvoice, patch: object): boolean;
