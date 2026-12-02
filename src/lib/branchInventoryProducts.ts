import type { BranchStock, Product } from "../types";

export function branchInventoryProducts(products: Product[], stocks: BranchStock[], branchId?: string): Product[] {
  if (!branchId) return products;
  const branchStock = new Map(stocks.filter(row => row.branchId === branchId).map(row => [row.productId, row]));
  return products.map(product => {
    const row = branchStock.get(product.id);
    return { ...product, quantity: row?.quantity ?? 0, looseQuantity: row?.looseQuantity ?? 0 };
  });
}
