import type { CashEntry, CashierShift, PaymentMethod, SalesInvoice, SalesReturn } from "../types";
import { localISODate } from "./utils";
import { PAYMENT_METHOD_LABELS } from "./format";

export interface ShiftActivityInput {
  shift: CashierShift;
  salesInvoices: SalesInvoice[];
  cashEntries: CashEntry[];
  salesReturns: SalesReturn[];
}

/** Shared by the card totals and their drilldown, including legacy shift matching. */
export function selectShiftActivity({ shift, salesInvoices, cashEntries, salesReturns }: ShiftActivityInput) {
  const start = shift.openedAt;
  const end = shift.closedAt || new Date().toISOString();
  const shiftInvoices = salesInvoices.filter((inv) => {
    if (inv.cancelled) return false;
    if (inv.shiftId) return inv.shiftId === shift.id;
    return inv.createdByUserId === shift.cashierId && inv.createdAt >= start && inv.createdAt <= end;
  });
  const invoiceIdSet = new Set(shiftInvoices.map((inv) => inv.id));
  const shiftReturnIds = new Set(salesReturns.filter((ret) =>
    invoiceIdSet.has(ret.originalInvoiceId) && ret.createdAt >= start && ret.createdAt <= end,
  ).map((ret) => ret.id));
  const shiftEntries = cashEntries.filter((entry) => {
    if (entry.shiftId) return entry.shiftId === shift.id;
    return Boolean(entry.referenceId && (invoiceIdSet.has(entry.referenceId) || shiftReturnIds.has(entry.referenceId)));
  });
  const isSalesRefund = (entry: CashEntry) => entry.amount < 0 && entry.type === "adjustment" && Boolean(
    (entry.referenceId && (invoiceIdSet.has(entry.referenceId) || shiftReturnIds.has(entry.referenceId))) ||
    /مبيعات|فاتورة مبيعات/.test(entry.description),
  );
  return { shiftInvoices, shiftEntries, isSalesRefund };
}

export const isPhysicalCash = (entry: CashEntry) => !entry.paymentMethod || entry.paymentMethod === "cash";

export type ShiftCardKind = "opening" | "cashSales" | "additions" | "nonCash" | "credit" | "refunds" | "expenses";
export interface ShiftCardSelection {
  kind: ShiftCardKind;
  method?: PaymentMethod;
  title: string;
  explanation: string;
  total: number;
}

export interface ShiftActivityRow {
  id: string;
  date: string;
  businessDate: string;
  reference: string;
  description: string;
  party: string;
  method: PaymentMethod;
  type: string;
  amount: number;
  invoiceTotal?: number;
  received?: number;
  remaining?: number;
  notes?: string;
  lineCount?: number;
}

export function buildShiftCardRows(input: ShiftActivityInput, card: Pick<ShiftCardSelection, "kind" | "method">): ShiftActivityRow[] {
  const { shiftInvoices, shiftEntries, isSalesRefund } = selectShiftActivity(input);
  const { shift } = input;
  if (card.kind === "opening") return [{
    id: `opening-${shift.id}`, date: shift.openedAt, businessDate: localISODate(new Date(shift.openedAt)),
    reference: `وردية #${shift.shiftNumber}`, description: "الفكة المسجلة عند فتح الوردية",
    party: shift.cashierName, method: "cash", type: "رصيد افتتاحي", amount: shift.openingCash, notes: shift.note,
  }];
  if (card.kind === "credit") return shiftInvoices.filter((inv) => inv.paymentType === "account").map((inv) => ({
    id: inv.id, date: inv.createdAt, businessDate: inv.date, reference: inv.invoiceNumber,
    description: "المبلغ المتبقي على فاتورة آجلة", party: inv.customerName, method: "credit", type: "فاتورة آجلة",
    amount: inv.remaining, invoiceTotal: inv.total, received: inv.amountReceived, remaining: inv.remaining,
    notes: inv.notes, lineCount: inv.lines.length,
  }));
  const entries = shiftEntries.filter((entry) => {
    switch (card.kind) {
      case "cashSales": return isPhysicalCash(entry) && entry.type === "sales-receipt" && entry.amount > 0;
      case "additions": return isPhysicalCash(entry) && entry.type !== "sales-receipt" && entry.amount > 0;
      case "nonCash": return !isPhysicalCash(entry) && entry.paymentMethod !== "credit" && (entry.amount > 0 || isSalesRefund(entry)) && (!card.method || entry.paymentMethod === card.method);
      case "refunds": return isPhysicalCash(entry) && isSalesRefund(entry);
      case "expenses": return isPhysicalCash(entry) && entry.amount < 0 && !isSalesRefund(entry);
      default: return false;
    }
  });
  const invoicesById = new Map(input.salesInvoices.map((inv) => [inv.id, inv]));
  const returnsById = new Map(input.salesReturns.map((ret) => [ret.id, ret]));
  return entries.map((entry) => {
    const ret = entry.referenceId ? returnsById.get(entry.referenceId) : undefined;
    const invoice = invoicesById.get(ret?.originalInvoiceId ?? entry.referenceId ?? "");
    return {
      id: entry.id, date: entry.createdAt || entry.date, businessDate: entry.date,
      reference: ret?.returnNumber || invoice?.invoiceNumber || entry.referenceId || entry.id,
      description: entry.description, party: invoice?.customerName || ret?.customerName || "—",
      method: entry.paymentMethod ?? "cash",
      type: ret || isSalesRefund(entry) ? "مرتجع مبيعات" : entry.type === "sales-receipt" ? "تحصيل مبيعات" : entry.type === "manual-add" ? "إضافة يدوية" : entry.type === "manual-remove" ? "سحب نقدي" : entry.type === "purchase-payment" ? "سداد / مصروف" : "تسوية",
      amount: card.kind === "nonCash" ? entry.amount : Math.abs(entry.amount), invoiceTotal: invoice?.total, received: invoice?.amountReceived,
      remaining: invoice?.remaining, notes: invoice?.notes, lineCount: invoice?.lines.length,
    };
  });
}

export interface ShiftActivityFilters {
  query: string;
  dateFrom: string;
  dateTo: string;
  minAmount: string;
  maxAmount: string;
  method: string;
  type: string;
  party: string;
  sort: string;
}
export const EMPTY_SHIFT_FILTERS: ShiftActivityFilters = {
  query: "", dateFrom: "", dateTo: "", minAmount: "", maxAmount: "", method: "", type: "", party: "", sort: "date-desc",
};

const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("ar")
  .replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي")
  .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));

export function filterShiftCardRows(rows: ShiftActivityRow[], filters: ShiftActivityFilters): ShiftActivityRow[] {
  const terms = normalize(filters.query).trim().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    const haystack = normalize([row.reference, row.description, row.party, row.notes ?? "", row.type,
      PAYMENT_METHOD_LABELS[row.method] ?? row.method, row.amount.toFixed(2), row.businessDate].join(" "));
    return terms.every((term) => haystack.includes(term)) &&
      (!filters.dateFrom || row.businessDate >= filters.dateFrom) && (!filters.dateTo || row.businessDate <= filters.dateTo) &&
      (!filters.minAmount || row.amount >= Number(filters.minAmount)) && (!filters.maxAmount || row.amount <= Number(filters.maxAmount)) &&
      (!filters.method || row.method === filters.method) && (!filters.type || row.type === filters.type) && (!filters.party || row.party === filters.party);
  }).sort((a, b) => {
    let result: number;
    switch (filters.sort) {
      case "date-asc": result = Date.parse(a.date) - Date.parse(b.date); break;
      case "amount-desc": result = b.amount - a.amount; break;
      case "amount-asc": result = a.amount - b.amount; break;
      case "reference-asc": result = a.reference.localeCompare(b.reference, "ar", { numeric: true }); break;
      case "party-asc": result = a.party.localeCompare(b.party, "ar"); break;
      default: result = Date.parse(b.date) - Date.parse(a.date);
    }
    return result || a.id.localeCompare(b.id);
  });
}
