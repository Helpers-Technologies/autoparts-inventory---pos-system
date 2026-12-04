export type InventoryUnitConversion = { unitId: string; baseQuantity: number };
export type AdditionalInventoryUnit = { id: string; name: string; baseQuantity: number };
type UnitLine = { quantity: number; isRetailUnit?: boolean; unitConversion?: InventoryUnitConversion };
type ProductUnitCatalog = { piecesPerUnit?: number; unit?: string; retailUnit?: string; additionalUnits?: AdditionalInventoryUnit[] };
export function assertAdditionalInventoryUnits(product: ProductUnitCatalog, previous?: ProductUnitCatalog): void;

export function captureLineUnit(product: ProductUnitCatalog, line: UnitLine): { unit?: string; unitConversion?: InventoryUnitConversion };
export function lineUnitBaseQuantity(product: {piecesPerUnit?:number}, line: UnitLine): number;

type ProductUnits = {quantity:number;looseQuantity?:number;piecesPerUnit?:number;purchasePrice:number;avgCost?:number;wholesalePrice:number;retailPrice:number};
export function pieceCount(product: {piecesPerUnit?:number}, required?:boolean):number;
export function saleLineCost(product: Pick<ProductUnits,'piecesPerUnit'|'avgCost'|'purchasePrice'>,line:UnitLine & {costPrice?:number}):number;
export function editedSaleLineCost(product: Pick<ProductUnits,'piecesPerUnit'|'avgCost'|'purchasePrice'>,line:UnitLine & {costPrice?:number},previous?:UnitLine & {costPrice?:number}):number;
export function stockBaseUnits(product:{piecesPerUnit?:number;quantity?:number;looseQuantity?:number},stock?:{quantity:number;looseQuantity?:number}):number;
export function lineBaseUnits(product:{piecesPerUnit?:number},line:UnitLine):number;
export function changeStockBaseUnits<T extends {quantity:number;looseQuantity?:number}>(product:{piecesPerUnit?:number},stock:T,delta:number):T;
export function changeBranchLines<T extends {branchId:string;productId:string;quantity:number;looseQuantity?:number}>(rows:T[],branchId:string,lines:Array<UnitLine & {productId:string}>,products:Array<{id:string;piecesPerUnit?:number}>,direction?:number):T[];
export function adjustmentBranches<T extends {branchId:string;productId:string;quantity:number;looseQuantity?:number}>(rows:T[],branches:Array<{id:string;isMain?:boolean}>,product:{id:string;quantity:number;looseQuantity?:number;piecesPerUnit?:number},previousProduct?:{quantity:number;looseQuantity?:number;piecesPerUnit?:number}):T[];
export function receivePurchaseLines<T extends ProductUnits>(product: T, lines: Array<UnitLine & {price:number;subtotal:number}>): { product: T; receiptUnits: number };
export function inventoryValue(product:ProductUnits):{purchase:number;wholesale:number;retail:number};
export function stockAdjustment<T extends ProductUnits>(product:T,delta:number,looseDelta?:number):{product:T;quantity:number;looseDelta:number;piecesPerUnit?:number};

export interface WeightedAverageCostInput {
  currentQty: number;
  currentAvgCost: number;
  removeQty?: number;
  removeValue?: number;
  addQty?: number;
  addValue?: number;
}

export function weightedAverageCostDelta(input: WeightedAverageCostInput): number;

export function purchaseReturnValuation(
  product: Pick<ProductUnits, "quantity" | "looseQuantity" | "piecesPerUnit" | "avgCost" | "purchasePrice">,
  removedBaseUnits: number,
  supplierCredit: number,
): { avgCost: number; adjustment?: { inventoryCost: number; supplierCredit: number; difference: number } };
