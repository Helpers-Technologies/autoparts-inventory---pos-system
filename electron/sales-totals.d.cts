import type { SalesVat, SalesVatInput } from "../src/types";

export function calculateSalesTotals(
  lines: ReadonlyArray<{ id?: string; quantity: number; price: number }>,
  discount?: number,
  shipping?: number,
  vat?: SalesVatInput,
): { gross: number; itemsNet: number; invoiceNet: number; vat?: SalesVat };

export function salesReturnVatAmounts(
  source: SalesVat["lines"][number],
  line: { quantity: number },
  quantity: number,
  returnedQuantity: number,
): { subtotal: number; vatAmount: number };
