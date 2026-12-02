import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Ban, CheckCircle2, Eye, ExternalLink, RefreshCw, Send } from "lucide-react";
import { Card, CardBody, CardHeader } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Field, Input, Select } from "../../components/ui/Input";
import { Table, TBody, TD, TH, THead, TR } from "../../components/ui/Table";
import { Dialog } from "../../components/ui/Dialog";
import { useToast } from "../../components/ui/Toast";
import { EInvoiceQrBlock } from "./EInvoiceQrBlock";
import type { EInvoicingDocumentSummary, EInvoicingEnvironment, EInvoicingPlatform, EInvoicingStats } from "../../types";

interface Props {
  branchId: string;
  environment: EInvoicingEnvironment;
  canSubmit: boolean;
  canCancel: boolean;
}

const STATUS_BADGE: Record<string, { label: string; tone: "emerald" | "amber" | "red" | "blue" | "slate" }> = {
  valid: { label: "صحيحة (Valid)", tone: "emerald" },
  cleared: { label: "معتمدة (Cleared)", tone: "emerald" },
  reported: { label: "مبلّغة (Reported)", tone: "emerald" },
  queued: { label: "في الطابور", tone: "amber" },
  submitting: { label: "جارٍ الإرسال", tone: "blue" },
  failed_retryable: { label: "إعادة محاولة", tone: "amber" },
  rejected: { label: "مرفوضة", tone: "red" },
  invalid: { label: "غير صالحة", tone: "red" },
  cancelled: { label: "ملغاة", tone: "slate" },
  draft: { label: "مسودة", tone: "slate" },
};

export function EInvoicingQueuePanel({ branchId, environment, canSubmit, canCancel }: Props) {
  const toast = useToast();
  const [items, setItems] = useState<EInvoicingDocumentSummary[]>([]);
  const [stats, setStats] = useState<EInvoicingStats>({ counts: {}, overdueCount: 0, nearDeadlineCount: 0 });
  const [platformFilter, setPlatformFilter] = useState<"" | EInvoicingPlatform>("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string>("");
  const [detailDoc, setDetailDoc] = useState<EInvoicingDocumentSummary | null>(null);
  const [cancelDoc, setCancelDoc] = useState<EInvoicingDocumentSummary | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const load = useCallback(async () => {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setLoading(true);
    try {
      const res = await window.desktopAPI.integrations.einvoicing.listDocuments({
        branchId: branchId === "all" ? undefined : branchId,
        platform: platformFilter || undefined,
        environment,
        status: statusFilter || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        search: search.trim() || undefined,
        limit: 100,
      });
      if (res.ok) {
        setItems(res.items || []);
        if (res.stats) setStats(res.stats);
      }
    } finally {
      setLoading(false);
    }
  }, [branchId, platformFilter, environment, statusFilter, dateFrom, dateTo, search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRetry(id: string) {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyId(id);
    try {
      const res = await window.desktopAPI.integrations.einvoicing.retry({ documentId: id });
      if (res.ok) toast.success("تم إرسال المستند بنجاح");
      else toast.error("لم يكتمل الإرسال", res.error || "راجع رسالة الرفض");
      await load();
    } finally {
      setBusyId("");
    }
  }

  async function handleCheckStatus(id: string) {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyId(id);
    try {
      const res = await window.desktopAPI.integrations.einvoicing.checkStatus({ documentId: id });
      if (res.ok) toast.success("تم تحديث حالة المستند");
      else toast.error("تعذر الاستعلام عن الحالة", res.error || "");
      await load();
    } finally {
      setBusyId("");
    }
  }

  async function handleBatchSubmit() {
    if (!selectedIds.length || !window.desktopAPI?.integrations?.einvoicing) return;
    setBusyId("batch");
    try {
      const res = await window.desktopAPI.integrations.einvoicing.submitBatch({ documentIds: selectedIds });
      const okCount = (res.results || []).filter((r) => r.ok).length;
      toast.success(`انتهى الإرسال الدفعي (${okCount} / ${selectedIds.length} ناجح)`);
      setSelectedIds([]);
      await load();
    } finally {
      setBusyId("");
    }
  }

  async function handleDrainQueue() {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyId("drain");
    try {
      const res = await window.desktopAPI.integrations.einvoicing.drainQueue();
      toast.success(`تمت معالجة ${res.processed ?? 0} مستند من طابور الإرسال`);
      await load();
    } finally {
      setBusyId("");
    }
  }

  async function handleConfirmCancel() {
    if (!cancelDoc || !cancelReason.trim() || !window.desktopAPI?.integrations?.einvoicing) return;
    setBusyId(cancelDoc.id);
    try {
      const res = await window.desktopAPI.integrations.einvoicing.cancel({
        documentId: cancelDoc.id,
        reason: cancelReason.trim(),
      });
      if (res.ok) {
        toast.success("تم إلغاء الفاتورة لدى مصلحة الضرائب");
        setCancelDoc(null);
        setCancelReason("");
        await load();
      } else if (res.requiresCreditNote) {
        toast.error("ZATCA لا تسمح بالإلغاء المباشر", "أصدر مرتجع / إشعار دائن (381) من صفحة تفاصيل الفاتورة.");
      } else {
        toast.error("تعذر الإلغاء", res.error || "");
      }
    } finally {
      setBusyId("");
    }
  }

  const acceptedCount = (stats.counts.valid || 0) + (stats.counts.cleared || 0) + (stats.counts.reported || 0);
  const pendingCount = (stats.counts.queued || 0) + (stats.counts.failed_retryable || 0) + (stats.counts.submitting || 0);
  const rejectedCount = (stats.counts.rejected || 0) + (stats.counts.invalid || 0);

  return (
    <div className="space-y-4">
      {(stats.overdueCount > 0 || stats.nearDeadlineCount > 0) ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-center gap-3 text-sm text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <div>
            <strong>تنبيه المهلة القانونية: </strong>
            {stats.overdueCount > 0 ? `يوجد ${stats.overdueCount} فاتورة تجاوزت مهلة الإرسال القانونية. ` : ""}
            {stats.nearDeadlineCount > 0 ? `يوجد ${stats.nearDeadlineCount} فاتورة تقترب من انتهاء المهلة (أقل من 6 ساعات).` : ""}
          </div>
        </div>
      ) : null}

      {/* إحصائيات سريعة */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card><CardBody className="py-3"><div className="text-xs text-ink-muted">فواتير معتمدة</div><div className="text-2xl font-bold text-emerald-600">{acceptedCount}</div></CardBody></Card>
        <Card><CardBody className="py-3"><div className="text-xs text-ink-muted">معلقة / بالطابور</div><div className="text-2xl font-bold text-amber-600">{pendingCount}</div></CardBody></Card>
        <Card><CardBody className="py-3"><div className="text-xs text-ink-muted">مرفوضة / تحتاج مراجعة</div><div className="text-2xl font-bold text-rose-600">{rejectedCount}</div></CardBody></Card>
        <Card><CardBody className="py-3"><div className="text-xs text-ink-muted">متأخرة عن المهلة</div><div className="text-2xl font-bold text-rose-700">{stats.overdueCount}</div></CardBody></Card>
      </div>

      <Card>
        <CardHeader
          title="لوحة متابعة وطابور الفواتير الإلكترونية"
          subtitle="مراقبة الإرسال الفردي والدفعي، إعادة المحاولة التلقائية عند انقطاع الإنترنت، وفحص رسائل الرفض"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canSubmit && selectedIds.length > 0 ? (
                <Button size="sm" disabled={Boolean(busyId)} onClick={handleBatchSubmit}>
                  <Send className="w-4 h-4" /> إرسال دفعي ({selectedIds.length})
                </Button>
              ) : null}
              {canSubmit ? (
                <Button size="sm" variant="outline" disabled={Boolean(busyId)} onClick={handleDrainQueue}>
                  <RefreshCw className="w-4 h-4" /> معالجة الطابور الآن
                </Button>
              ) : null}
              <Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}>
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> تحديث
              </Button>
            </div>
          }
        />
        <CardBody className="space-y-4">
          {/* فلاتر */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
            <Input
              placeholder="بحث برقم الفاتورة أو UUID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void load(); }}
            />
            <Select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value as "" | EInvoicingPlatform)}>
              <option value="">كل الجهات (ETA + ZATCA)</option>
              <option value="zatca">السعودية (ZATCA)</option>
              <option value="eta">مصر (ETA)</option>
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">كل الحالات</option>
              <option value="queued">في الطابور</option>
              <option value="failed_retryable">بانتظار إعادة المحاولة</option>
              <option value="cleared">معتمدة (Cleared)</option>
              <option value="reported">مبلّغة (Reported)</option>
              <option value="valid">صحيحة (Valid)</option>
              <option value="rejected">مرفوضة</option>
              <option value="invalid">غير صالحة</option>
              <option value="cancelled">ملغاة</option>
            </Select>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>

          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH className="w-8">
                    <input
                      type="checkbox"
                      checked={items.length > 0 && selectedIds.length === items.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? items.map((i) => i.id) : [])}
                    />
                  </TH>
                  <TH>المستند</TH>
                  <TH>الجهة / النوع</TH>
                  <TH>ICV / UUID</TH>
                  <TH>الحالة</TH>
                  <TH>المحاولات / المهلة</TH>
                  <TH className="text-end">إجراءات</TH>
                </TR>
              </THead>
              <TBody>
                {items.length === 0 ? (
                  <TR>
                    <TD colSpan={7} className="text-center py-8 text-ink-muted">
                      لا توجد مستندات ضريبية مطابقة للفلاتر الحالية
                    </TD>
                  </TR>
                ) : items.map((doc) => {
                  const badge = STATUS_BADGE[doc.status] || { label: doc.status, tone: "slate" as const };
                  const isAccepted = ["valid", "cleared", "reported"].includes(doc.status);
                  return (
                    <TR key={doc.id}>
                      <TD>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(doc.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, doc.id] : prev.filter((x) => x !== doc.id),
                            )
                          }
                        />
                      </TD>
                      <TD>
                        <div className="font-semibold text-ink">{doc.sourceNumber || doc.sourceId}</div>
                        <div className="text-xs text-ink-muted">
                          {doc.docType === "credit_note" ? "إشعار دائن" : "فاتورة"} • {doc.createdAt.slice(0, 10)}
                        </div>
                      </TD>
                      <TD>
                        <Badge tone={doc.platform === "zatca" ? "blue" : "indigo"}>{doc.platform.toUpperCase()}</Badge>
                        <div className="text-xs text-ink-muted mt-1">{doc.docSubtype}</div>
                      </TD>
                      <TD>
                        {doc.icv ? <div className="text-xs font-mono">ICV #{doc.icv}</div> : null}
                        {doc.uuid ? (
                          <div className="text-xs font-mono text-ink-muted truncate max-w-[160px]" dir="ltr" title={doc.uuid}>
                            {doc.uuid}
                          </div>
                        ) : <span className="text-xs text-ink-faint">—</span>}
                      </TD>
                      <TD>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                        {doc.errors?.[0]?.message ? (
                          <div className="text-xs text-rose-600 mt-1 max-w-[220px] truncate" title={doc.errors[0].message}>
                            {doc.errors[0].message}
                          </div>
                        ) : null}
                      </TD>
                      <TD>
                        <div className="text-xs">محاولات: {doc.attempts}</div>
                        {doc.deadlineAt ? (
                          <div className="text-[11px] text-ink-muted" dir="ltr">
                            مهلة: {doc.deadlineAt.slice(0, 16).replace("T", " ")}
                          </div>
                        ) : null}
                      </TD>
                      <TD className="text-end">
                        <div className="flex items-center justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => setDetailDoc(doc)} title="التفاصيل وQR">
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          {canSubmit && !isAccepted && doc.status !== "cancelled" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === doc.id}
                              onClick={() => void handleRetry(doc.id)}
                              title="إرسال / إعادة محاولة"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </Button>
                          ) : null}
                          {doc.platform === "eta" && doc.uuid ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === doc.id}
                              onClick={() => void handleCheckStatus(doc.id)}
                              title="فحص الحالة من ETA"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </Button>
                          ) : null}
                          {canCancel && doc.platform === "eta" && isAccepted ? (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busyId === doc.id}
                              onClick={() => setCancelDoc(doc)}
                              title="إلغاء ضمن المهلة"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </div>
        </CardBody>
      </Card>

      {/* معاينة التفاصيل والرفض وQR */}
      <Dialog
        open={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={`تفاصيل المستند الضريبي ${detailDoc?.sourceNumber || ""}`}
        width="lg"
      >
        {detailDoc ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><span className="text-ink-muted">الجهة:</span> <strong>{detailDoc.platform.toUpperCase()} ({detailDoc.environment})</strong></div>
              <div><span className="text-ink-muted">الحالة:</span> <strong>{detailDoc.status}</strong></div>
              <div className="col-span-2 font-mono text-xs break-all" dir="ltr">UUID: {detailDoc.uuid || "—"}</div>
              {detailDoc.submissionId ? (
                <div className="col-span-2 font-mono text-xs break-all" dir="ltr">Submission ID: {detailDoc.submissionId}</div>
              ) : null}
              {detailDoc.verificationUrl ? (
                <div className="col-span-2">
                  <a
                    href={detailDoc.verificationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> رابط التحقق الرسمي على بوابة الضرائب
                  </a>
                </div>
              ) : null}
            </div>

            {detailDoc.errors?.length ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 space-y-1">
                <div className="text-xs font-bold text-rose-700 dark:text-rose-400">رسائل الرفض / الأخطاء التفصيلية:</div>
                {detailDoc.errors.map((err, idx) => (
                  <div key={idx} className="text-xs text-rose-700 dark:text-rose-300 font-mono">
                    [{err.code || "ERR"}] {err.target ? `${err.target}: ` : ""}{err.message}
                  </div>
                ))}
              </div>
            ) : null}

            <EInvoiceQrBlock document={detailDoc} variant="a4" />
          </div>
        ) : null}
      </Dialog>

      {/* تأكيد الإلغاء لـ ETA */}
      <Dialog
        open={Boolean(cancelDoc)}
        onClose={() => setCancelDoc(null)}
        title="إلغاء الفاتورة الإلكترونية (ETA)"
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelDoc(null)}>تراجع</Button>
            <Button variant="danger" disabled={!cancelReason.trim() || Boolean(busyId)} onClick={() => void handleConfirmCancel()}>
              تأكيد الإلغاء لدى الضرائب
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">
            يمكن إلغاء الفاتورة لدى مصلحة الضرائب المصرية خلال المهلة القانونية (3 أيام). بعد ذلك يجب إصدار إشعار دائن.
          </p>
          <Field label="سبب الإلغاء" required>
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="مثال: خطأ في بيانات العميل أو إلغاء الطلب"
            />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
