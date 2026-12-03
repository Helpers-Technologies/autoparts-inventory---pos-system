import { calculateSalesTotals } from "@partflow/sales-totals";
import type { SalesVatInput } from "../types";
import { financialErrorMessage } from "./moneySafety";

/** Calculate from entered decimal operands; never feed a binary subtotal back into money arithmetic. */
export function salesTotalsView(
  lines: ReadonlyArray<{ id?: string; quantity: number; price: number }>, discount = 0, shipping = 0, vat?: SalesVatInput,
) {
  try {
    return { ...calculateSalesTotals(lines, discount, shipping, vat), error: undefined };
  } catch (error) {
    return { gross: 0, itemsNet: 0, invoiceNet: 0, vat: undefined, error: financialErrorMessage(error) || "invalid_money" };
  }
}
