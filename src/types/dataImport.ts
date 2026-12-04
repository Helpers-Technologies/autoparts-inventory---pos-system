export type ImportMode = "daily" | "migration";
export type ImportKind = "products" | "customers" | "suppliers" | "stock" | "dues" | "cash";
export type ImportFile = { name: string; bytes: Uint8Array };
export type ImportMapping = { sheetId: string; kind: ImportKind; columns: Record<string, number> };
export type ImportSheet = {
  id: string;
  name: string;
  headers: string[];
  count: number;
  sample: { number: number; cells: string[] }[];
  suggestedKind?: ImportKind;
};
export type ImportIssue = { sheet: string; row: number; code: string };
export type ImportSummary = {
  currency: string;
  date: string;
  counts: Record<string, number>;
  updatedCounts?: Record<string, number>;
  cash: number;
  branches: { branchId: string; name: string; stockLines: number; stockValue?: string; cash: number; customers: number; suppliers: number }[];
  branchStock?: {
    branchId: string; code: string; quantity: number; looseQuantity: number; baseUnits: number; openingUnitCost: number;
    sources?: { label: string; baseUnits: number }[];
  }[];
  zeroCostStock?: { branchId: string; code: string; baseUnits: number }[];
  stock: { code: string; quantity: number; looseQuantity?: number; baseUnits: number }[];
};
export type ImportReceipt = {
  id: string;
  fingerprint: string;
  mode: ImportMode;
  summary: ImportSummary;
  skipped: number;
  backupName: string;
  committedAt: string;
};
export type DiscoveredSahlFile = {
  name: string;
  path: string;
  size: number;
  modifiedAt: string;
};
export type SahlDetectionInfo = {
  detected: boolean;
  optionsIniFound: boolean;
  optionsIniPath: string | null;
  host: string;
  port: number;
  user: string;
  database: string;
  mysqlReachable: boolean;
  directConnectionAvailable?: boolean;
  canSaveDirectConnection?: boolean;
  branches: { id: string; name: string; isMain?: boolean }[];
};
export type SahlMysqlDiagnostics = {
  storeNames: string[];
  defaultStoreName: string;
  counts: Record<ImportKind, number>;
  skippedDeadItems: number;
  skippedDeadAccounts: number;
  skippedHeaderAccounts?: number;
  unclassifiedAccounts: number;
  negativeStockRows: number;
  excludedSensitiveTables: string[];
};
export type SahlMysqlReadCommand = ({
  connection: "automatic";
} | {
  connection?: "manual";
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  rememberConnection?: boolean;
}) & {
  includeInactive?: boolean;
  includeOpeningBalances?: boolean;
  purpose?: "catalog-reconciliation";
};
export type SahlCatalogStatus = "new" | "unchanged" | "changed" | "conflict";
export type SahlCatalogReview = {
  counts: Record<SahlCatalogStatus, number>;
  rows: {
    key?: string;
    kind: "products" | "customers" | "suppliers";
    sheet: string;
    row: number;
    code: string;
    externalId: string;
    name: string;
    destinationId?: string;
    status: SahlCatalogStatus;
    reason?: string;
    changes: { field: string; before: string | number; after: string | number }[];
  }[];
};
export type StagingRow = {
  number: number;
  cells: string[];
  numericColumns?: number[];
};
export type StagingQuickFixAction =
  | "convert_numeric_ids_to_text"
  | "generate_missing_codes"
  | "zero_negative_stock"
  | "remove_duplicate_rows"
  | "remove_error_rows";
export type StagingEditOperation =
  | { type: "updateCell"; sheetId: string; rowNumber: number; colIndex: number; value: string }
  | { type: "deleteRow"; sheetId: string; rowNumber: number }
  | { type: "quickFix"; action: StagingQuickFixAction; sheetId?: string };

type Reply<T> = Promise<({ ok: true } & T) | { ok: false; error: string }>;
export interface DataImportApi {
  read(
    files: ImportFile[],
    source?: "sahl",
    options?: { extractDues?: boolean },
  ): Reply<{
    inputId: string;
    sheets: ImportSheet[];
    suggestedBranchMapping?: Record<string, string>;
    branches?: { id: string; name: string; isMain?: boolean }[];
    reports?: {
      accounts: number;
      stockWithoutCodes: number;
      unclassifiedAccounts: number;
      products?: number;
      stock?: number;
      cash?: number;
      dues?: number;
    };
  }>;
  preview(command: {
    inputId: string;
    mode: ImportMode;
    date: string;
    mappings: ImportMapping[];
    branchMapping: Record<string, string>;
    mergeSahlOpeningStock?: boolean;
    selectedUpdateKeys?: string[];
  }): Reply<{
    previewId: string;
    fingerprint: string;
    summary: ImportSummary;
    errors: ImportIssue[];
    branchLabels: string[];
    branches: { id: string; name: string }[];
  }>;
  commit(command: { previewId: string; fingerprint: string; confirmSkipped?: boolean; failureStage?: string }): Reply<{
    receipt: ImportReceipt;
    replayed?: boolean;
  }>;
  status(id: string): Reply<{ receipt: ImportReceipt | null }>;
  archive(): Promise<Partial<Record<"openingBalances" | "openingSettlements" | "importReceipts", unknown[]>>>;
  sahlDetect?(): Reply<SahlDetectionInfo>;
  sahlProvisionReadAccount?(credentials: { user: string; password: string }): Reply<{ reused: boolean }>;
  sahlFindExports?(): Reply<{ files: DiscoveredSahlFile[] }>;
  sahlLoadDiscovered?(command: { paths: string[]; extractDues?: boolean }): Reply<{
    inputId: string;
    sheets: ImportSheet[];
    suggestedBranchMapping?: Record<string, string>;
    branches?: { id: string; name: string; isMain?: boolean }[];
    fileNames: string[];
    reports?: {
      accounts: number;
      stockWithoutCodes: number;
      unclassifiedAccounts: number;
      products?: number;
      stock?: number;
      cash?: number;
      dues?: number;
    };
  }>;
  sahlMysqlRead?(command: SahlMysqlReadCommand): Reply<{
    inputId: string;
    sheets: ImportSheet[];
    suggestedMappings: ImportMapping[];
    suggestedBranchMapping: Record<string, string>;
    branches: { id: string; name: string; isMain?: boolean }[];
    diagnostics: SahlMysqlDiagnostics;
    serverVersion: string;
    database: string;
    directConnectionSaved?: boolean;
    catalogReview?: SahlCatalogReview;
  }>;
  getSheetRows?(command: {
    inputId: string;
    sheetId: string;
    offset?: number;
    limit?: number;
    onlyErrorRows?: boolean;
  }): Reply<{
    sheetId: string;
    name: string;
    headers: string[];
    totalRows: number;
    filteredTotal: number;
    offset: number;
    limit: number;
    rows: StagingRow[];
  }>;
  editRows?(command: {
    inputId: string;
    operations: StagingEditOperation[];
    mappings?: ImportMapping[];
  }): Reply<{
    modifiedCount: number;
    deletedCount: number;
    sheets: ImportSheet[];
  }>;
}
export type OpeningPartyType = "customers" | "suppliers";
export type OpeningBalance = {
  id: string; partyType: OpeningPartyType; partyId: string; branchId: string; branchName: string;
  partyName: string; amount: number; remaining: number; date: string;
};
export type OpeningSettlement = {
  id: string; balanceId: string; amount: number; signedAmount: number; remaining: number; date: string;
};
export interface OpeningBalancesApi {
  list(filter?: { partyType?: OpeningPartyType; partyId?: string }): Reply<{ balances: OpeningBalance[]; settlements: OpeningSettlement[] }>;
  settle(command: { balanceId: string; operationId: string; amount: number; method: "cash" | "card" | "vodafone" | "instapay" }):
    Reply<{ settlement: OpeningSettlement; revision: number; replayed?: boolean }>;
}
