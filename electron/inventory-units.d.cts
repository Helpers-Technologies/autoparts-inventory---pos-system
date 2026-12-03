type ProductUnits = {quantity:number;looseQuantity?:number;piecesPerUnit?:number;purchasePrice:number;avgCost?:number;wholesalePrice:number;retailPrice:number};
export function pieceCount(product: {piecesPerUnit?:number}, required?:boolean):number;
export function saleLineCost(product: Pick<ProductUnits,'piecesPerUnit'|'avgCost'|'purchasePrice'>,line:{isRetailUnit?:boolean;quantity:number;costPrice?:number}):number;
export function editedSaleLineCost(product: Pick<ProductUnits,'piecesPerUnit'|'avgCost'|'purchasePrice'>,line:{isRetailUnit?:boolean;quantity:number;costPrice?:number},previous?:{isRetailUnit?:boolean;quantity:number;costPrice?:number}):number;
export function stockBaseUnits(product:{piecesPerUnit?:number;quantity?:number;looseQuantity?:number},stock?:{quantity:number;looseQuantity?:number}):number;
export function lineBaseUnits(product:{piecesPerUnit?:number},line:{quantity:number;isRetailUnit?:boolean}):number;
export function changeStockBaseUnits<T extends {quantity:number;looseQuantity?:number}>(product:{piecesPerUnit?:number},stock:T,delta:number):T;
export function changeBranchLines<T extends {branchId:string;productId:string;quantity:number;looseQuantity?:number}>(rows:T[],branchId:string,lines:Array<{productId:string;quantity:number;isRetailUnit?:boolean}>,products:Array<{id:string;piecesPerUnit?:number}>,direction?:number):T[];
export function adjustmentBranches<T extends {branchId:string;productId:string;quantity:number;looseQuantity?:number}>(rows:T[],branches:Array<{id:string;isMain?:boolean}>,product:{id:string;quantity:number;looseQuantity?:number;piecesPerUnit?:number},previousProduct?:{quantity:number;looseQuantity?:number;piecesPerUnit?:number}):T[];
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
