import { useContext, useEffect, useRef, useState } from "react";
import { Cloud, Database, Download, FileSpreadsheet, FolderInput, FolderOpen, KeyRound, RotateCcw, Upload } from "lucide-react";
import { PageHeader } from "../components/layout/AppLayout";
import { Card, CardBody } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Field, Input, Select } from "../components/ui/Input";
import { ConfirmDialog, Dialog } from "../components/ui/Dialog";
import { useToast } from "../components/ui/Toast";
import { PaidFeatureNotice } from "../components/PaidFeatureNotice";
import { DataImportPanel } from "../features/dataImport/DataImportPanel";
import { useApp } from "../store/AppContext";
import { HydrationContext } from "../store/HydrationContext";
import { cloudArchiveErrorMessage } from "../lib/cloudArchive";
import { lsGet } from "../lib/storage";
import { useFeatures } from "../lib/useFeatures";
import type { Settings } from "../types";

const destinations = [
  { id: "backup", label: "النسخ الاحتياطي", icon: Database },
  { id: "restore", label: "استعادة نسخة", icon: RotateCcw },
  { id: "export", label: "التصدير", icon: Download },
  { id: "import", label: "استيراد يومي", icon: Upload },
  { id: "migration", label: "نقل من نظام آخر", icon: FolderInput },
] as const;
const exports = { products: "المنتجات", customers: "العملاء", suppliers: "الموردين", sales: "المبيعات", purchases: "المشتريات" } as const;
const exportCollections = ["customers", "salesInvoices", "purchaseInvoices"] as const;
type Destination = typeof destinations[number]["id"];
type ExportKind = keyof typeof exports;
type RestoreTarget = "file" | "internal" | "cloud";
type LocalArchive = { file: File; protected: boolean; createdAt?: string; version?: string };
type CloudStatus = { featureLicensed: boolean; serviceAvailable: boolean; configured: boolean; lastArchivedAt: string | null; lastError: { message: string; at: string } | null };
type CloudPreview = { keyCount: number; capturedAt?: string | null; appVersion?: string | null };

const dateTime = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" });
const moment = (date?: string | null) => date && Number.isFinite(Date.parse(date)) ? dateTime.format(Date.parse(date)) : "غير متاح";
const cloudFailure = (code?: string) => cloudArchiveErrorMessage(code ?? "", "تعذّر الاتصال بخدمة النسخ السحابي. جرّب مرة أخرى.");
const failureClass = "rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-sm text-amber-800 dark:text-amber-200";

function migrationLink() {
  return new URLSearchParams(window.location.hash.split("?")[1]).get("mode") === "migration";
}

export function BackupAndRestorePage() {
  const { settings, updateSettings, exportBackup, importBackup, exportToExcel, currentUser, auditLogs } = useApp();
  const toast = useToast();
  const { isEnabled } = useFeatures();
  const hydration = useContext(HydrationContext);
  const hydrate = hydration?.hydrateCollections;
  const [destination, setDestination] = useState<Destination>(() => migrationLink() ? "migration" : "backup");
  const [source, setSource] = useState<"file" | "cloud">("file");
  const [importDraft, setImportDraft] = useState(false);
  const [migrationDraft, setMigrationDraft] = useState(false);
  const [backupPassphrase, setBackupPassphrase] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupResult, setBackupResult] = useState<{ ok: boolean; at: string; text: string }>();
  const [exportResult, setExportResult] = useState<Partial<Record<ExportKind, { ok: boolean; text: string }>>>({});
  const [exportLoading, setExportLoading] = useState(false);
  const [exportLoadError, setExportLoadError] = useState(false);
  const [localArchive, setLocalArchive] = useState<LocalArchive>();
  const [localReading, setLocalReading] = useState(false);
  const localRead = useRef(0);
  const [localPassphrase, setLocalPassphrase] = useState("");
  const [restoreTarget, setRestoreTarget] = useState<RestoreTarget>();
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState("");
  const [restoreDone, setRestoreDone] = useState(false);
  const [cloudArchive, setCloudArchive] = useState<CloudStatus>();
  const [cloudStatusError, setCloudStatusError] = useState(false);
  const [cloudArchiveBusy, setCloudArchiveBusy] = useState(false);
  const [cloudArchiveRefreshKey, setCloudArchiveRefreshKey] = useState(0);
  const [cloudPassphraseDialogOpen, setCloudPassphraseDialogOpen] = useState(false);
  const [cloudAccountPassword, setCloudAccountPassword] = useState("");
  const [cloudPassphrase, setCloudPassphrase] = useState("");
  const [cloudPassphraseConfirm, setCloudPassphraseConfirm] = useState("");
  const [cloudPassphraseError, setCloudPassphraseError] = useState("");
  const [cloudRestorePassphrase, setCloudRestorePassphrase] = useState("");
  const [cloudRestorePreview, setCloudRestorePreview] = useState<CloudPreview>();
  const owner = currentUser?.role === "owner";
  const cloudReady = owner && cloudArchive?.featureLicensed && cloudArchive.serviceAvailable;
  const cloudApi = window.desktopAPI?.license;
  const localFile = useRef<HTMLInputElement>(null);
  const excelEnabled = isEnabled("excelExport");

  useEffect(() => {
    function followMigrationLink() {
      if (migrationLink()) setDestination("migration");
    }
    window.addEventListener("hashchange", followMigrationLink);
    return () => window.removeEventListener("hashchange", followMigrationLink);
  }, []);

  useEffect(() => {
    const read = window.desktopAPI?.license?.getCloudArchiveStatus;
    if (!owner || !read) {
      setCloudArchive(undefined);
      return;
    }
    let active = true;
    setCloudStatusError(false);
    void read().then(result => {
      if (!active) return;
      if (result.ok) setCloudArchive(result);
      else setCloudStatusError(true);
    }).catch(() => { if (active) setCloudStatusError(true); });
    return () => { active = false; };
  }, [owner, currentUser?.id, cloudArchiveRefreshKey]);

  useEffect(() => {
    if (destination !== "export" || !hydrate || !excelEnabled) return;
    let active = true;
    setExportLoading(true);
    setExportLoadError(false);
    void hydrate(exportCollections, true).then(ok => {
      if (active) setExportLoadError(!ok);
    }).catch(() => {
      if (active) setExportLoadError(true);
    }).finally(() => {
      if (active) setExportLoading(false);
    });
    return () => { active = false; };
  }, [destination, hydrate, excelEnabled]);

  async function saveCloudPassphrase() {
    if (cloudPassphrase.length < 12) {
      setCloudPassphraseError("كلمة سر النسخة يجب ألا تقل عن 12 حرفًا");
      return;
    }
    if (cloudPassphrase !== cloudPassphraseConfirm) {
      setCloudPassphraseError("تأكيد كلمة السر غير مطابق");
      return;
    }
    const api = cloudApi?.setCloudArchivePassphrase;
    if (!api || cloudArchiveBusy) return;
    setCloudArchiveBusy(true);
    setCloudPassphraseError("");
    try {
      const result = await api(cloudAccountPassword, cloudPassphrase);
      if (!result.ok) {
        setCloudPassphraseError(cloudFailure(result.error));
        return;
      }
      setCloudPassphraseDialogOpen(false);
      setCloudAccountPassword("");
      setCloudPassphrase("");
      setCloudPassphraseConfirm("");
      toast.success("تم تفعيل النسخة السحابية");
    } catch {
      setCloudPassphraseError(cloudFailure());
    } finally {
      setCloudArchiveBusy(false);
      setCloudArchiveRefreshKey(key => key + 1);
    }
  }

  function openCloudPassphrase() {
    setCloudPassphraseError("");
    setCloudAccountPassword("");
    setCloudPassphrase("");
    setCloudPassphraseConfirm("");
    setCloudPassphraseDialogOpen(true);
  }

  async function runCloudArchiveSync() {
    const sync = cloudApi?.syncCloudArchiveNow;
    if (!sync || cloudArchiveBusy) return;
    setCloudArchiveBusy(true);
    try {
      const result = await sync();
      if (result.ok) toast.success(result.skipped ? "النسخة السحابية محدّثة بالفعل" : "تم رفع نسخة سحابية جديدة");
      else toast.error(cloudFailure(result.error));
    } catch {
      toast.error(cloudFailure());
    } finally {
      setCloudArchiveBusy(false);
      setCloudArchiveRefreshKey(key => key + 1);
    }
  }

  async function createLocalBackup() {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupResult(undefined);
    try {
      const ok = await exportBackup(backupPassphrase.trim() || undefined);
      setBackupResult({ ok, at: new Date().toISOString(), text: ok ? "تم تجهيز النسخة للتنزيل" : "تعذّر تشفير النسخة الاحتياطية" });
    } catch {
      setBackupResult({ ok: false, at: new Date().toISOString(), text: "تعذّر إنشاء النسخة الاحتياطية" });
    } finally {
      setBackupBusy(false);
    }
  }

  async function readLocalArchive(file: File) {
    const request = ++localRead.current;
    setLocalArchive(undefined);
    setLocalPassphrase("");
    setRestoreError("");
    setLocalReading(true);
    try {
      const data = JSON.parse(await file.text());
      const sealed = data?.enc === "aes-256-gcm" && [1, 2, 3].includes(data.v);
      if (!sealed && (!data?.state || !data.version)) throw new Error("invalid_archive");
      if (request === localRead.current) setLocalArchive({
        file, protected: sealed && data.v !== 1,
        createdAt: typeof data.timestamp === "string" ? data.timestamp : undefined,
        version: typeof data.version === "string" || typeof data.version === "number" ? String(data.version) : undefined,
      });
    } catch {
      if (request === localRead.current) setRestoreError("تعذّرت قراءة النسخة. اختر ملف نسخة احتياطية صالحًا.");
    } finally {
      if (request === localRead.current) setLocalReading(false);
    }
  }

  async function previewCloudRestore() {
    const preview = cloudApi?.previewCloudArchiveRestore;
    if (!preview || restoreBusy) return;
    setRestoreBusy(true);
    setRestoreError("");
    setCloudRestorePreview(undefined);
    try {
      const result = await preview(cloudRestorePassphrase);
      if (result.ok) setCloudRestorePreview(result);
      else setRestoreError(cloudFailure(result.error));
    } catch {
      setRestoreError(cloudFailure());
    } finally {
      setRestoreBusy(false);
    }
  }

  async function confirmRestore(target: RestoreTarget) {
    if (restoreBusy) return;
    setRestoreTarget(undefined);
    setRestoreBusy(true);
    setRestoreError("");
    let restored = false;
    try {
      if (target === "cloud") {
        const result = await cloudApi?.restoreCloudArchive(cloudRestorePassphrase);
        restored = Boolean(result?.ok);
        if (!restored) {
          setCloudRestorePreview(undefined);
          setRestoreError(cloudFailure(result && !result.ok ? result.error : undefined));
        }
      } else if (target === "file" && localArchive) {
        restored = await importBackup(localArchive.file, localArchive.protected ? localPassphrase.trim() : undefined);
        if (!restored) setRestoreError(localArchive.protected ? "تعذر فك النسخة — تأكد من كلمة السر" : "فشل استيراد الملف");
      } else if (target === "internal") {
        const data = lsGet<unknown | null>("inventory_auto_backup_internal", null);
        if (data) restored = await importBackup(new File([JSON.stringify(data)], "internal_backup.json", { type: "application/json" }));
        if (!restored) setRestoreError("فشل استيراد النسخة الداخلية");
      }
      if (restored) {
        setRestoreDone(true);
        window.setTimeout(() => window.location.reload(), 900);
      }
    } catch {
      if (target === "cloud") setCloudRestorePreview(undefined);
      setRestoreError("تعذّر تأكيد نتيجة الاستعادة. أعد فتح البرنامج للتحقق من البيانات.");
    } finally {
      if (!restored) setRestoreBusy(false);
    }
  }

  function exportDataset(kind: ExportKind) {
    try {
      exportToExcel(kind);
      setExportResult(prev => ({ ...prev, [kind]: { ok: true, text: "تم تجهيز ملف Excel للتنزيل" } }));
    } catch {
      setExportResult(prev => ({ ...prev, [kind]: { ok: false, text: "تعذّر تجهيز الملف. جرّب مرة أخرى." } }));
    }
  }

  const localDate = [settings.lastBackupDate, settings.lastInternalBackupDate]
    .filter(date => !!date && Number.isFinite(Date.parse(date))).sort().at(-1);
  const localFailure = auditLogs?.find(entry => entry.action === "backup_failed" && (!localDate || entry.timestamp > localDate));
  const exportReady = !exportLoading && !exportLoadError && (!hydration || hydration.areCollectionsLoaded(exportCollections));
  const restoreTitle = restoreTarget === "internal" ? "استعادة من النسخة التلقائية الداخلية" :
    restoreTarget === "cloud" ? "تأكيد الاستعادة من السحابة" : "استعادة نسخة احتياطية";
  const restoreWarning = (restoreTarget === "internal"
    ? "هذا الإجراء سيستبدل كل البيانات الحيّة الحالية بآخر نسخة تلقائية داخلية محفوظة، ولا يمكن التراجع عنه. هل أنت متأكد؟"
    : restoreTarget === "cloud"
      ? "هذه العملية ستستبدل كل بيانات المتجر الحالية بالنسخة السحابية المحددة."
      : "هذا الإجراء سيستبدل كل البيانات الحالية بالبيانات الموجودة في الملف، ولا يمكن التراجع عنه. هل أنت متأكد؟")
    + (importDraft || migrationDraft ? " ستُفقد أيضًا دفعات الاستيراد أو النقل غير المعتمدة." : "");

  return (
    <div dir="rtl" className="mx-auto max-w-[84rem] space-y-4">
      <PageHeader title="النسخ الاحتياطي والاسترداد" description="إدارة نسخ المتجر ونقل بياناته"
        actions={destination !== "migration" && (
          <Button type="button" disabled={restoreBusy} onClick={() => setDestination("migration")}>
            <FolderInput className="h-4 w-4" aria-hidden="true" /> الانتقال من سهل
          </Button>
        )}
      />
      <nav aria-label="مهام إدارة البيانات" className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface-muted p-1">
        {destinations.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={destination === id} disabled={restoreBusy}
            onClick={() => setDestination(id)}
            className={"focus-ring flex min-h-11 flex-[1_0_auto] items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold " +
              (destination === id ? "bg-brand-600 text-white" : "text-ink-muted hover:bg-surface hover:text-ink")}>
            <Icon aria-hidden="true" className="h-4 w-4 shrink-0" /> {label}
          </button>
        ))}
      </nav>

      {destination === "backup" && (
        <section aria-label="مساحة عمل النسخ الاحتياطي" className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,.46fr)]">
          <Card className="divide-y divide-line">
            <CardBody className="space-y-3">
              <h2 className="flex items-center gap-2 font-bold text-ink"><Database className="h-4 w-4 text-brand-600" aria-hidden="true" /> نسخة محلية</h2>
              <p className="text-sm text-ink-muted">نزّل نسخة كاملة من بيانات المتجر للاحتفاظ بها أو نقلها.</p>
              <details className="text-sm">
                <summary className="focus-ring w-fit cursor-pointer font-semibold text-ink">حماية النسخة بكلمة سر</summary>
                <div className="mt-2 max-w-sm">
                  <Field label="كلمة سر النسخة (اختياري)">
                    <Input aria-label="كلمة سر النسخة (اختياري)" type="password" value={backupPassphrase} onChange={event => setBackupPassphrase(event.target.value)} autoComplete="new-password" />
                  </Field>
                </div>
              </details>
              <Button type="button" disabled={backupBusy} onClick={() => void createLocalBackup()}>
                <Download aria-hidden="true" className="h-4 w-4" /> {backupBusy ? "جارٍ تجهيز النسخة…" : "تنزيل نسخة احتياطية"}
              </Button>
              {backupResult && <p className={backupResult.ok ? "text-sm text-ink" : failureClass} role={backupResult.ok ? "status" : "alert"}>{backupResult.text}</p>}
            </CardBody>
            {owner && <CardBody className="space-y-3">
              <h2 className="flex items-center gap-2 font-bold text-ink"><Cloud className="h-4 w-4 text-brand-600" aria-hidden="true" /> النسخ السحابي</h2>
              {cloudStatusError ? <p role="status" className={failureClass}>{cloudFailure()}</p>
                : !cloudArchive && cloudApi?.getCloudArchiveStatus ? <p role="status" className="text-sm text-ink-muted">جارٍ فحص حالة النسخ السحابي…</p>
                : cloudArchive && !cloudArchive.featureLicensed ? <PaidFeatureNotice title="النسخ السحابي" featureKey="cloudBackup" />
                : !cloudReady ? <p className={failureClass}>خدمة السحابة غير متاحة في هذا الإصدار.</p>
                : <p className="text-sm text-ink-muted">{cloudArchive?.configured ? "الرفع التلقائي مفعّل. يُفحص كل نصف ساعة." : "فعّل النسخ السحابي باستخدام كلمة سر خاصة بالنسخة."}</p>}
              {cloudStatusError && <Button type="button" size="sm" variant="outline" onClick={() => setCloudArchiveRefreshKey(key => key + 1)}>فحص الحالة مجددًا</Button>}
              {cloudReady && <div className="flex flex-wrap gap-2">
                {cloudArchive.configured && <Button type="button" disabled={cloudArchiveBusy} onClick={() => void runCloudArchiveSync()}>
                  <Upload aria-hidden="true" className="h-4 w-4" /> {cloudArchiveBusy ? "جارٍ الرفع…" : "رفع نسخة الآن"}
                </Button>}
                <Button type="button" variant="outline" disabled={cloudArchiveBusy} onClick={openCloudPassphrase}>
                  <KeyRound aria-hidden="true" className="h-4 w-4" /> {cloudArchive.configured ? "تغيير كلمة سر النسخة" : "تفعيل النسخ السحابي"}
                </Button>
              </div>}
            </CardBody>}
            <CardBody>
              <details>
                <summary className="focus-ring cursor-pointer rounded-lg text-sm font-bold text-ink">
                  جدولة النسخ المحلي <span className="ms-2 font-normal text-ink-muted">{settings.autoBackupEnabled && isEnabled("advancedSecurity") ? "مفعّلة" : "متوقفة"}</span>
                </summary>
                <div className="mt-4 space-y-3">
                  {!isEnabled("advancedSecurity") && <PaidFeatureNotice title="النسخ الاحتياطي التلقائي" featureKey="advancedSecurity" />}
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="focus-ring h-4 w-4 accent-brand-600" disabled={!isEnabled("advancedSecurity")}
                      checked={isEnabled("advancedSecurity") && settings.autoBackupEnabled}
                      onChange={event => updateSettings({ autoBackupEnabled: event.target.checked })} />
                    تفعيل النسخ التلقائي
                  </label>
                  <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
                    <Field label="تكرار النسخ">
                      <Select aria-label="تكرار النسخ" value={settings.autoBackupFrequency ?? "daily"} disabled={!isEnabled("advancedSecurity")}
                        onChange={event => updateSettings({ autoBackupFrequency: event.target.value as Settings["autoBackupFrequency"] })}>
                        <option value="daily">يوميًا</option><option value="weekly">أسبوعيًا</option><option value="monthly">كل 30 يومًا</option>
                      </Select>
                    </Field>
                    <div className="min-w-0">
                      <p className="mb-1 text-xs text-ink-muted">مجلد النسخ</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 break-all text-sm text-ink" dir={settings.backupPath ? "ltr" : undefined}>{settings.backupPath || "لم يُحدّد مجلد"}</span>
                        <Button size="sm" type="button" variant="outline" disabled={!isEnabled("advancedSecurity") || !window.desktopAPI?.backup?.selectDirectory}
                          onClick={async () => {
                            try {
                              const path = await window.desktopAPI?.backup?.selectDirectory();
                              if (path) updateSettings({ backupPath: path });
                            } catch {
                              toast.error("تعذّر اختيار المجلد");
                            }
                          }}><FolderOpen className="h-4 w-4" aria-hidden="true" /> اختيار مجلد</Button>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-ink-muted">يفحص الاستحقاق عند التشغيل ثم كل 30 دقيقة أثناء بقاء البرنامج مفتوحًا.</p>
                </div>
              </details>
            </CardBody>
          </Card>
          <aside className="rounded-xl border border-line bg-surface p-4" aria-label="حالة النسخ">
            <h2 className="font-bold text-ink">آخر نسخ ناجحة</h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div><dt className="text-ink-muted">محليًا</dt><dd className="mt-0.5 font-semibold text-ink">{moment(localDate)}</dd></div>
              {owner && <div className="border-t border-line pt-3">
                <dt className="text-ink-muted">على السحابة</dt><dd className="mt-0.5 font-semibold text-ink">{moment(cloudArchive?.lastArchivedAt)}</dd>
              </div>}
            </dl>
            {(localFailure || backupResult?.ok === false) && <div className={failureClass + " mt-3"}>
              <p className="font-semibold">تعذّر إنشاء نسخة محلية</p>
              <p>{moment(backupResult?.ok === false ? backupResult.at : localFailure?.timestamp)}</p>
              <p className="mt-1">راجع مجلد النسخ ثم أعد المحاولة.</p>
            </div>}
            {owner && cloudArchive?.lastError && <div role="status" className={failureClass + " mt-3"}>
              <p className="font-semibold">فشلت آخر محاولة رفع</p>
              <p>{moment(cloudArchive.lastError.at)}</p>
              <p className="mt-1">{cloudFailure(cloudArchive.lastError.message)}</p>
            </div>}
          </aside>
        </section>
      )}

      {destination === "restore" && (
        <section aria-label="مساحة عمل الاستعادة" className="max-w-4xl">
          <Card><CardBody className="space-y-4">
            <h2 className="font-bold text-ink">اختر مصدر النسخة</h2>
            <div className="flex flex-wrap gap-2" role="group" aria-label="مصدر النسخة">
              <Button type="button" variant={source === "file" ? "primary" : "outline"} aria-pressed={source === "file"} disabled={restoreBusy}
                onClick={() => { setSource("file"); setRestoreError(""); }}>ملف محلي</Button>
              {owner && <Button type="button" variant={source === "cloud" ? "primary" : "outline"} aria-pressed={source === "cloud"} disabled={restoreBusy}
                onClick={() => { setSource("cloud"); setRestoreError(""); }}>السحابة</Button>}
            </div>
            {source === "file" ? <>
              <input ref={localFile} type="file" accept=".json,.hwbak" hidden
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void readLocalArchive(file);
                }} />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" disabled={restoreBusy || localReading} onClick={() => localFile.current?.click()}>
                  <FolderOpen className="h-4 w-4" aria-hidden="true" /> {localArchive ? "استبدال الملف" : "اختيار ملف النسخة"}
                </Button>
                {localReading && <span role="status" className="text-sm text-ink-muted">جارٍ فحص الملف…</span>}
              </div>
              {localArchive && <>
                <dl className="space-y-1 rounded-lg border border-line bg-surface-muted/40 p-3 text-sm">
                  <div><dt className="text-ink-muted">الملف المختار</dt><dd className="break-all font-semibold"><bdi>{localArchive.file.name}</bdi></dd></div>
                  <div className="flex gap-2"><dt>الحجم</dt><dd>{new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 }).format(localArchive.file.size / 1024)} كيلوبايت</dd></div>
                  {localArchive.createdAt && <div className="flex gap-2"><dt>تاريخ النسخة</dt><dd>{moment(localArchive.createdAt)}</dd></div>}
                  {localArchive.version && <div className="flex gap-2"><dt>إصدار النسخة</dt><dd><bdi>{localArchive.version}</bdi></dd></div>}
                </dl>
                {localArchive.protected && <div className="max-w-sm"><Field label="كلمة سر النسخة المحلية">
                  <Input aria-label="كلمة سر النسخة المحلية" type="password" value={localPassphrase} disabled={restoreBusy}
                    onChange={event => { setLocalPassphrase(event.target.value); setRestoreError(""); }} autoComplete="off" />
                </Field></div>}
                <Button type="button" variant="outline" disabled={restoreBusy || (localArchive.protected && !localPassphrase.trim())}
                  onClick={() => setRestoreTarget("file")}>متابعة للاستعادة</Button>
              </>}
              <div className="border-t border-line pt-3">
                <Button type="button" variant="outline" size="sm" disabled={restoreBusy} onClick={() => {
                  if (lsGet<unknown | null>("inventory_auto_backup_internal", null)) setRestoreTarget("internal");
                  else setRestoreError("لا توجد نسخة تلقائية مخزنة حالياً");
                }}>استعادة من النسخة التلقائية الداخلية</Button>
              </div>
            </> : !cloudArchive && cloudApi?.getCloudArchiveStatus && !cloudStatusError ? (
              <p role="status" className="text-sm text-ink-muted">جارٍ فحص حالة النسخة السحابية…</p>
            ) : !cloudReady ? (
              <p className={failureClass}>{cloudStatusError ? cloudFailure() : "الاستعادة من السحابة غير متاحة حاليًا."}</p>
            ) : <>
              <div className="max-w-sm"><Field label="كلمة سر النسخة السحابية">
                <Input aria-label="كلمة سر النسخة السحابية" type="password" value={cloudRestorePassphrase} disabled={restoreBusy}
                  onChange={event => { setCloudRestorePassphrase(event.target.value); setCloudRestorePreview(undefined); setRestoreError(""); }} autoComplete="off" />
              </Field></div>
              {cloudRestorePreview && <dl className="space-y-1 rounded-lg border border-line bg-surface-muted/40 p-3 text-sm">
                <div className="flex gap-2"><dt>تاريخ النسخة</dt><dd>{moment(cloudRestorePreview.capturedAt)}</dd></div>
                {cloudRestorePreview.appVersion && <div className="flex gap-2"><dt>إصدار التطبيق</dt><dd><bdi>{cloudRestorePreview.appVersion}</bdi></dd></div>}
                <div className="flex gap-2"><dt>مجموعات البيانات</dt><dd>{cloudRestorePreview.keyCount}</dd></div>
              </dl>}
              {cloudRestorePreview ? <Button type="button" variant="outline" disabled={restoreBusy || cloudArchiveBusy} onClick={() => setRestoreTarget("cloud")}>متابعة للاستعادة</Button>
                : <Button type="button" disabled={restoreBusy || cloudArchiveBusy || !cloudRestorePassphrase} onClick={() => void previewCloudRestore()}>معاينة النسخة</Button>}
            </>}
            {restoreError && <p role="alert" className={failureClass}>{restoreError}</p>}
            {restoreBusy && <p role="status" className="text-sm text-ink-muted">{restoreDone ? "تمت الاستعادة. جارٍ إعادة فتح الواجهة…" : "جارٍ تنفيذ العملية…"}</p>}
          </CardBody></Card>
        </section>
      )}

      {destination === "export" && (
        <section aria-label="مساحة عمل التصدير" className="max-w-4xl">
          <Card><CardBody className="space-y-3">
            <h2 className="font-bold text-ink">تصدير جداول Excel</h2>
            {!excelEnabled ? <PaidFeatureNotice title="تصدير البيانات إلى Excel" featureKey="excelExport" /> : <>
              {exportLoading && <p role="status" className="text-sm text-ink-muted">جارٍ تحميل البيانات للتصدير…</p>}
              {exportLoadError && <p role="alert" className={failureClass}>تعذّر تحميل البيانات. افتح التصدير مجددًا للمحاولة.</p>}
              <ul className="divide-y divide-line">
                {(Object.entries(exports) as [ExportKind, string][]).map(([kind, label]) => (
                  <li key={kind} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <span className="flex items-center gap-2 text-sm font-semibold"><FileSpreadsheet className="h-4 w-4 text-brand-600" aria-hidden="true" />{label}</span>
                      {exportResult[kind] && <p role={exportResult[kind]?.ok ? "status" : "alert"} className="mt-1 text-xs text-ink-muted">{exportResult[kind]?.text}</p>}
                    </div>
                    <Button type="button" variant="outline" size="sm" disabled={!exportReady} aria-label={"تصدير Excel — " + label} onClick={() => exportDataset(kind)}>
                      <Download className="h-4 w-4" aria-hidden="true" /> تصدير Excel
                    </Button>
                  </li>
                ))}
              </ul>
            </>}
          </CardBody></Card>
        </section>
      )}

      <section hidden={destination !== "import"} aria-label="مساحة عمل الاستيراد اليومي">
        <Card><CardBody>
          {isEnabled("dataImport") ? <DataImportPanel mode="daily" onDraftChange={setImportDraft} />
            : destination === "import" && <PaidFeatureNotice title="استيراد البيانات" featureKey="dataImport" />}
        </CardBody></Card>
      </section>

      <section hidden={destination !== "migration"} aria-label="مساحة عمل النقل من نظام آخر">
        <Card><CardBody>
          {isEnabled("dataImport") ? <DataImportPanel mode="migration" onDraftChange={setMigrationDraft} />
            : destination === "migration" && <PaidFeatureNotice title="نقل من نظام آخر" featureKey="dataImport" />}
        </CardBody></Card>
      </section>

      {/* Cloud passphrase setup */}
      <Dialog
        open={cloudPassphraseDialogOpen}
        onClose={() => setCloudPassphraseDialogOpen(false)}
        title={cloudArchive?.configured ? "تغيير كلمة سر النسخة السحابية" : "تفعيل النسخة السحابية"}
      >
        <div className="space-y-4" dir="rtl">
          <Field label="كلمة مرور حسابك">
            <Input
              type="password"
              value={cloudAccountPassword}
              onChange={(e) => setCloudAccountPassword(e.target.value)}
              placeholder="للتأكيد"
              autoComplete="current-password"
            />
          </Field>
          <Field label="كلمة سر النسخة السحابية (12 حرف على الأقل)">
            <Input
              type="password"
              value={cloudPassphrase}
              onChange={(e) => setCloudPassphrase(e.target.value)}
              placeholder="كلمة سر قوية ومميزة"
              autoComplete="new-password"
            />
          </Field>
          <Field label="تأكيد كلمة سر النسخة">
            <Input
              type="password"
              value={cloudPassphraseConfirm}
              onChange={(e) => setCloudPassphraseConfirm(e.target.value)}
              placeholder="أعد كتابة نفس الكلمة"
              autoComplete="new-password"
            />
          </Field>
          {cloudPassphraseError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {cloudPassphraseError}
            </div>
          )}
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setCloudPassphraseDialogOpen(false)}>
              إلغاء
            </Button>
            <Button onClick={saveCloudPassphrase} disabled={cloudArchiveBusy}>
              حفظ
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Cloud restore */}
      <ConfirmDialog
        open={!!restoreTarget}
        onClose={() => setRestoreTarget(undefined)}
        title={restoreTitle}
        message={restoreWarning}
        confirmText="استبدال كل البيانات"
        variant="danger"
        onConfirm={() => { if (restoreTarget && (restoreTarget !== "cloud" || cloudRestorePreview)) void confirmRestore(restoreTarget); }}
      />
    </div>
  );
}
