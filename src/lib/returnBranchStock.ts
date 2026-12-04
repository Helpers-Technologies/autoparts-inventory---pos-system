import type { Branch, BranchStock } from '../types';
import {changeBranchLines} from '@partflow/inventory-units';
import type { InventoryUnitConversion } from '../types';

/** Reverse the source allocation, never infer it from the current main-branch surplus. */
export function returnBranchStocks(rows: BranchStock[], branches: Branch[], sourceBranchId: string | undefined, deltas: Array<{ productId: string; quantity: number; isRetailUnit?:boolean; unitConversion?: InventoryUnitConversion }>,products?:Array<{id:string;piecesPerUnit?:number}>): BranchStock[] {
  // Legacy single-branch data has one possible allocation. Multi-branch history
  // without provenance requires operator resolution rather than a guessed main.
  const branchId = sourceBranchId ?? (branches.length === 1 ? branches[0]?.id : undefined);
  if (!branchId || !branches.some(branch => branch.id === branchId)) throw new Error('return_branch_unresolved: حدد فرع الفاتورة الأصلية قبل إرجاع المخزون');
  // Deleted legacy products have no inventory row to restore; retain the
  // established financial-return behavior without inventing an allocation.
  if(products)return changeBranchLines(rows,branchId,deltas.filter(l=>products.some(p=>p.id===l.productId)),products,1).map(row=>row.branchId===branchId&&deltas.some(l=>l.productId===row.productId)?{...row,updatedAt:new Date().toISOString()}:row);
  const next = rows.map(row => ({ ...row }));
  for (const delta of deltas) {
    if (!Number.isFinite(delta.quantity)) throw new Error('invalid_return_branch_quantity');
    const index = next.findIndex(row => row.branchId === branchId && row.productId === delta.productId);
    const previous = index >= 0 ? next[index]!.quantity : 0;
    const quantity = previous + delta.quantity;
    if (quantity < 0) throw new Error('insufficient_return_branch_stock: رصيد فرع الفاتورة غير كافٍ للإرجاع');
    const row = { branchId, productId: delta.productId, quantity, updatedAt: new Date().toISOString() };
    if (index >= 0) next[index] = { ...next[index]!, ...row }; else next.push(row);
  }
  return next;
}
