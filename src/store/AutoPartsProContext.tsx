import { assertMoney } from "../lib/moneySafety";
import {captureLineUnit, changeBranchLines, lineBaseUnits, stockBaseUnits} from '@partflow/inventory-units';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  Branch,
  BranchCreationResult,
  BranchStock,
  CustomerVehicle,
  InventoryUnitConversion,
  PriceTier,
  Product,
  ProductFitment,
  StockTransfer,
  VehicleMake,
  VehicleModel,
  WarrantyClaim,
} from "../types";
import { adoptCommittedStorageRows, lsGet, lsSetBatch, withPendingPersistenceCollections } from "../lib/storage";
import { uid } from "../lib/utils";
import { useAuth } from "./AuthContext";
import { useCatalog } from "./CatalogContext";
import { useAuditLog } from "./AuditLogContext";
import { registerAuxiliaryPersistenceOwner } from "./persistenceBoundaries";
import { phase9Mark } from "../lib/phase9Profile";

export const MAIN_BRANCH_ID = "branch_main";

export const DEFAULT_BRANCHES: Branch[] = [
  {
    id: MAIN_BRANCH_ID,
    code: "MAIN",
    name: "الفرع الرئيسي",
    isMain: true,
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

export const DEFAULT_PRICE_TIERS: PriceTier[] = [
  { id: "tier_wholesale", name: "جملة", basis: "wholesale", adjustmentPct: 0, minMarginPct: 8, isDefault: true, active: true, createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "tier_retail", name: "قطاعي", basis: "retail", adjustmentPct: 0, minMarginPct: 15, active: true, createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "tier_mechanic", name: "ميكانيكي / ورشة", basis: "retail", adjustmentPct: -10, minMarginPct: 12, active: true, createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "tier_distributor", name: "موزع", basis: "wholesale", adjustmentPct: -5, minMarginPct: 6, active: true, createdAt: "2026-01-01T00:00:00.000Z" },
];

export function normalizeVin(value: string): string {
  return value.toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/g, "").slice(0, 17);
}

export function isValidVin(value: string): boolean {
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(normalizeVin(value));
}

const VIN_MAKE_PREFIXES: Array<[RegExp, string]> = [
  [/^(KMH|KMF)/, "Hyundai"],
  [/^(KNA|KND|KNE)/, "Kia"],
  [/^(LVV|LVT)/, "Chery"],
  [/^LSJ/, "MG"],
  [/^(L6T|LBE)/, "Geely"],
  [/^LGW/, "Haval"],
];

export function inferMakeNameFromVin(value: string): string | undefined {
  const vin = normalizeVin(value);
  return VIN_MAKE_PREFIXES.find(([pattern]) => pattern.test(vin))?.[1];
}

export function calculateTierPrice(product: Product, tier?: PriceTier): number {
  if (!tier) return product.wholesalePrice;
  const basis = tier.basis === "cost"
    ? product.purchasePrice
    : tier.basis === "retail"
      ? product.retailPrice
      : product.wholesalePrice;
  const adjusted = basis * (1 + tier.adjustmentPct / 100);
  const floor = product.purchasePrice * (1 + Math.max(0, tier.minMarginPct) / 100);
  return Math.round(Math.max(adjusted, floor) * 100) / 100;
}

export type FitmentStatus = "compatible" | "incompatible" | "unknown";

export function productVehicleFitmentStatus(
  productId: string,
  vehicle: CustomerVehicle | undefined,
  fitments: ProductFitment[],
): FitmentStatus {
  if (!vehicle) return "unknown";
  const links = fitments.filter((fitment) => fitment.productId === productId);
  if (links.length === 0) return "unknown";
  const matches = links.some((fitment) => {
    if (fitment.makeId !== vehicle.makeId) return false;
    if (fitment.modelId && fitment.modelId !== vehicle.modelId) return false;
    if (fitment.generationId && vehicle.generationId && fitment.generationId !== vehicle.generationId) return false;
    if (fitment.engineId && vehicle.engineId && fitment.engineId !== vehicle.engineId) return false;
    if (vehicle.year && fitment.yearFrom && vehicle.year < fitment.yearFrom) return false;
    if (vehicle.year && fitment.yearTo && vehicle.year > fitment.yearTo) return false;
    return true;
  });
  return matches ? "compatible" : "incompatible";
}

export function vehicleDisplayName(
  vehicle: CustomerVehicle,
  makes: VehicleMake[],
  models: VehicleModel[],
): string {
  const make = makes.find((item) => item.id === vehicle.makeId)?.name ?? "سيارة";
  const model = models.find((item) => item.id === vehicle.modelId)?.name;
  return [make, model, vehicle.year, vehicle.plateNumber].filter(Boolean).join(" · ");
}

function initialBranchStocks(products: Product[]): BranchStock[] {
  const updatedAt = new Date().toISOString();
  return products.map((product) => ({
    branchId: MAIN_BRANCH_ID,
    productId: product.id,
    quantity: product.quantity,
    ...(product.piecesPerUnit?{looseQuantity:product.looseQuantity??0}:{}),
    updatedAt,
  }));
}

export function reconcileBranchStocks(
  current: BranchStock[] | unknown,
  products: Product[] | unknown,
  branches: Branch[] | unknown,
): BranchStock[] {
  // Persisted values cross a runtime boundary and older/restored databases can
  // contain a legacy scalar or object where an array is expected. Previously
  // that value reached `current.filter(...)` and crashed the entire app after
  // login. Rebuild an invalid allocation snapshot from authoritative product
  // quantities instead, preserving global inventory.
  const currentRows: BranchStock[] = Array.isArray(current) ? current : [];
  const productRows: Product[] = Array.isArray(products) ? products : [];
  const branchRows: Branch[] = Array.isArray(branches) ? branches : [];
  const productIds = new Set(productRows.map((product) => product.id));
  const branchIds = new Set(branchRows.map((branch) => branch.id));
  const mainId = branchRows.find((branch) => branch.isMain)?.id ?? branchRows[0]?.id ?? MAIN_BRANCH_ID;
  const now = new Date().toISOString();
  const next = currentRows
    .filter((row) => productIds.has(row.productId) && branchIds.has(row.branchId))
    .map((row) => ({ ...row, quantity: Math.max(0, Number(row.quantity) || 0) }));
  const byKey = new Map(next.map((row) => [`${row.branchId}:${row.productId}`, row]));
  const rowsByProduct = new Map<string, BranchStock[]>();
  for (const row of next) {
    const rows = rowsByProduct.get(row.productId);
    if (rows) rows.push(row);
    else rowsByProduct.set(row.productId, [row]);
  }

  for (const product of productRows) {
    const productRows = rowsByProduct.get(product.id) ?? [];
    if(product.piecesPerUnit){
      // Never infer missing historical piece allocations from today's global
      // catalog. Only new/unallocated products receive their initial allocation.
      if(!productRows.length)next.push({branchId:mainId,productId:product.id,quantity:product.quantity,looseQuantity:product.looseQuantity??0,updatedAt:now});
      continue;
    }
    const allocated = productRows.reduce((sum, row) => sum + row.quantity, 0);
    const diff = product.quantity - allocated;
    if (Math.abs(diff) < 0.000001) continue;
    const key = `${mainId}:${product.id}`;
    const main = byKey.get(key);
    if (diff > 0 && main) {
      main.quantity += diff;
      main.updatedAt = now;
    } else if (diff > 0) {
      const row = { branchId: mainId, productId: product.id, quantity: Math.max(0, diff), updatedAt: now };
      next.push(row);
      byKey.set(key, row);
      rowsByProduct.set(product.id, [...productRows, row]);
    } else {
      // A stock correction or a sale made outside a branch can reduce the global
      // quantity below the current allocations. Consume the main branch first,
      // then the remaining branches, while keeping every row non-negative.
      let excess = -diff;
      const orderedRows = [...productRows].sort((a, b) => Number(b.branchId === mainId) - Number(a.branchId === mainId));
      for (const row of orderedRows) {
        if (excess <= 0) break;
        const removed = Math.min(row.quantity, excess);
        row.quantity -= removed;
        row.updatedAt = now;
        excess -= removed;
      }
    }
  }
  return next;
}

type NewCustomerVehicle = Omit<CustomerVehicle, "id" | "createdAt" | "updatedAt">;
type NewWarrantyClaim = Omit<WarrantyClaim, "id" | "openedAt" | "updatedAt" | "status">;
type NewBranch = Omit<Branch, "id" | "code" | "createdAt" | "isMain">;
type NewPriceTier = Omit<PriceTier, "id" | "createdAt">;

export interface AutoPartsProContextValue {
  customerVehicles: CustomerVehicle[];
  warrantyClaims: WarrantyClaim[];
  branches: Branch[];
  branchStocks: BranchStock[];
  stockTransfers: StockTransfer[];
  priceTiers: PriceTier[];
  addCustomerVehicle: (input: NewCustomerVehicle) => CustomerVehicle;
  updateCustomerVehicle: (id: string, patch: Partial<CustomerVehicle>) => void;
  archiveCustomerVehicle: (id: string, archived: boolean) => void;
  addWarrantyClaim: (input: NewWarrantyClaim) => WarrantyClaim;
  updateWarrantyClaim: (id: string, patch: Partial<WarrantyClaim>) => void;
  addBranch: (input: NewBranch) => Promise<BranchCreationResult>;
  updateBranch: (id: string, patch: Partial<Branch>) => void;
  transferStock: (input: Omit<StockTransfer, "id" | "transferNumber" | "createdAt" | "status">) => StockTransfer | null;
  transferStockAwait: (input: Omit<StockTransfer, "id" | "transferNumber" | "createdAt" | "status">, operationId: string) => Promise<StockTransfer | null>;
  branchQuantity: (branchId: string, productId: string) => number;
  consumeBranchStock: (branchId: string, lines: Array<{ productId: string; quantity: number }>) => void;
  receivePurchaseStock: (branchId: string, lines: Array<{ productId: string; quantity: number; unitConversion?: InventoryUnitConversion }>) => void;
  addPriceTier: (input: NewPriceTier) => PriceTier;
  updatePriceTier: (id: string, patch: Partial<PriceTier>) => void;
  deletePriceTier: (id: string) => boolean;
  reloadProData: () => void;
}

export function branchStocksAfterSale(
  rows: BranchStock[],
  branchId: string,
  lines: Array<{ productId: string; quantity: number;isRetailUnit?:boolean; unitConversion?: InventoryUnitConversion }>,
  updatedAt = new Date().toISOString(),
  products:Array<{id:string;piecesPerUnit?:number}>=[],
): BranchStock[] {
  if(products.length)return changeBranchLines(rows,branchId,lines,products,-1).map(row=>row.branchId===branchId&&lines.some(l=>l.productId===row.productId)?{...row,updatedAt}:row);
  const soldByProduct = new Map<string, number>();
  for (const line of lines) {
    soldByProduct.set(
      line.productId,
      (soldByProduct.get(line.productId) ?? 0) + line.quantity,
    );
  }
  return rows.map((row) =>
    row.branchId === branchId && soldByProduct.has(row.productId)
      ? {
          ...row,
          quantity: Math.max(
            0,
            row.quantity - soldByProduct.get(row.productId)!,
          ),
          updatedAt,
        }
      : row,
  );
}

const AutoPartsProContext = createContext<AutoPartsProContextValue | null>(null);

export function AutoPartsProProvider({ children }: { children: ReactNode }) {
  const { auth, isDesktop, currentUser } = useAuth();
  const hasScopedStock = isDesktop && currentUser?.role !== "owner" && Boolean(currentUser?.branchId);
  const { products } = useCatalog();
  const { logAudit } = useAuditLog();
  const productsRef = useRef(products);
  const authenticatedIdentity = auth.isAuthenticated
    ? auth.userId ?? auth.username ?? "authenticated"
    : null;
  const [hydratedIdentity, setHydratedIdentity] = useState<string | null>(
    isDesktop ? null : "web",
  );
  const skipHydrationPersistenceRef = useRef<string | null>(null);
  const skipAuthoritativeSalePersistenceRef = useRef(false);
  const [customerVehicles, setCustomerVehicles] = useState<CustomerVehicle[]>(() => lsGet("customerVehicles", []));
  const [warrantyClaims, setWarrantyClaims] = useState<WarrantyClaim[]>(() => lsGet("warrantyClaims", []));
  const [branches, setBranches] = useState<Branch[]>(() => lsGet("branches", DEFAULT_BRANCHES));
  const [branchStocks, setBranchStocks] = useState<BranchStock[]>(() => (
    // An Electron renderer has no authenticated storage cache at mount time.
    // Keep this empty until reloadProData runs after login; otherwise the
    // runtime-generated starter IDs become real branch-stock rows.
    isDesktop ? [] : lsGet("branchStocks", initialBranchStocks(products))
  ));
  const branchStocksRef = useRef(branchStocks);
  useLayoutEffect(() => { branchStocksRef.current = branchStocks; }, [branchStocks]);
  const [stockTransfers, setStockTransfers] = useState<StockTransfer[]>(() => lsGet("stockTransfers", []));
  const [priceTiers, setPriceTiers] = useState<PriceTier[]>(() => lsGet("priceTiers", DEFAULT_PRICE_TIERS));
  const persistenceRef = useRef({ customerVehicles, warrantyClaims, branches, branchStocks, stockTransfers, priceTiers });
  useLayoutEffect(() => {
    persistenceRef.current = { customerVehicles, warrantyClaims, branches, branchStocks, stockTransfers, priceTiers };
  }, [customerVehicles, warrantyClaims, branches, branchStocks, stockTransfers, priceTiers]);
  useLayoutEffect(() => {
    if (isDesktop && (!authenticatedIdentity || hydratedIdentity !== authenticatedIdentity)) return;
    return registerAuxiliaryPersistenceOwner((state) => {
      const snapshot = persistenceRef.current;
      // A stocktake can update the catalog just before shutdown, before this
      // provider's reconciliation effect runs. Use the same live products that
      // the closing transaction writes, preserving existing correction rules.
      const currentProducts = Array.isArray(state.products) ? state.products as Product[] : productsRef.current;
      return hasScopedStock ? snapshot : { ...snapshot, branchStocks: reconcileBranchStocks(snapshot.branchStocks, currentProducts, snapshot.branches) };
    });
  }, [authenticatedIdentity, hydratedIdentity, isDesktop, hasScopedStock]);
  // Hard execution lock for transferStock — a double-click fires two calls
  // before React re-renders, so both would read the same stale `branchStocks`
  // availability snapshot and both could pass the check. The lock rejects the
  // second call outright, and only clears once branchStocks has actually
  // committed (see the effect below), so the next real transfer sees fresh data.
  const transferInFlightRef = useRef(false);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    transferInFlightRef.current = false;
  }, [branchStocks]);

  const reloadProData = useCallback(() => {
    const storedBranches = lsGet<Branch[]>("branches", DEFAULT_BRANCHES);
    setCustomerVehicles(lsGet("customerVehicles", []));
    setWarrantyClaims(lsGet("warrantyClaims", []));
    setBranches(storedBranches.length ? storedBranches : DEFAULT_BRANCHES);
    const storedBranchStocks = lsGet("branchStocks", initialBranchStocks(productsRef.current));
    branchStocksRef.current = storedBranchStocks;
    setBranchStocks(storedBranchStocks);
    setStockTransfers(lsGet("stockTransfers", []));
    setPriceTiers(lsGet("priceTiers", DEFAULT_PRICE_TIERS));
  }, []);

  const skipAuthoritativeSaleReconcileRef = useRef(false);
  const reloadCommittedBranchStocks = useCallback((event?: Event) => {
    // A sale owns branch stock only. Reloading every Pro collection here would
    // discard a transfer (or vehicle/branch edit) still awaiting its debounce.
    // The acknowledged main-process transaction is also the durable owner of
    // this change. Do not schedule the provider's legacy snapshot writer for
    // the same branch-stock mutation.
    skipAuthoritativeSalePersistenceRef.current = true;
    const patches = (event as CustomEvent<{ branchStockPatches?: BranchStock[] }> | undefined)
      ?.detail?.branchStockPatches;
    if (patches?.length) {
      skipAuthoritativeSaleReconcileRef.current = true;
      const byKey = new Map(patches.map((row) => [`${row.branchId}:${row.productId}`, row]));
      const current = branchStocksRef.current;
      const next = current.map((row) => byKey.get(`${row.branchId}:${row.productId}`) ?? row);
      const existingKeys = new Set(current.map(row => `${row.branchId}:${row.productId}`));
      next.push(...patches.filter(row => !existingKeys.has(`${row.branchId}:${row.productId}`)));
      adoptCommittedStorageRows({}, { branchStocks: next });
      // A second return can run before React commits this update. Its source
      // allocation must include the first reversal, including shutdown readers.
      branchStocksRef.current = next;
      persistenceRef.current = { ...persistenceRef.current, branchStocks: next };
      setBranchStocks(next);
      return;
    }
    const stored = lsGet<BranchStock[]>("branchStocks", []);
    adoptCommittedStorageRows({}, { branchStocks: stored });
    branchStocksRef.current = stored;
    setBranchStocks(stored);
  }, []);

  useEffect(() => {
    if (!authenticatedIdentity) {
      setHydratedIdentity(isDesktop ? null : "web");
      return;
    }
    skipHydrationPersistenceRef.current = authenticatedIdentity;
    reloadProData();
    setHydratedIdentity(authenticatedIdentity);
  }, [authenticatedIdentity, isDesktop, reloadProData]);

  useEffect(() => {
    if (isDesktop && (
      !authenticatedIdentity || hydratedIdentity !== authenticatedIdentity
    )) return;
    if (isDesktop && skipAuthoritativeSaleReconcileRef.current) {
      skipAuthoritativeSaleReconcileRef.current = false;
      return;
    }
    if (hasScopedStock) return;
    phase9Mark("branch-stock-reconcile-effect-start", {
      products: products.length,
      branches: branches.length,
      branchStocks: branchStocksRef.current.length,
    });
    setBranchStocks((current) => {
      const next = reconcileBranchStocks(current, products, branches);
      phase9Mark("branch-stock-reconcile-calculation-complete");
      const currentByKey = new Map(
        current.map((row) => [`${row.branchId}:${row.productId}`, `${row.quantity}:${row.looseQuantity??0}`]),
      );
      const unchanged = current.length === next.length && next.every(
        (row) => currentByKey.get(`${row.branchId}:${row.productId}`) === `${row.quantity}:${row.looseQuantity??0}`,
      );
      phase9Mark("branch-stock-reconcile-complete");
      return unchanged ? current : next;
    });
  }, [products, branches, authenticatedIdentity, hydratedIdentity, isDesktop, hasScopedStock]);

  useEffect(() => {
    if (isDesktop && (
      !authenticatedIdentity || hydratedIdentity !== authenticatedIdentity
    )) return;
    if (isDesktop && skipHydrationPersistenceRef.current === authenticatedIdentity) {
      skipHydrationPersistenceRef.current = null;
      return;
    }
    if (isDesktop && skipAuthoritativeSalePersistenceRef.current) {
      skipAuthoritativeSalePersistenceRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      lsSetBatch({ customerVehicles, warrantyClaims, branches, branchStocks: branchStocksRef.current, stockTransfers, priceTiers });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [auth.isAuthenticated, authenticatedIdentity, hydratedIdentity, isDesktop, customerVehicles, warrantyClaims, branches, branchStocks, stockTransfers, priceTiers]);

  useEffect(() => {
    window.addEventListener("autoparts:pro-data-restored", reloadProData);
    window.addEventListener("autoparts:sale-committed", reloadCommittedBranchStocks);
    window.addEventListener("autoparts:stock-committed", reloadCommittedBranchStocks);
    return () => {
      window.removeEventListener("autoparts:pro-data-restored", reloadProData);
      window.removeEventListener("autoparts:sale-committed", reloadCommittedBranchStocks);
      window.removeEventListener("autoparts:stock-committed", reloadCommittedBranchStocks);
    };
  }, [reloadProData, reloadCommittedBranchStocks]);

  const addCustomerVehicle = useCallback((input: NewCustomerVehicle) => {
    const now = new Date().toISOString();
    const item: CustomerVehicle = {
      ...input,
      vin: input.vin ? normalizeVin(input.vin) : undefined,
      plateNumber: input.plateNumber?.trim().toUpperCase() || undefined,
      id: uid("vehicle"),
      createdAt: now,
      updatedAt: now,
    };
    setCustomerVehicles((items) => [item, ...items]);
    return item;
  }, []);

  const updateCustomerVehicle = useCallback((id: string, patch: Partial<CustomerVehicle>) => {
    setCustomerVehicles((items) => items.map((item) => item.id === id ? {
      ...item,
      ...patch,
      vin: patch.vin === undefined ? item.vin : normalizeVin(patch.vin),
      updatedAt: new Date().toISOString(),
    } : item));
  }, []);

  const archiveCustomerVehicle = useCallback((id: string, archived: boolean) => {
    setCustomerVehicles((items) => items.map((item) => item.id === id ? { ...item, archived, updatedAt: new Date().toISOString() } : item));
  }, []);

  const addWarrantyClaim = useCallback((input: NewWarrantyClaim) => {
    assertMoney(input);
    const now = new Date().toISOString();
    const item: WarrantyClaim = { ...input, id: uid("claim"), status: "open", openedAt: now, updatedAt: now };
    setWarrantyClaims((items) => [item, ...items]);
    return item;
  }, []);

  const updateWarrantyClaim = useCallback((id: string, patch: Partial<WarrantyClaim>) => {
    assertMoney(patch);
    setWarrantyClaims((items) => items.map((item) => item.id === id ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item));
  }, []);

  const addBranch = useCallback(async (input: NewBranch): Promise<BranchCreationResult> => {
    const api = window.desktopAPI?.branchLicensing;
    if (!api) return { ok: false, error: "desktop_required" };
    try {
      const result = await api.createBranch({
        name: input.name,
        address: input.address,
        phone: input.phone,
      });
      if (!result.ok || !result.branch) return result;
      setBranches((items) => items.some((item) => item.id === result.branch!.id)
        ? items
        : [...items, result.branch!]);
      logAudit?.("branch_created", result.branch.name, `كود الفرع: ${result.branch.code}`);
      return result;
    } catch {
      return { ok: false, error: "desktop_required" };
    }
  }, [logAudit]);

  const updateBranch = useCallback((id: string, patch: Partial<Branch>) => {
    setBranches((items) => items.map((item) => {
      if (item.id === id) {
        logAudit?.("branch_updated", patch.name || item.name, "تعديل بيانات فرع");
        return { ...item, ...patch, isMain: item.isMain };
      }
      return item;
    }));
  }, [logAudit]);

  const branchStockQuantityByKey = useMemo(
    () => new Map(branchStocks.map((row) => [`${row.branchId}:${row.productId}`, row.quantity+(row.looseQuantity??0)/(products.find(p=>p.id===row.productId)?.piecesPerUnit||1)])),
    [branchStocks,products],
  );
  const branchQuantity = useCallback((branchId: string, productId: string) => (
    branchStockQuantityByKey.get(`${branchId}:${productId}`) ?? 0
  ), [branchStockQuantityByKey]);

  const transferStock = useCallback((input: Omit<StockTransfer, "id" | "transferNumber" | "createdAt" | "status">) => {
    if (transferInFlightRef.current) return null;
    if (input.fromBranchId === input.toBranchId || input.quantity <= 0) return null;
    const product=productsRef.current.find(p=>p.id===input.productId);
    const source=branchStocksRef.current.find(row=>row.branchId===input.fromBranchId&&row.productId===input.productId);
    if(!product||!source)return null;
    const selected = captureLineUnit(product, input);
    if (stockBaseUnits(product, source) < lineBaseUnits(product, { ...input, ...selected })) return null;
    transferInFlightRef.current = true;
    const now = new Date().toISOString();
    const item: StockTransfer = {
      ...input,
      ...selected,
      id: uid("transfer"),
      transferNumber: `TR-${String(stockTransfers.length + 1).padStart(5, "0")}`,
      status: "completed",
      createdAt: now,
    };
    const fromRows=changeBranchLines(branchStocksRef.current,input.fromBranchId,[item],productsRef.current,-1);
    const next=changeBranchLines(fromRows,input.toBranchId,[item],productsRef.current,1);
    branchStocksRef.current=next;
    setBranchStocks(next.map(row=>row.productId===input.productId?[input.fromBranchId,input.toBranchId].includes(row.branchId)?{...row,updatedAt:now}:row:row));
    setStockTransfers((items) => [item, ...items]);
    logAudit?.("stock_transfer_created", input.productName, `تحويل مخزون: ${input.quantity} وحدة`);
    return item;
  }, [branchStocks, stockTransfers.length, logAudit]);

  const transferStockAwait = useCallback<AutoPartsProContextValue["transferStockAwait"]>(async (input, operationId) => {
    if (!window.desktopAPI) return transferStock(input);
    const execute = window.desktopAPI.inventory?.transfer;
    if (!execute || transferInFlightRef.current) throw new Error("تعذّر بدء التحويل");
    transferInFlightRef.current = true;
    try {
      return await withPendingPersistenceCollections(["branchStocks", "stockTransfers", "stockMovements", "auditLogs"], async () => {
        const result = await execute({ ...input, operationId }).catch(() => execute({ ...input, operationId }));
        if (!result.ok || !result.transfer || !result.branchStocks) {
          if (result.error === "stock_transfer_conflict") throw new Error("تغيّرت بيانات طلب التحويل المعلّق");
          if (result.error === "branch_access_denied") throw new Error("لا تملك صلاحية التحويل بين هذين الفرعين");
          return null;
        }
        adoptCommittedStorageRows(result.committedRows ?? {}, { branchStocks: result.branchStocks });
        const transfers = lsGet<StockTransfer[]>("stockTransfers", []);
        branchStocksRef.current = result.branchStocks;
        persistenceRef.current = { ...persistenceRef.current, branchStocks: result.branchStocks, stockTransfers: transfers };
        setBranchStocks(result.branchStocks);
        setStockTransfers(transfers);
        window.dispatchEvent(new Event("partflow:transfer-committed"));
        if (result.revision !== undefined && !await window.desktopAPI?.storage.adoptFinancialRevision?.(result.revision)) {
          throw new Error("أعد التحقق من التحويل المعلّق");
        }
        return result.transfer;
      });
    } finally {
      transferInFlightRef.current = false;
    }
  }, [transferStock]);

  const consumeBranchStock = useCallback((branchId: string, lines: Array<{ productId: string; quantity: number }>) => {
    setBranchStocks((rows) => branchStocksAfterSale(rows, branchId, lines,undefined,productsRef.current));
  }, []);

  // Routes incoming purchase-invoice stock to the branch that actually
  // received it, instead of leaving it for reconcileBranchStocks' generic
  // diff-reconciliation to silently dump onto the main branch.
  const receivePurchaseStock = useCallback((branchId: string, lines: Array<{ productId: string; quantity: number; unitConversion?: InventoryUnitConversion }>) => {
    if (lines.some(line => line.unitConversion)) {
      setBranchStocks(rows => changeBranchLines(rows, branchId, lines, productsRef.current, 1));
      return;
    }
    const receivedByProduct = new Map<string, number>();
    for (const line of lines) receivedByProduct.set(line.productId, (receivedByProduct.get(line.productId) ?? 0) + line.quantity);
    const now = new Date().toISOString();
    setBranchStocks((rows) => {
      const map = new Map(rows.map((row) => [`${row.branchId}:${row.productId}`, { ...row }]));
      for (const [productId, quantity] of receivedByProduct) {
        const key = `${branchId}:${productId}`;
        const existing = map.get(key) ?? { branchId, productId, quantity: 0, updatedAt: now };
        existing.quantity += quantity;
        existing.updatedAt = now;
        map.set(key, existing);
      }
      return [...map.values()];
    });
  }, []);

  const addPriceTier = useCallback((input: NewPriceTier) => {
    assertMoney(input);
    const item: PriceTier = { ...input, id: uid("tier"), createdAt: new Date().toISOString() };
    setPriceTiers((items) => [...items, item]);
    return item;
  }, []);

  const updatePriceTier = useCallback((id: string, patch: Partial<PriceTier>) => {
    assertMoney(patch);
    setPriceTiers((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  }, []);

  const deletePriceTier = useCallback((id: string) => {
    const target = priceTiers.find((item) => item.id === id);
    if (!target) return false;
    if (priceTiers.length <= 1) return false;
    setPriceTiers((items) => {
      const nextItems = items.filter((item) => item.id !== id);
      if (target.isDefault && nextItems.length > 0) {
        nextItems[0] = { ...nextItems[0], isDefault: true };
      }
      return nextItems;
    });
    return true;
  }, [priceTiers]);

  const value = useMemo<AutoPartsProContextValue>(() => ({
    customerVehicles, warrantyClaims, branches, branchStocks, stockTransfers, priceTiers,
    addCustomerVehicle, updateCustomerVehicle, archiveCustomerVehicle,
    addWarrantyClaim, updateWarrantyClaim, addBranch, updateBranch, transferStock, transferStockAwait,
    branchQuantity, consumeBranchStock, receivePurchaseStock, addPriceTier, updatePriceTier, deletePriceTier, reloadProData,
  }), [customerVehicles, warrantyClaims, branches, branchStocks, stockTransfers, priceTiers, addCustomerVehicle, updateCustomerVehicle, archiveCustomerVehicle, addWarrantyClaim, updateWarrantyClaim, addBranch, updateBranch, transferStock, transferStockAwait, branchQuantity, consumeBranchStock, receivePurchaseStock, addPriceTier, updatePriceTier, deletePriceTier, reloadProData]);

  return <AutoPartsProContext.Provider value={value}>{children}</AutoPartsProContext.Provider>;
}

export function useAutoPartsPro(): AutoPartsProContextValue {
  const value = useContext(AutoPartsProContext);
  if (!value) throw new Error("useAutoPartsPro must be used within AutoPartsProProvider");
  return value;
}

export function useOptionalAutoPartsPro(): AutoPartsProContextValue | null {
  return useContext(AutoPartsProContext);
}
