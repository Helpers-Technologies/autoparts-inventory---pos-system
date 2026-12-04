import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Database, FileSpreadsheet, FolderOpen, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { Input, Select } from "../../components/ui/Input";
import { downloadCsv } from "../../lib/csvImport";
import { downloadXlsxFile } from "../../lib/xlsx";
import { todayISO } from "../../lib/utils";
import sahlLogo from "../../assets/sahl-logo.png";
import type {
  DataImportApi,
  DiscoveredSahlFile,
  ImportKind,
  ImportMapping,
  ImportMode,
  ImportReceipt,
  ImportSheet,
  SahlCatalogReview,
  SahlDetectionInfo,
  SahlMysqlDiagnostics,
} from "../../types/dataImport";
import { SahlCatalogReviewTable } from "./SahlCatalogReviewTable";
import { SahlStagingReviewTable } from "./SahlStagingReviewTable";

const legacyPendingKey = "partflow-data-import-pending";
const mapKey = "partflow-data-import-mappings";
const kinds: Record<ImportKind, string> = {
  products: "المنتجات", customers: "العملاء", suppliers: "الموردين",
  stock: "مخزون الفروع", dues: "الذمم الافتتاحية", cash: "الخزينة الافتتاحية",
};
const fields: Record<ImportKind, Record<string, string>> = {
  products: { code: "الكود", externalId: "المعرّف الخارجي", partNumber: "رقم القطعة", barcode: "الباركود", name: "الاسم", oemNumbers: "أرقام OEM",
    partBrand: "ماركة القطعة", category: "الفئة", unit: "الوحدة", rackLocation: "موقع الرف", warrantyMonths: "الضمان بالشهور",
    qualityGrade: "الجودة", condition: "الحالة", piecesPerUnit: "عدد القطع في العبوة", purchasePrice: "سعر الشراء",
    openingUnitCost: "متوسط التكلفة الافتتاحية للوحدة أو العبوة",
    wholesalePrice: "سعر الجملة", retailPrice: "سعر التجزئة", minStock: "أدنى مخزون", initialQuantity: "الكمية الأولية",
    sahlPrice3: "سعر سهل الثالث", sahlPrice4: "سعر سهل الرابع" },
  customers: { code: "الكود", externalId: "المعرّف الخارجي", name: "الاسم", phone: "الهاتف", address: "العنوان", notes: "ملاحظات" },
  suppliers: { code: "الكود", externalId: "المعرّف الخارجي", name: "الاسم", phone: "الهاتف", address: "العنوان", notes: "ملاحظات" },
  stock: { code: "الكود", externalId: "المعرّف الخارجي", branch: "الفرع", quantity: "العبوات أو الوحدات", looseQuantity: "قطع مفردة" },
  dues: { partyType: "نوع الطرف", code: "الكود", externalId: "المعرّف الخارجي", branch: "الفرع", amount: "المبلغ" },
  cash: { branch: "الفرع", amount: "المبلغ" },
};
const errors: Record<string, string> = {
  not_authorized: "الاستيراد يتطلب صلاحية المالك وتفعيل الميزة",
  import_read_timeout: "استغرقت قراءة الملف وقتًا طويلًا",
  import_invalid_file: "تعذّر قراءة الملف. راجع صيغة الملف ومحتواه",
  import_invalid_csv: "ملف CSV يحتوي على علامات اقتباس غير مكتملة أو غير صحيحة",
  import_invalid_mapping: "راجع ربط الأعمدة واختر عمودًا مستقلًا لكل حقل",
  import_invalid_plan: "راجع إعدادات الدفعة وتاريخ بداية الأرصدة إن كان مطلوبًا",
  import_destination_has_activity: "يتطلب ترحيل الأرصدة قاعدة جديدة قبل بدء المعاملات",
  import_preview_stale: "تغيّرت بيانات البرنامج بعد المعاينة. اعرض معاينة جديدة",
  import_preview_expired: "انتهت المعاينة. أعد اختيار الملف ومعاينته",
  import_formula_cell: "حوّل الصيغ إلى قيم ثابتة قبل الاستيراد",
  import_external_workbook_content: "احفظ نسخة Excel بقيم ثابتة واحذف الروابط الخارجية",
  import_too_many_rows: "الدفعة أكبر من 50,000 صف",
  import_files_too_large: "الدفعة أكبر من 25 ميغابايت",
  import_unresolved_rows: "راجع الصفوف المتعارضة وأعد المعاينة",
  import_empty: "لا توجد بيانات قابلة للنقل في المصدر المحدد",
  archived_destination: "السجل المطابق مؤرشف في PartFlow",
  sahl_mysql_catalog_schema_required: "حساب القراءة يحتاج الوصول إلى جدولَي الأصناف والحسابات في قاعدة سهل.",
  sahl_mysql_catalog_too_large: "أحد جداول سهل يتجاوز 50,000 صف. تعذّر إكمال المطابقة.",
  duplicate_identity: "الكود أو المعرّف الخارجي أو رقم القطعة أو الباركود أو الهاتف مكرر",
  conflicting_identifiers: "الكود والمعرّف الخارجي يشيران إلى سجلين مختلفين أو أحدهما غير موجود",
  identifier_requires_text: "احفظ الكود أو الباركود أو الهاتف كنص في Excel حتى تظل الأصفار البادئة محفوظة",
  invalid_number: "قيمة رقمية غير صالحة أو سالبة",
  missing_name: "الاسم مطلوب",
  missing_code: "الكود مطلوب",
  unmapped_branch: "اختر فرع PartFlow الموافق",
  unknown_opening_product: "كود الصنف غير موجود في دفعة الترحيل",
  unknown_opening_party: "كود العميل أو المورد غير موجود",
  duplicate_opening_balance: "يوجد أكثر من رصيد لنفس الكود والفرع",
  stock_merge_confirmation_required: "صنف موجود في أكثر من مخزن مربوط بنفس الفرع. وافق على جمع الكميات أو غيّر ربط المخازن.",
  daily_stock_requires_main_branch: "يلزم فرع رئيسي نشط لاستيراد الكمية الأولية",
  migration_stock_requires_stock_sheet: "ضع كميات الترحيل في ورقة مخزون الفروع",
  sahl_mysql_access_denied: "سهل رفض بيانات الاتصال. راجع حساب القراءة في إعدادات الدعم الفني.",
  sahl_mysql_profile_missing: "السحب المباشر يحتاج تجهيز حساب قراءة على الجهاز.",
  sahl_mysql_read_account_required: "السحب التلقائي يحتاج حساب MySQL محلي مخصص للقراءة بصلاحية SELECT.",
  sahl_mysql_profile_save_failed: "تعذّر حفظ اتصال سهل على الجهاز. تقدر تلغي اختيار حفظ الاتصال وتكمل السحب مرة واحدة.",
  sahl_read_account_local_required: "يتطلب إعداد حساب القراءة تثبيت سهل محليًا على هذا الجهاز.",
  sahl_read_account_schema_required: "لم يُعثر على جداول الأصناف المتوقعة في قاعدة سهل المكتشفة.",
  sahl_read_account_cleanup_failed: "تعذّر إتمام الإعداد أو حذف الحساب الذي أُنشئ. راجع حسابات MySQL مع مسؤول قاعدة البيانات.",
  sahl_mysql_unreachable: "تعذّر الوصول إلى خادم MySQL الخاص بسهل. تأكد من تشغيل خدمة MySQL_SAHL وصحة العنوان والمنفذ.",
  sahl_mysql_bad_database: "اسم قاعدة بيانات سهل غير موجود على الخادم (الافتراضي: sahl1).",
  sahl_mysql_invalid_config: "راجع إعدادات الاتصال (المضيف والمنفذ).",
  sahl_mysql_connection_failed: "تعذّر الاتصال بقاعدة بيانات سهل. راجع إعدادات الاتصال.",
  sahl_mysql_driver_missing: "مشغّل الاتصال بقاعدة MySQL غير مثبّت في هذه النسخة.",
};
const issueText = (code: string) => errors[code] ?? `تعذّر إتمام العملية (${code})`;
const norm = (value: string) => value.trim().normalize("NFKC").toLowerCase();
const csvText = (value: string) => /^[\s]*[=+\-@\t\r]/.test(value) ? "'" + value : value;
const mapSignature = (mode: ImportMode, name: string, headers: string[]) =>
  JSON.stringify([mode, norm(name), headers.map(norm)]);
const fieldsFor = (mode: ImportMode, kind: ImportKind) =>
  Object.entries(fields[kind]).filter(([field]) => mode === "migration" || field !== "openingUnitCost");
const templateHeaders = (mode: ImportMode, kind: ImportKind) =>
  fieldsFor(mode, kind).filter(([field]) => mode !== "migration" || field !== "initialQuantity").map(([, label]) => label);
type Success<T> = Extract<Awaited<T>, { ok: true }>;
type Step = "files" | "mapping" | "preview" | "review";
type MigrationSource = "files" | "sahl-database" | "sahl-excel" | "sahl-catalog";
const steps: { id: Step; label: string }[] = [
  { id: "files", label: "الملفات" },
  { id: "mapping", label: "ربط البيانات" },
  { id: "preview", label: "المعاينة" },
  { id: "review", label: "الاعتماد والنتيجة" },
];
const sahlSteps: { id: Step; label: string }[] = [
  { id: "files", label: "مصدر بيانات سهل" },
  { id: "preview", label: "مراجعة وتعديل النقل" },
  { id: "review", label: "الاعتماد والنتيجة" },
];
const countFormat = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 });
const quantityFormat = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 20 });
const stockValueDisplay = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 6 });
const stockValueCsv = new Intl.NumberFormat("en", { useGrouping: false, maximumFractionDigits: 6 });
const openingDateFormat = new Intl.DateTimeFormat("ar-EG", { dateStyle: "long", timeZone: "UTC" });
function formatOpeningDate(date: string) {
  const time = Date.parse(date);
  return Number.isFinite(time) ? openingDateFormat.format(time) : "";
}
const issueClass = "rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-sm text-amber-900 dark:text-amber-200";
const sectionHeading = "text-lg font-bold text-ink";

function catalogOnlyMappings(mappings: ImportMapping[]) {
  return mappings.filter(({ kind }) => ["products", "customers", "suppliers"].includes(kind)).map(mapping => ({
    ...mapping,
    columns: Object.fromEntries(Object.entries(mapping.columns).filter(([field]) =>
      field !== "openingUnitCost" && field !== "initialQuantity")),
  })).filter(mapping => Object.keys(mapping.columns).length > 0);
}

export function DataImportPanel({ mode = "daily", onDraftChange }: { mode?: ImportMode; onDraftChange?: (active: boolean) => void }) {
  const api = window.desktopAPI?.dataImport;
  const pendingKey = `${legacyPendingKey}-${mode}`;
  const recoveredLegacyId = useRef<string | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const [step, setStep] = useState<Step>("files");
  const [files, setFiles] = useState<File[]>([]);
  const [discardAction, setDiscardAction] = useState<(() => void)>();
  const [sourceSelected, setSourceSelected] = useState(false);
  const [migrationSource, setMigrationSource] = useState<MigrationSource>("files");
  const [skippedSheets, setSkippedSheets] = useState<string[]>([]);
  const [date, setDate] = useState(todayISO);
  const [template, setTemplate] = useState<ImportKind>("products");
  const [loaded, setLoaded] = useState<{
    inputId: string;
    sheets: ImportSheet[];
    reports?: {
      accounts: number;
      stockWithoutCodes: number;
      unclassifiedAccounts: number;
      products?: number;
      stock?: number;
      cash?: number;
      dues?: number;
    };
  }>();
  const [mysqlSourceDatabase, setMysqlSourceDatabase] = useState<string>();
  const [mysqlDiagnostics, setMysqlDiagnostics] = useState<SahlMysqlDiagnostics>();
  const [sahlDetection, setSahlDetection] = useState<SahlDetectionInfo>();
  const [mysqlHost, setMysqlHost] = useState("localhost");
  const [mysqlPort, setMysqlPort] = useState("3306");
  const [mysqlUser, setMysqlUser] = useState("root");
  const [mysqlPassword, setMysqlPassword] = useState("");
  const [mysqlDatabase, setMysqlDatabase] = useState("sahl1");
  const [catalogReview, setCatalogReview] = useState<SahlCatalogReview>();
  const [selectedCatalogUpdateKeys, setSelectedCatalogUpdateKeys] = useState<string[]>([]);
  const [mysqlIncludeOpening, setMysqlIncludeOpening] = useState(true);
  const [mysqlIncludeInactive, setMysqlIncludeInactive] = useState(false);
  const [mysqlRememberConnection, setMysqlRememberConnection] = useState(false);
  const [mysqlPullError, setMysqlPullError] = useState<{ connection: "automatic" | "manual"; message: string }>();
  const [readerProvisioned, setReaderProvisioned] = useState(false);
  const mysqlSupportDetails = useRef<HTMLDetailsElement>(null);
  const [excelExtractDues, setExcelExtractDues] = useState(true);
  const [discoveredFiles, setDiscoveredFiles] = useState<DiscoveredSahlFile[]>([]);
  const [selectedDiscoveredPaths, setSelectedDiscoveredPaths] = useState<string[]>([]);
  const [loadedDiscoveredNames, setLoadedDiscoveredNames] = useState<string[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [mappings, setMappings] = useState<ImportMapping[]>([]);
  const [branches, setBranches] = useState<Record<string, string>>({});
  const [mergeSahlOpeningStock, setMergeSahlOpeningStock] = useState(false);
  const [branchOptions, setBranchOptions] = useState<Pick<Success<ReturnType<DataImportApi["preview"]>>, "branches" | "branchLabels">>();
  const [preview, setPreview] = useState<Success<ReturnType<DataImportApi["preview"]>>>();
  const [receipt, setReceipt] = useState<ImportReceipt>();
  const [confirmSkipped, setConfirmSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [openingBalancesBlocked, setOpeningBalancesBlocked] = useState(false);
  const [mapSaved, setMapSaved] = useState(false);

  const fromSahl = mode === "migration" && migrationSource !== "files";
  const fromSahlCatalog = fromSahl && migrationSource === "sahl-catalog";
  const fromSahlDatabase = fromSahl && (migrationSource === "sahl-database" || fromSahlCatalog);
  const canProvisionSahlReader = Boolean(!fromSahlCatalog && api?.sahlProvisionReadAccount && sahlDetection?.optionsIniFound &&
    sahlDetection.mysqlReachable && sahlDetection.canSaveDirectConnection && !sahlDetection.directConnectionAvailable &&
    ["localhost", "127.0.0.1", "::1"].includes(sahlDetection.host.toLowerCase()));
  const fromSahlExcel = fromSahl && migrationSource === "sahl-excel";
  const loadedViaMysql = !!mysqlSourceDatabase;

  useEffect(() => { onDraftChange?.(files.length > 0 || loadedViaMysql || loadedDiscoveredNames.length > 0); }, [files.length, loadedViaMysql, loadedDiscoveredNames.length, onDraftChange]);

  useEffect(() => {
    if (moveFocus.current) {
      heading.current?.focus();
      moveFocus.current = false;
    }
  }, [step, sourceSelected]);

  const refreshDiscoveredExports = useCallback(async () => {
    if (!api?.sahlFindExports) return;
    try {
      const res = await api.sahlFindExports();
      if (!res.ok) return;
      setDiscoveredFiles(res.files);
      setSelectedDiscoveredPaths(res.files.map(f => f.path));
    } catch {
      // ignore discovery errors
    }
  }, [api]);

  function goTo(next: Step) {
    if (step === next) return;
    moveFocus.current = true;
    setStep(next);
  }

  useEffect(() => {
    const ownPending = localStorage.getItem(pendingKey);
    const pending = ownPending ?? localStorage.getItem(legacyPendingKey);
    if (!api || !pending) return;
    let active = true;
    void api.status?.(pending).then(result => {
      if (active && result.ok && result.receipt && (result.receipt.mode === mode || (ownPending && mode === "migration"))) {
        if (!ownPending) recoveredLegacyId.current = pending;
        setReceipt(result.receipt);
        setStep("review");
      }
    }).catch(() => { if (active) setError("تعذّر التحقق من الدفعة السابقة"); });
    return () => { active = false; };
  }, [api, mode, pendingKey]);

  function invalidatePreview() {
    setPreview(undefined);
    setConfirmSkipped(false);
    setError("");
  }

  function changeMapping(sheetId: string, kind: ImportKind, columns: Record<string, number>) {
    setMappings(current => [...current.filter(row => row.sheetId !== sheetId), { sheetId, kind, columns }]);
    setSkippedSheets(current => current.filter(id => id !== sheetId));
    setMapSaved(false);
    invalidatePreview();
  }

  function automaticColumns(kind: ImportKind, headers: string[], targetMode: ImportMode = mode) {
    return Object.fromEntries(fieldsFor(targetMode, kind).flatMap(([field, label]) => {
      const index = headers.findIndex(header => [norm(label), norm(field)].includes(norm(header)));
      return index < 0 ? [] : [[field, index]];
    }));
  }

  function resetBatch() {
    invalidatePreview();
    setOpeningBalancesBlocked(false);
    setLoaded(undefined);
    setMysqlSourceDatabase(undefined);
    setCatalogReview(undefined);
    setSelectedCatalogUpdateKeys([]);
    setLoadedDiscoveredNames([]);
    setMysqlDiagnostics(undefined);
    setMappings([]);
    setSkippedSheets([]);
    setBranchOptions(undefined);
    setMapSaved(false);
    setBranches({});
    setMergeSahlOpeningStock(false);
    goTo("files");
  }

  const runPreviewWith = useCallback(async (params: {
    inputId: string;
    effectiveMode: ImportMode;
    effectiveDate: string;
    effectiveMappings: ImportMapping[];
    effectiveBranches: Record<string, string>;
    mergeSahlOpeningStock?: boolean;
    selectedUpdateKeys?: string[];
    navigateToPreview?: boolean;
  }) => {
    if (!api) return;
    setError("");
    setOpeningBalancesBlocked(false);
    setBusy(true);
    setConfirmSkipped(false);
    try {
      const result = await api.preview({
        inputId: params.inputId,
        mode: params.effectiveMode,
        date: params.effectiveDate,
        mappings: params.effectiveMappings,
        branchMapping: params.effectiveBranches,
        ...(params.mergeSahlOpeningStock ? { mergeSahlOpeningStock: true } : {}),
        ...(params.selectedUpdateKeys?.length ? { selectedUpdateKeys: params.selectedUpdateKeys } : {}),
      });
      if (!result.ok) {
        setPreview(undefined);
        setOpeningBalancesBlocked(result.error === "import_destination_has_activity");
        setError(issueText(result.error));
        return;
      }
      setBranchOptions({ branches: result.branches, branchLabels: result.branchLabels });
      if (result.branchLabels.some(label => !params.effectiveBranches[label])) {
        setPreview(undefined);
        goTo("mapping");
        setError("اختار فرع PartFlow لكل مخزن قبل المعاينة.");
        return;
      }
      setPreview(result);
      if (params.navigateToPreview) goTo("preview");
    } catch {
      setError("تعذّرت معاينة الدفعة");
    } finally {
      setBusy(false);
    }
  }, [api]);

  async function loadFiles(chosenFiles: File[]) {
    if (!api) return;
    resetBatch();
    setFiles(chosenFiles);
    if (!chosenFiles.length) return;
    if (chosenFiles.reduce((sum, file) => sum + file.size, 0) > 25 * 1024 * 1024) {
      setError(issueText("import_files_too_large"));
      return;
    }
    setBusy(true);
    try {
      const payload = await Promise.all(chosenFiles.map(async file => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })));
      const result = await api.read(
        payload,
        fromSahlExcel ? "sahl" : undefined,
        fromSahlExcel && excelExtractDues ? { extractDues: true } : undefined,
      );
      if (!result.ok) { setError(issueText(result.error)); return; }
      const saved = JSON.parse(localStorage.getItem(mapKey) ?? "{}") as Record<string, ImportMapping>;
      const initial = fromSahlExcel
        ? result.sheets.flatMap(sheet => sheet.suggestedKind
          ? [{ sheetId: sheet.id, kind: sheet.suggestedKind, columns: automaticColumns(sheet.suggestedKind, sheet.headers, "migration") }]
          : [])
        : result.sheets.map(sheet => {
          const existing = saved[mapSignature(mode, sheet.name, sheet.headers)];
          const found = (Object.keys(kinds) as ImportKind[]).find(kind =>
            kinds[kind] === sheet.name.replace(/\.csv$/i, "").replace(/^قالب-/, ""));
          const kind = existing?.kind ?? found ?? template;
          return { sheetId: sheet.id, kind, columns: existing?.columns ?? automaticColumns(kind, sheet.headers) };
        }).filter(mapping => mode === "migration" || !["stock", "dues", "cash"].includes(mapping.kind));
      setLoaded(result);
      setMysqlSourceDatabase(undefined);
      setMappings(initial);
      const effectiveBranches = result.suggestedBranchMapping && Object.keys(result.suggestedBranchMapping).length > 0
        ? result.suggestedBranchMapping
        : {};
      if (Object.keys(effectiveBranches).length > 0) {
        setBranches(effectiveBranches);
        if (result.branches) {
          setBranchOptions({
            branches: result.branches,
            branchLabels: Object.keys(effectiveBranches),
          });
        }
      }
      // Zero-friction auto-advance: if ALL uploaded SAHL files were recognized cleanly, jump straight to Step 2 Review!
      const allRecognized = fromSahlExcel && result.sheets.length > 0 && result.sheets.every(s => !!s.suggestedKind);
      if (allRecognized && initial.length > 0) {
        const hasOpening = initial.some(m => ["stock", "dues", "cash"].includes(m.kind));
        const onlyParties = !hasOpening && result.sheets.every(s => s.suggestedKind === "customers" || s.suggestedKind === "suppliers");
        const effectiveMode: ImportMode = onlyParties ? "daily" : mode;
        if (effectiveMode === "daily" || date) {
          await runPreviewWith({
            inputId: result.inputId,
            effectiveMode,
            effectiveDate: onlyParties ? todayISO() : date,
            effectiveMappings: initial,
            effectiveBranches,
            navigateToPreview: true,
          });
        }
      }
    } catch { setError("تعذّر فتح ملفات الاستيراد"); }
    finally { setBusy(false); }
  }

  async function loadDiscoveredSahlFiles() {
    if (!api?.sahlLoadDiscovered || !selectedDiscoveredPaths.length) return;
    resetBatch();
    setFiles([]);
    setBusy(true);
    setError("");
    try {
      const result = await api.sahlLoadDiscovered({
        paths: selectedDiscoveredPaths,
        extractDues: excelExtractDues,
      });
      if (!result.ok) {
        setError(issueText(result.error));
        return;
      }
      const initial = result.sheets.flatMap(sheet => sheet.suggestedKind
        ? [{ sheetId: sheet.id, kind: sheet.suggestedKind, columns: automaticColumns(sheet.suggestedKind, sheet.headers, "migration") }]
        : []);
      const effectiveBranches = result.suggestedBranchMapping ?? {};
      setLoaded(result);
      setMysqlSourceDatabase(undefined);
      setLoadedDiscoveredNames(result.fileNames ?? []);
      setMappings(initial);
      if (Object.keys(effectiveBranches).length > 0) {
        setBranches(effectiveBranches);
        if (result.branches) {
          setBranchOptions({
            branches: result.branches,
            branchLabels: Object.keys(effectiveBranches),
          });
        }
      }
      if (result.sheets.length > 0 && result.sheets.every(s => !!s.suggestedKind) && initial.length > 0) {
        const hasOpening = initial.some(m => ["stock", "dues", "cash"].includes(m.kind));
        const onlyParties = !hasOpening && result.sheets.every(s => s.suggestedKind === "customers" || s.suggestedKind === "suppliers");
        const effectiveMode: ImportMode = onlyParties ? "daily" : mode;
        await runPreviewWith({
          inputId: result.inputId,
          effectiveMode,
          effectiveDate: onlyParties ? todayISO() : date,
          effectiveMappings: initial,
          effectiveBranches,
          navigateToPreview: true,
        });
      } else {
        goTo("mapping");
      }
    } catch {
      setError("تعذّر فتح ملفات سهل المكتشفة");
    } finally {
      setBusy(false);
    }
  }

  async function pullFromSahlMysql(connection: "automatic" | "manual", reconcile = fromSahlCatalog) {
    if (!api?.sahlMysqlRead) return;
    if (connection === "automatic" && mysqlSupportDetails.current) {
      mysqlSupportDetails.current.open = false;
    }
    resetBatch();
    setFiles([]);
    setBusy(true);
    setError("");
    setMysqlPullError(undefined);
    try {
      const scope = reconcile ? { purpose: "catalog-reconciliation" as const } : {};
      const result = await api.sahlMysqlRead(connection === "automatic" ? { connection, ...scope } : {
        connection,
        ...scope,
        host: mysqlHost.trim() || "localhost",
        port: Number.parseInt(mysqlPort, 10) || 3306,
        user: mysqlUser.trim() || "root",
        password: mysqlPassword,
        database: mysqlDatabase.trim() || "sahl1",
        includeInactive: !reconcile && mysqlIncludeInactive,
        includeOpeningBalances: !reconcile && mysqlIncludeOpening,
        rememberConnection: !reconcile && mysqlRememberConnection,
      });
      if (!result.ok) {
        if (connection === "automatic" && ["sahl_mysql_profile_missing", "sahl_mysql_access_denied", "sahl_mysql_read_account_required"].includes(result.error)) {
          setSahlDetection(current => current && { ...current, directConnectionAvailable: false });
        }
        setMysqlPullError({
          connection,
          message: connection === "manual" && result.error === "sahl_mysql_access_denied"
            ? "سهل رفض اسم المستخدم أو كلمة المرور اللي كتبتها هنا."
            : issueText(result.error),
        });
        return;
      }
      setMysqlPassword("");
      if (result.directConnectionSaved) {
        setSahlDetection(current => current && { ...current, directConnectionAvailable: true });
      }
      if (reconcile && !result.catalogReview) {
        setError(issueText("import_invalid_plan"));
        return;
      }
      setLoaded({ inputId: result.inputId, sheets: result.sheets });
      setMysqlSourceDatabase(result.database);
      if (result.catalogReview) {
        setCatalogReview(result.catalogReview);
        setSelectedCatalogUpdateKeys([]);
        setMappings(result.suggestedMappings);
        return;
      }
      setMysqlDiagnostics(result.diagnostics);
      const hasOpeningSheets = result.suggestedMappings.some(m => ["stock", "dues", "cash"].includes(m.kind));
      const effectiveMappings = hasOpeningSheets ? result.suggestedMappings : catalogOnlyMappings(result.suggestedMappings);
      const effectiveBranches = hasOpeningSheets ? result.suggestedBranchMapping : {};
      setMappings(effectiveMappings);
      setBranches(effectiveBranches);
      setBranchOptions({
        branches: result.branches,
        branchLabels: hasOpeningSheets ? result.diagnostics.storeNames : [],
      });

      if (hasOpeningSheets && result.diagnostics.storeNames.some(label => !result.suggestedBranchMapping[label])) {
        goTo("mapping");
        return;
      }
      const effectiveMode: ImportMode = hasOpeningSheets ? "migration" : "daily";
      await runPreviewWith({
        inputId: result.inputId,
        effectiveMode,
        effectiveDate: effectiveMode === "migration" ? date : todayISO(),
        effectiveMappings,
        effectiveBranches,
        navigateToPreview: true,
      });
    } catch {
      setMysqlPullError({ connection, message: issueText("sahl_mysql_connection_failed") });
    } finally {
      setBusy(false);
    }
  }

  function confirmDiscard(action: () => void) {
    if (files.length || loaded) setDiscardAction(() => action);
    else action();
  }

  async function openSahlDatabase(reconcile: boolean) {
    if (!api?.sahlDetect) return;
    setSahlDetection(undefined);
    setReaderProvisioned(false);
    setMysqlPullError(undefined);
    setBusy(true);
    try {
      const result = await api.sahlDetect();
      if (!result.ok) throw new Error();
      setSahlDetection(result);
      setMysqlHost(result.host);
      setMysqlPort(String(result.port));
      setMysqlUser(result.user);
      setMysqlDatabase(result.database);
      if (result.directConnectionAvailable && (reconcile || date)) await pullFromSahlMysql("automatic", reconcile);
    } catch {
      setMysqlPullError({ connection: "automatic", message: "تعذّر تجهيز الاتصال بقاعدة بيانات سهل. راجع إعدادات الدعم الفني." });
    } finally {
      setBusy(false);
    }
  }

  async function prepareSahlReader() {
    if (!api?.sahlProvisionReadAccount || busy) return;
    setBusy(true);
    setMysqlPullError(undefined);
    setReaderProvisioned(false);
    try {
      const result = await api.sahlProvisionReadAccount({ user: mysqlUser, password: mysqlPassword });
      if (!result.ok) {
        setMysqlPullError({
          connection: "manual",
          message: result.error === "sahl_mysql_access_denied"
            ? "تحقّق من بيانات مسؤول MySQL وصلاحيته لإنشاء الحساب ومنح حق القراءة."
            : issueText(result.error),
        });
        return;
      }
      setSahlDetection(current => current && { ...current, directConnectionAvailable: true });
      setReaderProvisioned(true);
    } catch {
      setMysqlPullError({ connection: "manual", message: issueText("sahl_mysql_connection_failed") });
    } finally {
      setMysqlPassword("");
      setBusy(false);
    }
  }

  function selectMigrationSource(next: MigrationSource) {
    const open = () => {
      if (next !== migrationSource) {
        resetBatch();
        setFiles([]);
        setMigrationSource(next);
      }
      moveFocus.current = true;
      setSourceSelected(true);
      if ((next === "sahl-database" || next === "sahl-catalog") && (next !== migrationSource || !loaded)) {
        void openSahlDatabase(next === "sahl-catalog");
      }
      if (next === "sahl-excel") void refreshDiscoveredExports();
    };
    if (next !== migrationSource) confirmDiscard(open);
    else open();
  }

  const choices = (Object.keys(kinds) as ImportKind[]).filter(kind => mode === "migration" || !["stock", "dues", "cash"].includes(kind));
  const visibleSteps = fromSahl ? sahlSteps : steps;
  const visibleStep = fromSahl && step === "mapping" ? "preview" : step;
  const activeIndex = visibleSteps.findIndex(item => item.id === visibleStep);
  const mappingReady = mappings.length > 0 && (!fromSahl || loaded?.sheets.every(sheet =>
    skippedSheets.includes(sheet.id) || mappings.some(mapping => mapping.sheetId === sheet.id && Object.keys(mapping.columns).length > 0)));
  const missingSahlData = fromSahl ? choices.filter(kind => !mappings.some(mapping => mapping.kind === kind)) : [];
  const sahlAllRecognized = fromSahl && !!loaded?.sheets.length && loaded.sheets.every(sheet => sheet.suggestedKind);
  const sahlHasOpeningKinds = mappings.some(m => ["stock", "dues", "cash"].includes(m.kind));
  const sahlOnlyParties = sahlAllRecognized && !loadedViaMysql && !sahlHasOpeningKinds &&
    loaded!.sheets.every(sheet => sheet.suggestedKind === "customers" || sheet.suggestedKind === "suppliers");
  const sahlMysqlWithoutOpening = loadedViaMysql && !sahlHasOpeningKinds;
  const previewMode: ImportMode = sahlOnlyParties || sahlMysqlWithoutOpening ? "daily" : mode;
  const effectivePreviewDate = previewMode === "daily" ? todayISO() : date;
  const activeStoreBlocksOpening = loadedViaMysql && openingBalancesBlocked;
  const availableCatalogMappings = activeStoreBlocksOpening ? catalogOnlyMappings(mappings) : [];
  const branchNames = new Map((receipt?.summary ?? preview?.summary)?.branches.map(branch => [branch.branchId, branch.name]));
  const hasImportableRows = !!preview && (
    Object.values(preview.summary.counts).some(count => count > 0) ||
    Object.values(preview.summary.updatedCounts ?? {}).some(count => count > 0)
  );
  const canReview = !busy && hasImportableRows && !!preview && (!preview.errors.length || (previewMode === "daily" && confirmSkipped));
  const chooseSource = mode === "migration" && step === "files" && !sourceSelected;
  const mappedBranches = branchOptions?.branchLabels.map(label => branches[label]).filter(Boolean) ?? [];
  const canMergeStock = loadedViaMysql && mappings.some(mapping => mapping.kind === "stock") &&
    new Set(mappedBranches).size < mappedBranches.length;
  const mergedStock = preview?.summary.branchStock?.filter(item => item.sources?.length) ?? [];
  const zeroCostStock = preview?.summary.zeroCostStock ?? [];
  const zeroCostWarning = zeroCostStock.length > 0 && (
    <div role="status" className={issueClass}>
      <p>في أرصدة افتتاحية بتكلفة صفر. راجع متوسط تكلفة الأصناف دي قبل الاعتماد.</p>
      <p><bdi>{Array.from(new Set(zeroCostStock.map(item => item.code))).slice(0, 8).join("، ")}</bdi>
        {zeroCostStock.length > 8 && <> · {countFormat.format(zeroCostStock.length)} رصيد بتكلفة صفر في ملف المطابقة</>}
      </p>
    </div>
  );

  async function inspect(merge = canMergeStock && mergeSahlOpeningStock) {
    if (!loaded) return;
    await runPreviewWith({
      inputId: loaded.inputId,
      effectiveMode: previewMode,
      effectiveDate: effectivePreviewDate,
      effectiveMappings: mappings,
      effectiveBranches: branches,
      mergeSahlOpeningStock: merge,
      selectedUpdateKeys: fromSahlCatalog ? selectedCatalogUpdateKeys : undefined,
      navigateToPreview: true,
    });
  }

  async function previewCatalogOnly() {
    if (!loaded || !availableCatalogMappings.length) return;
    const retained = new Set(availableCatalogMappings.map(mapping => mapping.sheetId));
    setLoaded({ ...loaded, sheets: loaded.sheets.filter(sheet => retained.has(sheet.id)) });
    setMappings(availableCatalogMappings);
    setBranches({});
    setBranchOptions(undefined);
    await runPreviewWith({
      inputId: loaded.inputId,
      effectiveMode: "daily",
      effectiveDate: todayISO(),
      effectiveMappings: availableCatalogMappings,
      effectiveBranches: {},
      navigateToPreview: true,
    });
  }

  async function handleStagingMutated(updatedSheets: ImportSheet[]) {
    if (!loaded) return;
    const sheets = loadedViaMysql && previewMode === "daily"
      ? updatedSheets.filter(sheet => loaded.sheets.some(current => current.id === sheet.id))
      : updatedSheets;
    const nextLoaded = { ...loaded, sheets };
    setLoaded(nextLoaded);
    // Prune mappings for sheets that became completely empty after row deletion
    const nextMappings = mappings.filter(m => {
      const s = sheets.find(sheet => sheet.id === m.sheetId);
      return s && s.count > 0;
    });
    setMappings(nextMappings);
    if (!nextMappings.length) {
      setPreview(undefined);
      setError(issueText("import_empty"));
      return;
    }
    await runPreviewWith({
      inputId: loaded.inputId,
      effectiveMode: previewMode,
      effectiveDate: effectivePreviewDate,
      effectiveMappings: nextMappings,
      effectiveBranches: branches,
      mergeSahlOpeningStock: canMergeStock && mergeSahlOpeningStock,
      navigateToPreview: false,
    });
  }

  async function handleInlineBranchChange(storeLabel: string, branchId: string) {
    const nextBranches = { ...branches, [storeLabel]: branchId };
    setBranches(nextBranches);
    setMergeSahlOpeningStock(false);
    if (!branchId) {
      invalidatePreview();
      goTo("mapping");
      return;
    }
    if (!loaded) return;
    await runPreviewWith({
      inputId: loaded.inputId,
      effectiveMode: previewMode,
      effectiveDate: effectivePreviewDate,
      effectiveMappings: mappings,
      effectiveBranches: nextBranches,
      navigateToPreview: false,
    });
  }

  const mergeStockOption = canMergeStock && (
    <label className="flex items-start gap-2 text-sm text-ink">
      <input type="checkbox" className="focus-ring mt-1 accent-brand-600" checked={mergeSahlOpeningStock} disabled={busy}
        onChange={event => {
          const confirmed = event.target.checked;
          setMergeSahlOpeningStock(confirmed);
          if (step === "preview") void inspect(confirmed);
        }} />
      جمع رصيد الصنف من مخازن سهل المرتبطة بنفس فرع PartFlow
    </label>
  );

  async function commit() {
    if (!api || !preview) return;
    const { previewId, fingerprint } = preview;
    setBusy(true);
    setError("");
    localStorage.setItem(pendingKey, previewId);
    try {
      const result = await api.commit({ previewId, fingerprint, confirmSkipped });
      if (!result.ok) { setError(issueText(result.error)); return; }
      setReceipt(result.receipt);
      setPreview(undefined);
      setLoaded(undefined);
      setMysqlSourceDatabase(undefined);
      setCatalogReview(undefined);
    setSelectedCatalogUpdateKeys([]);
      setLoadedDiscoveredNames([]);
      setMysqlDiagnostics(undefined);
      setFiles([]);
    } catch {
      setError("تعذّر تأكيد نتيجة الحفظ. اضغط اعتماد الدفعة مرة أخرى لاستعادة نفس الإيصال");
    } finally { setBusy(false); }
  }

  function downloadTemplate() {
    const sheets = (mode === "migration" ? choices : [template]).map(kind => ({
      name: kinds[kind], headers: templateHeaders(mode, kind), rows: [],
    }));
    downloadXlsxFile(sheets, mode === "migration" ? "قالب-الترحيل.xlsx" : "قالب-" + kinds[template] + ".xlsx");
  }

  function saveMapping() {
    const saved = JSON.parse(localStorage.getItem(mapKey) ?? "{}");
    for (const mapping of mappings) {
      const sheet = loaded?.sheets.find(item => item.id === mapping.sheetId);
      if (sheet) saved[mapSignature(mode, sheet.name, sheet.headers)] = mapping;
    }
    localStorage.setItem(mapKey, JSON.stringify(saved));
    setMapSaved(true);
  }

  return (
    <>
      <fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-3" dir="rtl">
        {!chooseSource && <ol aria-label={mode === "migration" ? "خطوات النقل" : "خطوات الاستيراد"} className="grid grid-cols-2 gap-2 border-b border-line pb-3 sm:grid-cols-4">
          {visibleSteps.map((item, index) => (
            <li key={item.id} aria-current={visibleStep === item.id ? "step" : undefined}
              className={"flex min-w-0 items-center gap-2 rounded-lg px-2 py-2 text-sm " +
                (visibleStep === item.id ? "bg-brand-500/10 font-bold text-brand-700 dark:text-brand-300" : "text-ink-muted")}>
              <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-current text-xs">
                {index < activeIndex || receipt ? <Check className="h-3 w-3" /> : countFormat.format(index + 1)}
              </span>
              {item.label}
            </li>
          ))}
        </ol>}

        {chooseSource && <div className="space-y-4">
          <div className="space-y-1">
            <h2 ref={heading} tabIndex={-1} className={sectionHeading}>بياناتك جاية منين؟</h2>
            <p className="text-sm text-ink-muted">انقل الأصناف والعملاء والموردين، ومعاهم أرصدة المخزون والخزينة والمستحقات عند بداية العمل على PartFlow.</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-500/35 bg-brand-500/5 p-4">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src={sahlLogo}
                alt="شعار برنامج سهل لإدارة الأعمال"
                className="h-11 w-11 shrink-0 rounded-xl object-contain shadow-sm"
              />
              <div className="min-w-0 space-y-1">
                <h3 className="font-bold text-ink">قاعدة بيانات سهل</h3>
                <p className="text-sm text-ink-muted">اسحب البيانات من MySQL وراجعها قبل الاعتماد.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => selectMigrationSource("sahl-database")}>اسحب مباشرة من سهل</Button>
              {api?.sahlMysqlRead && <Button type="button" variant="outline" onClick={() => selectMigrationSource("sahl-catalog")}>
                طابق الأصناف والعملاء من سهل
              </Button>}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-4">
            <div className="space-y-1">
              <h3 className="font-bold text-ink">ملفات Excel أو CSV</h3>
              <p className="text-sm text-ink-muted">استخدم ملفات التصدير من سهل أو من برنامج آخر.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => selectMigrationSource("sahl-excel")}>ملفات Excel من سهل</Button>
              <Button type="button" variant="outline" onClick={() => selectMigrationSource("files")}>النقل من ملفات Excel أو CSV</Button>
            </div>
          </div>
        </div>}

        {step === "files" && !chooseSource && <>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 ref={heading} tabIndex={-1} className={sectionHeading + " flex items-center gap-2.5"}>
                {fromSahl && (
                  <img
                    src={sahlLogo}
                    alt=""
                    aria-hidden="true"
                    className="h-7 w-7 shrink-0 rounded-lg object-contain shadow-sm"
                  />
                )}
                <span>{fromSahlCatalog ? "مطابقة الأصناف والعملاء من سهل" : fromSahlDatabase ? "نقل مباشر من سهل" : fromSahl ? "ملفات Excel من سهل" : mode === "daily" ? "إضافة بيانات جديدة" : "تجهيز ملفات النقل"}</span>
              </h2>
              {mode === "migration" && <Button type="button" size="sm" variant="ghost"
                disabled={busy} onClick={() => { moveFocus.current = true; setSourceSelected(false); }}>الرجوع إلى مصادر النقل</Button>}
            </div>
            {fromSahlDatabase ? <p className="text-sm text-ink-muted">
              المصدر قاعدة بيانات سهل (MySQL)
            </p> : fromSahl ? <p className="text-sm text-ink-muted">
              اختار الملفات اللي صدّرتها من سهل.
            </p> : <p className="text-sm text-ink-muted">{mode === "daily"
              ? "إضافة منتجات وعملاء وموردين جدد."
              : "جهّز أرصدة مخزون الفروع والخزينة والمستحقات لنقلها إلى متجر جديد."}</p>}
          </div>

          {fromSahlDatabase && api?.sahlMysqlRead && (
            <section aria-labelledby="sahl-direct-heading" className="space-y-3 rounded-xl border border-line bg-surface-muted/20 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 id="sahl-direct-heading" className="flex items-center gap-2 text-sm font-bold text-ink">
                    <Database className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                    سحب البيانات من سهل
                  </h3>
                  <p className="text-sm text-ink-muted">
                    {sahlDetection?.directConnectionAvailable
                      ? fromSahlCatalog ? "قارن بيانات سهل بالأصناف والعملاء في PartFlow." : "اسحب الأصناف والحسابات والأرصدة، وراجعها قبل الاعتماد."
                      : busy
                        ? "جارٍ تجهيز اتصال MySQL…"
                        : "الدعم الفني يقدر يجهّز السحب المباشر مرة واحدة على الجهاز."}
                  </p>
                </div>
                {sahlDetection?.directConnectionAvailable && (
                  <Button type="button" disabled={busy || (!fromSahlCatalog && !date)}
                    onClick={() => confirmDiscard(() => { void pullFromSahlMysql("automatic"); })}>
                    {busy ? "جارٍ تجهيز البيانات…" : fromSahlCatalog ? "حدّث المطابقة" : "اسحب بياناتي من سهل"}
                  </Button>
                )}
              </div>
              {mysqlPullError?.connection === "automatic" && <p role="alert" className={issueClass}>{mysqlPullError.message}</p>}

              <details ref={mysqlSupportDetails} className="border-t border-line pt-2.5 text-sm">
                <summary className="focus-ring w-fit cursor-pointer rounded font-semibold text-ink-muted hover:text-ink">
                  إعدادات الدعم الفني
                </summary>
                <div className="mt-3 space-y-3">
                  {sahlDetection?.mysqlReachable && <p className="text-xs text-ink-muted">
                    خادم MySQL نشط ({sahlDetection.host}:{sahlDetection.port})
                  </p>}
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    <label className="block">المضيف
                      <Input className="mt-1" value={mysqlHost} onChange={e => setMysqlHost(e.target.value)} />
                    </label>
                    <label className="block">المنفذ
                      <Input className="mt-1" inputMode="numeric" value={mysqlPort} onChange={e => setMysqlPort(e.target.value)} />
                    </label>
                    <label className="block">المستخدم
                      <Input className="mt-1" value={mysqlUser} onChange={e => setMysqlUser(e.target.value)} />
                    </label>
                    <label className="block">قاعدة البيانات
                      <Input className="mt-1" value={mysqlDatabase} onChange={e => setMysqlDatabase(e.target.value)} />
                    </label>
                    <label className="block">كلمة مرور MySQL المصرّح بها
                      <Input
                        type="password"
                        autoComplete="off"
                        placeholder="أدخل كلمة مرور قاعدة بيانات سهل"
                        value={mysqlPassword}
                        onChange={e => setMysqlPassword(e.target.value)}
                        className="mt-1"
                      />
                    </label>
                  </div>
                  {!fromSahlCatalog && <div className="grid gap-2 text-xs text-ink">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="focus-ring accent-brand-600"
                        checked={mysqlIncludeOpening} onChange={e => setMysqlIncludeOpening(e.target.checked)} />
                      نقل الأرصدة الافتتاحية (المخزون والذمم والخزينة)
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="focus-ring accent-brand-600"
                        checked={mysqlIncludeInactive} onChange={e => setMysqlIncludeInactive(e.target.checked)} />
                      تضمين الأصناف والحسابات المحذوفة سابقاً
                    </label>
                    {sahlDetection?.canSaveDirectConnection && (
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="focus-ring accent-brand-600"
                          checked={mysqlRememberConnection} onChange={e => setMysqlRememberConnection(e.target.checked)} />
                        حفظ حساب القراءة للسحب المباشر على هذا الجهاز
                      </label>
                    )}
                  </div>}
                  <div className="flex flex-wrap gap-2">
                    {canProvisionSahlReader && (
                      <Button type="button" aria-describedby="sahl-reader-description" disabled={!mysqlUser.trim() || busy} onClick={() => void prepareSahlReader()}>
                        إنشاء حساب قراءة فقط
                      </Button>
                    )}
                    <Button type="button" variant="outline" disabled={busy || (!fromSahlCatalog && mysqlIncludeOpening && !date)}
                      onClick={() => confirmDiscard(() => { void pullFromSahlMysql("manual"); })}>
                      اسحب بالبيانات اليدوية
                    </Button>
                  </div>
                  {canProvisionSahlReader && <p id="sahl-reader-description" className="text-xs text-ink-muted">
                    استخدم بيانات مسؤول MySQL لإنشاء حساب قراءة في قاعدة سهل المحلية المكتشفة.
                  </p>}
                  {readerProvisioned && <p role="status" className="text-sm text-ink">حساب القراءة جاهز للسحب المباشر من سهل.</p>}
                  {mysqlPullError?.connection === "manual" && <p role="alert" className={issueClass}>{mysqlPullError.message}</p>}
                </div>
              </details>
            </section>
          )}

          {fromSahlCatalog && catalogReview && <section aria-label="نتيجة مطابقة سهل" className="space-y-3">
            <p className="text-sm text-ink-muted">يمكنك اعتماد الأصناف والعملاء والموردين الجدد، أو تحديد سجلات مختلفة لتحديث حقولها بعد المراجعة (دون تعديل المخزون أو الأرصدة). التعارضات للعرض فقط.</p>
            <SahlCatalogReviewTable
              review={catalogReview}
              fields={fields}
              issueText={issueText}
              selectedUpdateKeys={selectedCatalogUpdateKeys}
              onToggleUpdateKey={key => setSelectedCatalogUpdateKeys(current =>
                current.includes(key) ? current.filter(item => item !== key) : [...current, key],
              )}
              onSelectAllChanged={() => setSelectedCatalogUpdateKeys(
                catalogReview.rows.filter(row => row.status === "changed").map(row => row.key ?? `${row.kind}:${row.row}`),
              )}
              onClearSelectedUpdates={() => setSelectedCatalogUpdateKeys([])}
            />
            {(catalogReview.counts.new > 0 || selectedCatalogUpdateKeys.length > 0) && (
              <Button type="button" disabled={busy} onClick={() => void inspect()}>
                {selectedCatalogUpdateKeys.length > 0
                  ? catalogReview.counts.new > 0
                    ? "راجع الإضافات والتحديثات للاعتماد"
                    : "راجع التحديثات للاعتماد"
                  : "راجع الإضافات للاعتماد"}
              </Button>
            )}
          </section>}

          {!fromSahlCatalog && <div className={fromSahlDatabase ? "max-w-xl" : "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,.5fr)]"}>
            {!fromSahlDatabase && <div className="min-w-0 space-y-3">
              <div
                onDragOver={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!draggingFiles) setDraggingFiles(true);
                }}
                onDragLeave={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                  setDraggingFiles(false);
                }}
                onDrop={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  setDraggingFiles(false);
                  const dropped = Array.from(event.dataTransfer.files ?? []).filter(file => /\.(xlsx|csv)$/i.test(file.name));
                  if (dropped.length) confirmDiscard(() => { void loadFiles(dropped); });
                }}
                className={
                  fromSahl
                    ? "space-y-3 rounded-xl border-2 p-4 transition-colors " +
                      (draggingFiles ? "border-brand-500 bg-brand-500/10" : "border-brand-500/35 bg-brand-500/5")
                    : "rounded-xl border border-dashed p-3 transition-colors " +
                      (draggingFiles ? "border-brand-500 bg-brand-500/10" : "border-line bg-surface-muted/35")
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                      <span>{fromSahl ? "النقل من ملفات Excel" : "ملفات الدفعة"}</span>
                    </h3>
                    <p className="text-xs text-ink-muted">
                      {fromSahl
                        ? "يتعرّف تلقائياً على الأصناف والكميات والعملاء والموردين والذمم، وينتقل مباشرة لشاشة المراجعة بدون ربط أعمدة يدوي."
                        : "Excel أو CSV · حتى 25 ميغابايت و50 ألف صف إجمالًا"}
                    </p>
                  </div>
                  {fromSahl && api?.sahlFindExports && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => void refreshDiscoveredExports()}
                      className="shrink-0"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> تحديث البحث
                    </Button>
                  )}
                </div>

                {fromSahl && (
                  <div className="flex flex-wrap gap-1.5 text-xs text-ink-muted">
                    <span className="rounded-md border border-line bg-surface px-2 py-0.5">① في سهل: البضاعة ← تصدير إكسل</span>
                    <span className="rounded-md border border-line bg-surface px-2 py-0.5">② في سهل: الحسابات ← تصدير إكسل</span>
                  </div>
                )}

                {/* 1-Click Auto-Discovered SAHL Excel Exports */}
                {fromSahl && api?.sahlFindExports && discoveredFiles.length > 0 && (
                  <div className="space-y-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                      <Sparkles className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                      <span>تم اكتشاف {countFormat.format(discoveredFiles.length)} ملفات من سهل تلقائياً على جهازك</span>
                    </div>
                    <ul className="space-y-1">
                      {discoveredFiles.map(file => {
                        const checked = selectedDiscoveredPaths.includes(file.path);
                        return (
                          <li key={file.path} className="flex items-center justify-between gap-2 rounded-md bg-surface/80 px-2.5 py-1.5 text-xs">
                            <label className="flex min-w-0 cursor-pointer items-center gap-2">
                              <input
                                type="checkbox"
                                className="focus-ring accent-brand-600"
                                checked={checked}
                                onChange={() => setSelectedDiscoveredPaths(current =>
                                  current.includes(file.path)
                                    ? current.filter(p => p !== file.path)
                                    : [...current, file.path],
                                )}
                              />
                              <bdi className="truncate font-semibold text-ink" title={file.path}>{file.name}</bdi>
                            </label>
                            <span className="shrink-0 text-ink-muted">{countFormat.format(Math.max(1, Math.round(file.size / 1024)))} ك.ب</span>
                          </li>
                        );
                      })}
                    </ul>
                    <Button
                      type="button"
                      className="w-full"
                      disabled={busy || !selectedDiscoveredPaths.length || (previewMode === "migration" && !date)}
                      onClick={() => void loadDiscoveredSahlFiles()}
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      استيراد ومراجعة ({countFormat.format(selectedDiscoveredPaths.length)}) ملفات تلقائياً
                    </Button>
                  </div>
                )}

                {fromSahl && (
                  <label className="flex items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      className="focus-ring accent-brand-600"
                      checked={excelExtractDues}
                      onChange={e => setExcelExtractDues(e.target.checked)}
                    />
                    استخراج الذمم الافتتاحية تلقائياً من عمودي (مدين / دائن) في تقرير الحسابات
                  </label>
                )}
                <input ref={fileInput} type="file" accept=".xlsx,.csv" multiple hidden aria-label="اختر ملفات Excel أو CSV"
                  onChange={event => {
                    const chosen = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    if (chosen.length) confirmDiscard(() => { void loadFiles(chosen); });
                  }} />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant={fromSahl && discoveredFiles.length === 0 ? "primary" : "outline"}
                    size="sm"
                    disabled={!api}
                    onClick={() => fileInput.current?.click()}
                  >
                    <FolderOpen className="h-4 w-4" aria-hidden="true" />
                    {files.length
                      ? "استبدال الملفات"
                      : fromSahl && discoveredFiles.length > 0
                        ? "أو اختيار ملفات يدوياً"
                        : "اختيار الملفات"}
                  </Button>
                  {fromSahl && <span className="text-xs text-ink-muted">أو اسحب ملفات Excel وأفلتها هنا مباشرة</span>}
                </div>
                {files.length > 0 && (
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {files.map((file, index) => (
                      <li key={index} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <bdi className="block truncate text-sm font-semibold text-ink" title={file.name}>{file.name}</bdi>
                          <span className="text-xs text-ink-muted">{countFormat.format(file.size / 1024)} كيلوبايت</span>
                        </div>
                        <Button type="button" variant="ghost" size="sm" aria-label={"إزالة " + file.name} onClick={() => confirmDiscard(() => {
                          void loadFiles(files.filter((_, itemIndex) => itemIndex !== index));
                        })}>إزالة</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>}
            <div className="min-w-0 space-y-3 rounded-xl border border-line p-4">
              {mode === "migration" && !sahlOnlyParties && <div className="space-y-1">
                <label htmlFor="opening-balance-date" className="block text-sm font-semibold text-ink">تاريخ بداية الأرصدة في PartFlow</label>
                <p id="opening-balance-date-help" className="text-xs text-ink-muted">اختار اليوم اللي هتبدأ فيه تسجيل الحركات في PartFlow، واستخدم أرصدة النظام القديم قبل أول حركة في اليوم ده.</p>
                <Input id="opening-balance-date" type="date" value={date} aria-describedby="opening-balance-date-help opening-balance-date-text"
                  onChange={event => { setDate(event.target.value); invalidatePreview(); }} />
                <p id="opening-balance-date-text" className="text-xs text-ink-muted">{date ? formatOpeningDate(date) : "اختار تاريخ بداية الأرصدة."}</p>
              </div>}
              {sahlOnlyParties && <p className="text-sm text-ink-muted">تقدر تضيف العملاء والموردين الجدد للمتجر الحالي. الأرصدة الحالية تفضل زي ما هي.</p>}
              {!fromSahl && <><label className="block text-sm font-semibold text-ink">قالب البيانات
                <Select className="mt-1" value={template} onChange={event => setTemplate(event.target.value as ImportKind)}>
                  {choices.map(kind => <option key={kind} value={kind}>{kinds[kind]}</option>)}
                </Select>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => downloadCsv("قالب-" + kinds[template] + ".csv", [templateHeaders(mode, template)])}>قالب CSV</Button>
                <Button type="button" size="sm" variant="outline" onClick={downloadTemplate}>{mode === "migration" ? "قالب ترحيل Excel" : "قالب Excel"}</Button>
              </div></>}
            </div>
          </div>}
          {!fromSahlCatalog && fromSahlDatabase && loadedViaMysql && !activeStoreBlocksOpening && (
            <Button type="button" disabled={previewMode === "migration" && !date} onClick={() => void inspect()}>
              مراجعة البيانات المسحوبة
            </Button>
          )}
          {!!loaded?.reports?.accounts && <p role="status" className="text-sm text-ink-muted">
            تعرّفنا على تقرير الحسابات. استخدمنا رقم الحساب ككود للعميل أو المورد.
            {loaded.reports.dues ? " تم استخراج الذمم الافتتاحية تلقائياً." : " الرصيد والشيكات والأقساط خارج الاستيراد التلقائي."}
            {!!loaded.reports.unclassifiedAccounts && <> الحسابات ذات الطبيعة الأخرى المستبعدة: {loaded.reports.unclassifiedAccounts}.</>}
          </p>}
          {!!(loaded?.reports?.products || loaded?.reports?.stock || loaded?.reports?.cash) && (
            <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
              تم التعرّف التلقائي على تقارير سهل:
              {loaded.reports.products ? ` الأصناف (${loaded.reports.products})` : ""}
              {loaded.reports.stock ? ` · المخزون (${loaded.reports.stock})` : ""}
              {loaded.reports.cash ? ` · الخزائن (${loaded.reports.cash})` : ""}
            </p>
          )}
          {!!loaded?.reports?.stockWithoutCodes && <p role="status" className={issueClass}>
            تقرير بضاعة المخزن المرفق يفتقد كود الصنف وهوية المخزن. لن يُنقل مخزونه من هذا الملف. أضف ملفًا فيه الكود والمخزن أو استخدم الاتصال المباشر بـ MySQL.
          </p>}
          {(files.length > 0 || loadedDiscoveredNames.length > 0) && <Button type="button" disabled={!loaded?.sheets.length || (previewMode === "migration" && !date)}
            onClick={() => sahlAllRecognized ? void inspect() : goTo("mapping")}>
            {sahlOnlyParties
              ? "مراجعة إضافة العملاء والموردين"
              : sahlAllRecognized
                ? "مراجعة وتعديل النقل"
                : fromSahl
                  ? "متابعة بالربط اليدوي"
                  : "متابعة لربط البيانات"}
          </Button>}

        </>}

        {step === "mapping" && <>
          <div>
            <h2 ref={heading} tabIndex={-1} className={sectionHeading}>{loadedViaMysql ? "اختار الفروع لمخازن سهل" : "ربط الأوراق والأعمدة"}</h2>
            <p className="mt-1 text-sm text-ink-muted">{loadedViaMysql
              ? "حدد فرع PartFlow اللي هينتقل له رصيد كل مخزن."
              : fromSahl
              ? "راجع الأوراق المرتبطة، وحدّد نوع الأعمدة للأوراق التي تحتاج ربطًا أو اختر تخطّيها."
              : "راجع نوع البيانات والعمود المقابل لكل حقل."}</p>
          </div>
          {!loadedViaMysql && <div className="space-y-2">
            {loaded?.sheets.map(sheet => {
              const mapping = mappings.find(item => item.sheetId === sheet.id);
              return (
                <details key={sheet.id} className="min-w-0 rounded-lg border border-line px-3 py-2">
                  <summary className="focus-ring cursor-pointer truncate font-semibold" title={sheet.name}>{sheet.name} · {countFormat.format(sheet.count)} صف</summary>
                  <label className="mt-2 block max-w-xs text-sm">نوع البيانات
                    <Select aria-label="نوع البيانات" value={mapping?.kind ?? (skippedSheets.includes(sheet.id) ? "skip" : "")} onChange={event => {
                      const kind = event.target.value;
                      if (kind && kind !== "skip") changeMapping(sheet.id, kind as ImportKind, automaticColumns(kind as ImportKind, sheet.headers));
                      else {
                        setMappings(current => current.filter(row => row.sheetId !== sheet.id));
                        setSkippedSheets(current => kind === "skip" ? [...current, sheet.id] : current.filter(id => id !== sheet.id));
                        setMapSaved(false);
                        invalidatePreview();
                      }
                    }}>
                      <option value="">{fromSahl ? "حدّد نوع الورقة" : "تخطّي الورقة"}</option>
                      {fromSahl && <option value="skip">تخطّي الورقة</option>}
                      {choices.map(kind => <option key={kind} value={kind}>{kinds[kind]}</option>)}
                    </Select>
                  </label>
                  {mapping && <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {fieldsFor(mode, mapping.kind).map(([field, label]) => <label className="min-w-0 text-sm" key={field}>{label}
                      <Select aria-label={label} value={mapping.columns[field] ?? ""} onChange={event => {
                        const columns = { ...mapping.columns };
                        if (event.target.value === "") delete columns[field];
                        else columns[field] = Number(event.target.value);
                        changeMapping(sheet.id, mapping.kind, columns);
                      }}>
                        <option value="">بدون ربط</option>
                        {sheet.headers.map((header, index) => <option key={index} value={index}>{header || "عمود " + (index + 1)}</option>)}
                      </Select>
                    </label>)}
                  </div>}
                </details>
              );
            })}
          </div>}
          {!!branchOptions?.branchLabels.length && <div className="space-y-2 rounded-lg border border-line p-3">
            <h3 className="text-sm font-bold">ربط الفروع</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {branchOptions.branchLabels.map(label => <label className="min-w-0 break-all text-sm" key={label}>{label}
                <Select aria-label={label} className="migration-branch-select mt-1" value={branches[label] ?? ""} onChange={event => {
                  setBranches(current => ({ ...current, [label]: event.target.value }));
                  setMergeSahlOpeningStock(false);
                  invalidatePreview();
                }}>
                  <option value="" disabled hidden>حدد الفرع</option>
                  {branchOptions.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </Select>
              </label>)}
            </div>
            {mergeStockOption}
          </div>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => goTo("files")}>{loadedViaMysql ? "الرجوع لإعدادات النقل" : "الرجوع للملفات"}</Button>
            {!fromSahl && <Button type="button" variant="outline" disabled={!mappings.length} onClick={saveMapping}>حفظ خريطة الأعمدة</Button>}
            <Button type="button" disabled={!mappingReady || busy ||
              (loadedViaMysql && branchOptions?.branchLabels.some(label => !branches[label]))}
              onClick={() => void inspect()}>معاينة الدفعة</Button>
            {mapSaved && <p role="status" className="self-center text-sm text-ink-muted">تم حفظ خريطة الأعمدة</p>}
          </div>
        </>}

        {step === "preview" && preview && <>
          <h2 ref={heading} tabIndex={-1} className={sectionHeading}>{fromSahlCatalog ? "مراجعة الإضافات الجديدة" : fromSahl ? "مراجعة وتعديل النقل" : "معاينة الدفعة"}</h2>
          {fromSahl && previewMode === "migration" && <p className="text-sm text-ink-muted">تاريخ بداية الأرصدة: {formatOpeningDate(preview.summary.date)}</p>}
          {mysqlDiagnostics && (mysqlDiagnostics.skippedDeadItems > 0 || (mysqlDiagnostics.skippedHeaderAccounts ?? 0) > 0 ||
            mysqlDiagnostics.skippedDeadAccounts > 0 || mysqlDiagnostics.negativeStockRows > 0) && (
            <p role="status" className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              {[
                mysqlDiagnostics.skippedDeadItems > 0 && `أصناف محذوفة مستبعدة ${countFormat.format(mysqlDiagnostics.skippedDeadItems)}`,
                mysqlDiagnostics.skippedDeadAccounts > 0 && `حسابات محذوفة مستبعدة ${countFormat.format(mysqlDiagnostics.skippedDeadAccounts)}`,
                !!mysqlDiagnostics.skippedHeaderAccounts && `صفوف ترويسة الحسابات المستبعدة ${countFormat.format(mysqlDiagnostics.skippedHeaderAccounts)}`,
                mysqlDiagnostics.negativeStockRows > 0 && `أرصدة مخزن سالبة للمراجعة ${countFormat.format(mysqlDiagnostics.negativeStockRows)}`,
              ].filter(Boolean).join(" · ")}
            </p>
          )}
          {fromSahl && !loadedViaMysql && <p className="text-sm text-ink-muted">المصدر ملفات Excel من سهل</p>}
          {!fromSahlCatalog && !!missingSahlData.length && <p role="status" className={issueClass}>
            خارج هذه الدفعة: {missingSahlData.map(kind => kinds[kind]).join("، ")}.
            {loadedViaMysql ? " راجع البيانات دي في سهل قبل الاعتماد." : " لو محتاج تنقلها، ارجع وأضف ملفاتها قبل الاعتماد."}
          </p>}

          {/* Inline Branch Mapper on Preview Step for SAHL / 2-step flow */}
          {!!branchOptions?.branchLabels.length && (
            <div className="space-y-2 rounded-lg border border-line bg-surface-muted/25 p-3">
              <h3 className="text-xs font-bold text-ink">ربط مخازن سهل بفروع PartFlow</h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {branchOptions.branchLabels.map(label => (
                  <label className="min-w-0 text-xs text-ink" key={label}>
                    مخزن سهل: <strong>{label}</strong>
                    <Select
                      aria-label={`ربط مخزن ${label}`}
                      className="migration-branch-select mt-1"
                      value={branches[label] ?? ""}
                      disabled={busy}
                      onChange={event => void handleInlineBranchChange(label, event.target.value)}
                    >
                      <option value="" disabled hidden>حدد الفرع</option>
                      {branchOptions.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                    </Select>
                  </label>
                ))}
              </div>
              {mergeStockOption}
            </div>
          )}

          {/* Summary KPI strip */}
          <div className="space-y-2 text-sm">
            <p className="font-semibold text-ink">
              {preview.summary.counts.products ?? 0} منتج · {preview.summary.counts.customers ?? 0} عميل · {preview.summary.counts.suppliers ?? 0} مورد
            </p>
            {preview.summary.updatedCounts && Object.values(preview.summary.updatedCounts).some(c => c > 0) && (
              <p className="font-semibold text-brand-700 dark:text-brand-300">
                تحديثات مختارة: {preview.summary.updatedCounts.products ?? 0} منتج · {preview.summary.updatedCounts.customers ?? 0} عميل · {preview.summary.updatedCounts.suppliers ?? 0} مورد
              </p>
            )}
            {preview.summary.branches.map(branch => <p className="break-words text-ink-muted" key={branch.branchId}>
              {branch.name} · {branch.stockLines} صف مخزون
              {branch.stockValue !== undefined && <> · قيمة المخزون <bdi>{stockValueDisplay.format(Number(branch.stockValue))} {preview.summary.currency}</bdi></>}
              {" · "}الخزينة {branch.cash} {preview.summary.currency} · ذمم العملاء {branch.customers} · ذمم الموردين {branch.suppliers}
            </p>)}
          </div>
          {mergedStock.length > 0 && <details className="space-y-2 rounded-lg border border-line p-3 text-sm">
            <summary className="focus-ring cursor-pointer font-semibold">أرصدة مجمّعة من مخازن سهل ({countFormat.format(mergedStock.length)})</summary>
            <ul className="space-y-2">
              {mergedStock.slice(0, 8).map(item => <li key={JSON.stringify([item.branchId, item.code])}>
                <p><bdi>{item.code}</bdi> · {branchNames.get(item.branchId)} · {quantityFormat.format(item.baseUnits)} وحدة أساسية</p>
                <p className="text-xs text-ink-muted">{item.sources?.map(source =>
                  `${source.label} (${quantityFormat.format(source.baseUnits)})`).join("، ")}</p>
              </li>)}
            </ul>
            {mergedStock.length > 8 && <p className="text-xs text-ink-muted">كل الأرصدة المجمّعة تظهر في ملف المطابقة بعد الحفظ.</p>}
          </details>}
          {zeroCostWarning}

          {/* Interactive Edit / Delete / Quick-Fix Staging Table when supported by preload */}
          {fromSahlCatalog && catalogReview ? (
            <SahlCatalogReviewTable
              review={catalogReview}
              fields={fields}
              issueText={issueText}
              selectedUpdateKeys={selectedCatalogUpdateKeys}
              additionsOnly
            />
          ) : api?.getSheetRows && api?.editRows && loaded ? (
            <SahlStagingReviewTable
              api={api}
              inputId={loaded.inputId}
              sheets={loaded.sheets}
              mappings={mappings}
              errors={preview.errors}
              issueText={issueText}
              disabled={busy}
              onDataMutated={handleStagingMutated}
            />
          ) : (
            loaded?.sheets.filter(sheet => sheet.sample.length && mappings.some(mapping => mapping.sheetId === sheet.id)).map((sheet, index) => (
              <details key={sheet.id} open={index === 0 || undefined} className="min-w-0 space-y-2 rounded-lg border border-line px-3 py-2">
                <summary className="focus-ring cursor-pointer truncate text-sm font-semibold" title={sheet.name}>{sheet.name}</summary>
                <div className="max-h-72 overflow-auto rounded-lg border border-line focus-ring" tabIndex={0} role="region" aria-label={"عينة من " + sheet.name}>
                  <table className="w-full border-collapse whitespace-nowrap text-start text-sm">
                    <caption className="sr-only">عينة من الصفوف</caption>
                    <thead className="bg-surface-muted"><tr>
                      <th scope="col" className="px-3 py-2 text-start">الصف</th>
                      {sheet.headers.map((header, column) => <th key={column} scope="col" className="px-3 py-2 text-start">{header || "عمود " + (column + 1)}</th>)}
                    </tr></thead>
                    <tbody>{sheet.sample.map(row => <tr key={row.number} className="border-t border-line">
                      <th scope="row" className="px-3 py-2 text-start">{row.number}</th>
                      {sheet.headers.map((_, column) => <td key={column} className="max-w-64 truncate px-3 py-2" title={row.cells[column]}>{row.cells[column]}</td>)}
                    </tr>)}</tbody>
                  </table>
                </div>
              </details>
            ))
          )}

          {!!preview.errors.length && <div className={issueClass + " space-y-2"}>
            <p role="status" className="font-semibold">{preview.errors.length} صف يحتاج مراجعة</p>
            <ul className="max-h-40 space-y-1 overflow-auto break-words" tabIndex={0} aria-label="أخطاء الصفوف">
              {preview.errors.slice(0, 50).map((issue, index) => <li key={index}>{issue.sheet} · صف {issue.row} · {issueText(issue.code)}</li>)}
            </ul>
            <Button type="button" size="sm" variant="outline" onClick={() => downloadCsv("أخطاء الاستيراد.csv", [
              ["الورقة", "الصف", "الخطأ"], ...preview.errors.map(issue => [csvText(issue.sheet), String(issue.row), issueText(issue.code)]),
            ])}>تنزيل الأخطاء</Button>
            {previewMode === "daily" && <label className="flex gap-2 text-ink">
              <input type="checkbox" className="focus-ring accent-brand-600" checked={confirmSkipped} onChange={event => setConfirmSkipped(event.target.checked)} />
              استيراد الصفوف الصحيحة وتخطّي الصفوف المذكورة
            </label>}
          </div>}
          {!hasImportableRows && <p className="text-sm text-ink-muted">لا توجد صفوف صالحة للاعتماد.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => goTo(sahlAllRecognized || loadedViaMysql ? "files" : "mapping")}>
              {sahlAllRecognized || loadedViaMysql ? "الرجوع للمصدر" : "الرجوع لربط البيانات"}
            </Button>
            <Button type="button" disabled={!canReview} onClick={() => goTo("review")}>متابعة للاعتماد</Button>
          </div>
        </>}

        {step === "review" && <>
          <h2 ref={heading} tabIndex={-1} className={sectionHeading}>{receipt ? "إيصال الدفعة" : "راجع الدفعة قبل الحفظ"}</h2>
          {receipt ? <div className="space-y-3">
            <div role="status" className="space-y-1 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-sm">
              <p className="flex items-center gap-2 font-bold"><Check aria-hidden="true" className="h-4 w-4 text-emerald-600" />تم حفظ الدفعة</p>
              <p className="break-all">رقم الإيصال <bdi>{receipt.id}</bdi></p>
              <p className="break-all">النسخة الاحتياطية <bdi>{receipt.backupName}</bdi></p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => downloadCsv(receipt.mode === "migration" ? "مطابقة الترحيل.csv" : "مطابقة الاستيراد.csv", [
                ["الدفعة", receipt.id], [receipt.mode === "migration" ? "تاريخ بداية الأرصدة" : "تاريخ الاستيراد", receipt.summary.date], ["العملة", receipt.summary.currency],
                ...Object.entries(receipt.summary.counts).map(([kind, count]) => [kind, String(count)]),
                ["الفرع", "الخزينة", "ذمم العملاء", "ذمم الموردين"],
                ...receipt.summary.branches.map(branch => [csvText(branch.name), String(branch.cash), String(branch.customers), String(branch.suppliers)]),
                ["الصنف", "العبوات أو الوحدات", "المفردات", "القطع"],
                ...receipt.summary.stock.map(item => [csvText(item.code), String(item.quantity), String(item.looseQuantity ?? 0), String(item.baseUnits)]),
                ...(receipt.summary.branchStock ? [
                  ["الفرع", "قيمة المخزون"],
                  ...receipt.summary.branches.map(branch => [csvText(branch.name), stockValueCsv.format(Number(branch.stockValue ?? 0))]),
                  ["الفرع", "الصنف", "العبوات أو الوحدات", "المفردات", "القطع", "متوسط التكلفة الافتتاحية للوحدة أو العبوة"],
                  ...receipt.summary.branchStock.map(item => [
                    csvText(branchNames.get(item.branchId) ?? item.branchId), csvText(item.code), String(item.quantity), String(item.looseQuantity),
                    String(item.baseUnits), String(item.openingUnitCost),
                  ]),
                ] : []),
                ...(receipt.summary.branchStock?.some(item => item.sources?.length) ? [
                  ["الفرع", "الصنف", "مخزن سهل", "الوحدات الأساسية قبل الدمج"],
                  ...receipt.summary.branchStock.flatMap(item => (item.sources ?? []).map(source => [
                    csvText(branchNames.get(item.branchId) ?? item.branchId), csvText(item.code), csvText(source.label), String(source.baseUnits),
                  ])),
                ] : []),
                ...(receipt.summary.zeroCostStock?.length ? [
                  ["الفرع", "صنف بتكلفة صفر", "الوحدات الأساسية"],
                  ...receipt.summary.zeroCostStock.map(item => [
                    csvText(branchNames.get(item.branchId) ?? item.branchId), csvText(item.code), String(item.baseUnits),
                  ]),
                ] : []),
              ])}>تنزيل المطابقة</Button>
              <Button type="button" variant="outline" onClick={() => {
                localStorage.removeItem(pendingKey);
                if (localStorage.getItem(legacyPendingKey) === recoveredLegacyId.current) localStorage.removeItem(legacyPendingKey);
                setReceipt(undefined);
                resetBatch();
              }}>دفعة جديدة</Button>
              <Button type="button" onClick={() => window.location.reload()}>تحديث بيانات البرنامج</Button>
            </div>
          </div> : preview && <>
            {zeroCostWarning}
            <dl className="space-y-2 rounded-lg border border-line p-3 text-sm">
              <div className="flex gap-2"><dt className="font-semibold">المسار</dt><dd>{fromSahlCatalog ? "مطابقة وإضافة/تحديث الأصناف والعملاء والموردين من سهل" : loadedViaMysql ? "نقل مباشر من قاعدة بيانات سهل (قراءة فقط)" : sahlOnlyParties ? "إضافة عملاء وموردين من سهل" : mode === "daily" ? "استيراد يومي" : "نقل من نظام آخر"}</dd></div>
              <div className="flex gap-2"><dt className="font-semibold">المصدر</dt><dd>{loadedViaMysql ? <>قاعدة بيانات سهل (MySQL) · <bdi>{mysqlSourceDatabase}</bdi></> : loadedDiscoveredNames.length > 0 ? `${countFormat.format(loadedDiscoveredNames.length)} ملف (مكتشف تلقائياً)` : `${countFormat.format(files.length)} ملف`}</dd></div>
              {previewMode === "migration" && <div className="flex gap-2"><dt className="font-semibold">تاريخ بداية الأرصدة</dt><dd>{formatOpeningDate(preview.summary.date)}</dd></div>}
              <div className="flex gap-2"><dt className="font-semibold">السجلات</dt><dd>{preview.summary.counts.products ?? 0} منتج · {preview.summary.counts.customers ?? 0} عميل · {preview.summary.counts.suppliers ?? 0} مورد</dd></div>
              {preview.summary.updatedCounts && Object.values(preview.summary.updatedCounts).some(c => c > 0) && (
                <div className="flex gap-2"><dt className="font-semibold">التحديثات المعتمدة</dt><dd>{preview.summary.updatedCounts.products ?? 0} منتج · {preview.summary.updatedCounts.customers ?? 0} عميل · {preview.summary.updatedCounts.suppliers ?? 0} مورد</dd></div>
              )}
              {previewMode === "migration" && <div className="flex gap-2"><dt className="font-semibold">الخزينة</dt><dd>{preview.summary.cash} {preview.summary.currency}</dd></div>}
              {!!preview.errors.length && <div className="flex gap-2"><dt className="font-semibold">الصفوف التي ستُتخطّى</dt><dd>{preview.errors.length}</dd></div>}
            </dl>
            <p className="text-sm text-ink-muted">يُنشئ البرنامج نسخة احتياطية مشفّرة قبل حفظ الدفعة.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => goTo("preview")}>الرجوع للمعاينة</Button>
              <Button type="button" disabled={!canReview} onClick={() => void commit()}>اعتماد الدفعة</Button>
            </div>
          </>}
        </>}
        {busy && <p role="status" className="text-sm text-ink-muted">جارٍ معالجة الدفعة…</p>}
        {activeStoreBlocksOpening && <div className={issueClass + " space-y-2"}>
          <p role="alert">ترحيل الكميات والأرصدة الافتتاحية يحتاج متجر PartFlow جديد. في المتجر الحالي تقدر تراجع إضافة الأصناف والعملاء والموردين الجدد.</p>
          {!!availableCatalogMappings.length && <Button type="button" onClick={() => void previewCatalogOnly()}>
            راجع الأصناف والعملاء والموردين فقط
          </Button>}
        </div>}
        {error && !activeStoreBlocksOpening && <p role="alert" className={issueClass}>{error}</p>}
      </fieldset>
      <ConfirmDialog open={!!discardAction} title="تغيير الدفعة الحالية"
        message="سيؤدي هذا إلى حذف ربط الأعمدة والفروع والمعاينة الحالية. هل تريد المتابعة؟"
        confirmText="متابعة وتغيير الدفعة" variant="danger"
        onClose={() => setDiscardAction(undefined)}
        onConfirm={() => {
          discardAction?.();
          setDiscardAction(undefined);
        }}
      />
    </>
  );
}
