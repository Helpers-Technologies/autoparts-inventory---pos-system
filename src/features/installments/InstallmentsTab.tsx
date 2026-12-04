import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Plus, RefreshCw } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card, CardBody, CardHeader } from "../../components/ui/Card";
import { Dialog } from "../../components/ui/Dialog";
import { Field, Input, Select } from "../../components/ui/Input";
import { Table, TBody, TD, TH, THead, TR } from "../../components/ui/Table";
import { useToast } from "../../components/ui/Toast";
import { useInvoicing } from "../../store/InvoicingContext";
import { HydrationContext } from "../../store/HydrationContext";
import { useSettings } from "../../store/SettingsContext";
import { useAuth } from "../../store/AuthContext";
import { hasPermission } from "../../lib/permissions";
import { formatCurrency, formatDate } from "../../lib/format";
import { todayISO } from "../../lib/utils";
import type { InstallmentItem, InstallmentSchedule, SalesInvoice } from "../../types";

const statusMeta: Record<InstallmentItem["status"], { label: string; tone: "red" | "amber" | "green" | "blue" | "slate" }> = {
  overdue: { label: "متأخر", tone: "red" },
  pending: { label: "مستحق", tone: "blue" },
  partial: { label: "مدفوع جزئيًا", tone: "amber" },
  paid: { label: "مسدد", tone: "green" },
  cancelled: { label: "ملغي", tone: "slate" },
};

export function InstallmentsTab() {
  const toast = useToast();
  const { settings } = useSettings();
  const { currentUser } = useAuth();
  const { salesInvoices, recordSalesReceipt } = useInvoicing();
  const hydration = useContext(HydrationContext);
  const api = window.desktopAPI?.installments;
  const canReceive = hasPermission(currentUser, "salesInvoices", "receive");
  const canSchedule = canReceive || hasPermission(currentUser, "salesInvoices", "edit");

  const [schedules, setSchedules] = useState<InstallmentSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "overdue" | "open" | "paid">("all");

  // Create schedule dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");
  const [installmentCount, setInstallmentCount] = useState("3");
  const [firstDueDate, setFirstDueDate] = useState(todayISO());
  const [intervalDays, setIntervalDays] = useState("30");

  // Quick collect dialog
  const [collectTarget, setCollectTarget] = useState<{ schedule: InstallmentSchedule; item: InstallmentItem } | null>(null);
  const [collectAmount, setCollectAmount] = useState("");
  const [collectMethod, setCollectMethod] = useState<"cash" | "card" | "instapay" | "vodafone">("cash");
  const [collectNotes, setCollectNotes] = useState("");

  const loadSchedules = useCallback(async () => {
    if (!api) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.list();
      if (res.ok) setSchedules(res.schedules);
      else toast.error("تعذر تحميل جداول الأقساط", res.error);
    } catch (err) {
      toast.error("تعذر تحميل جداول الأقساط", err instanceof Error ? err.message : "تعذر الاتصال بالنظام");
    } finally {
      setLoading(false);
    }
  }, [api, toast]);

  useEffect(() => {
    if (api) {
      void hydration?.hydrateCollections(["customers", "salesInvoices", "purchaseInvoices"]);
    }
    void loadSchedules();
  }, [api, hydration, loadSchedules]);

  const scheduledInvoiceIds = useMemo(() => new Set(schedules.map((s) => s.invoiceId)), [schedules]);
  const eligibleInvoices = useMemo<SalesInvoice[]>(
    () =>
      salesInvoices.filter(
        (inv) =>
          inv.paymentType === "account" &&
          !inv.cancelled &&
          inv.remaining > 0 &&
          !scheduledInvoiceIds.has(inv.id),
      ),
    [salesInvoices, scheduledInvoiceIds],
  );

  const flatRows = useMemo(() => {
    const out: Array<{ schedule: InstallmentSchedule; item: InstallmentItem }> = [];
    for (const schedule of schedules) {
      for (const item of schedule.items) {
        if (statusFilter === "overdue" && item.status !== "overdue") continue;
        if (statusFilter === "open" && item.remaining <= 0) continue;
        if (statusFilter === "paid" && item.status !== "paid") continue;
        out.push({ schedule, item });
      }
    }
    return out.sort((a, b) => a.item.dueDate.localeCompare(b.item.dueDate) || a.item.sequence - b.item.sequence);
  }, [schedules, statusFilter]);

  const kpis = useMemo(() => {
    let total = 0;
    let paid = 0;
    let remaining = 0;
    let overdue = 0;
    for (const s of schedules) {
      for (const it of s.items) {
        total += it.amount;
        paid += it.paidAmount;
        remaining += it.remaining;
        if (it.status === "overdue") overdue += it.remaining;
      }
    }
    return { total, paid, remaining, overdue };
  }, [schedules]);

  async function handleCreateSchedule() {
    if (!api || !selectedInvoiceId) return;
    setBusy(true);
    try {
      const res = await api.createSchedule({
        operationId: `sched_${crypto.randomUUID()}`,
        invoiceId: selectedInvoiceId,
        count: Number(installmentCount),
        firstDueDate,
        intervalDays: Number(intervalDays),
      });
      if (!res.ok) {
        toast.error("تعذر إنشاء جدول الأقساط", res.error);
        return;
      }
      toast.success("تم اعتماد جدول الأقساط", `تم تقسيم المتبقي إلى ${res.schedule.items.length} أقساط بنجاح.`);
      setCreateOpen(false);
      setSelectedInvoiceId("");
      await loadSchedules();
    } catch (err) {
      toast.error("تعذر إنشاء جدول الأقساط", err instanceof Error ? err.message : "تعذر إتمام العملية");
    } finally {
      setBusy(false);
    }
  }

  async function handleCollectInstallment() {
    if (!collectTarget) return;
    const amount = Number(collectAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("مبلغ غير صالح", "أدخل مبلغ التحصيل الصحيح.");
      return;
    }
    setBusy(true);
    try {
      await recordSalesReceipt(
        collectTarget.schedule.invoiceId,
        amount,
        collectMethod,
        collectNotes.trim() || `تحصيل قسط رقم ${collectTarget.item.sequence}`,
      );
      toast.success("تم تسجيل التحصيل", "تم تحديث الفاتورة وتخصيص الدفعة للأقدم استحقاقًا تلقائيًا.");
      setCollectTarget(null);
      await loadSchedules();
    } catch (err) {
      toast.error("فشل تحصيل القسط", err instanceof Error ? err.message : "تعذر إتمام العملية");
    } finally {
      setBusy(false);
    }
  }

  if (!api) {
    return (
      <Card>
        <CardBody className="text-sm text-ink-muted">جدولة الأقساط متاحة في نسخة سطح المكتب (PartFlow Desktop).</CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">إجمالي المجدول</div>
            <div className="text-lg font-bold text-ink mt-1">{formatCurrency(kpis.total, settings.currency)}</div>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">المحصّل من الأقساط</div>
            <div className="text-lg font-bold text-emerald-600 mt-1">{formatCurrency(kpis.paid, settings.currency)}</div>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">المتبقي المفتوح</div>
            <div className="text-lg font-bold text-brand-600 mt-1">{formatCurrency(kpis.remaining, settings.currency)}</div>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">أقساط متأخرة</div>
            <div className="text-lg font-bold text-red-600 mt-1">{formatCurrency(kpis.overdue, settings.currency)}</div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="جداول الأقساط المرتبطة بفواتير البيع الآجل"
          subtitle="تُخصّص كل دفعة تلقائيًا للأقدم استحقاقًا، وتُخفّض الأقساط من الأبعد موعدًا عند المرتجع"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="تصفية الأقساط"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="w-36"
              >
                <option value="all">كل الأقساط</option>
                <option value="overdue">المتأخرة فقط</option>
                <option value="open">المفتوحة</option>
                <option value="paid">المسددة</option>
              </Select>
              <Button size="sm" variant="secondary" onClick={() => void loadSchedules()} disabled={busy}>
                <RefreshCw className="w-3.5 h-3.5" />
                تحديث
              </Button>
              {canSchedule && (
                <Button size="sm" onClick={() => setCreateOpen(true)} disabled={!eligibleInvoices.length}>
                  <Plus className="w-4 h-4" />
                  إنشاء جدول أقساط
                </Button>
              )}
            </div>
          }
        />
        <CardBody>
          {loading ? (
            <div className="text-sm text-ink-muted py-4">جاري تحميل جداول الأقساط...</div>
          ) : flatRows.length === 0 ? (
            <div className="py-8 text-center text-sm text-ink-faint flex flex-col items-center gap-2">
              <CalendarClock className="w-8 h-8 opacity-40" />
              <span>لا توجد أقساط مطابقة للتصفية الحالية.</span>
            </div>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>العميل / الفاتورة</TH>
                  <TH>القسط</TH>
                  <TH>تاريخ الاستحقاق</TH>
                  <TH>القيمة</TH>
                  <TH>المدفوع</TH>
                  <TH>المتبقي</TH>
                  <TH>الحالة</TH>
                  <TH>إجراء</TH>
                </TR>
              </THead>
              <TBody>
                {flatRows.map(({ schedule, item }) => {
                  const meta = statusMeta[item.status];
                  return (
                    <TR key={item.id}>
                      <TD>
                        <div className="font-semibold text-ink">{schedule.customerName || "عميل"}</div>
                        <div className="text-xs text-ink-muted font-mono">{schedule.invoiceNumber || schedule.invoiceId}</div>
                      </TD>
                      <TD>#{item.sequence}</TD>
                      <TD>{formatDate(item.dueDate)}</TD>
                      <TD>{formatCurrency(item.amount, settings.currency)}</TD>
                      <TD className="text-emerald-600">{formatCurrency(item.paidAmount, settings.currency)}</TD>
                      <TD className="font-semibold">{formatCurrency(item.remaining, settings.currency)}</TD>
                      <TD>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </TD>
                      <TD>
                        {item.remaining > 0 && canReceive ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setCollectTarget({ schedule, item });
                              setCollectAmount(String(item.remaining));
                              setCollectNotes("");
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            تحصيل
                          </Button>
                        ) : (
                          "—"
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="إنشاء جدول أقساط لفاتورة آجل">
        <div className="space-y-3">
          <Field label="الفاتورة الآجلة المفتوحة">
            <Select value={selectedInvoiceId} onChange={(e) => setSelectedInvoiceId(e.target.value)}>
              <option value="">اختر الفاتورة...</option>
              {eligibleInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNumber} — {inv.customerName} (متبقي: {formatCurrency(inv.remaining, settings.currency)})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="عدد الأقساط">
              <Input
                type="number"
                min={1}
                max={60}
                value={installmentCount}
                onChange={(e) => setInstallmentCount(e.target.value)}
              />
            </Field>
            <Field label="أول تاريخ استحقاق">
              <Input type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} />
            </Field>
            <Field label="الفاصل (بالأيام)">
              <Input
                type="number"
                min={1}
                max={365}
                value={intervalDays}
                onChange={(e) => setIntervalDays(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              إلغاء
            </Button>
            <Button onClick={() => void handleCreateSchedule()} disabled={busy || !selectedInvoiceId}>
              اعتماد الجدول
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(collectTarget)}
        onClose={() => setCollectTarget(null)}
        title={`تحصيل قسط #${collectTarget?.item.sequence ?? ""} — ${collectTarget?.schedule.customerName ?? ""}`}
      >
        <div className="space-y-3">
          <Field label="المبلغ المحصّل">
            <Input
              type="number"
              step="0.01"
              value={collectAmount}
              onChange={(e) => setCollectAmount(e.target.value)}
              dir="ltr"
            />
          </Field>
          <Field label="وسيلة التحصيل">
            <Select
              value={collectMethod}
              onChange={(e) => setCollectMethod(e.target.value as typeof collectMethod)}
            >
              <option value="cash">نقدي</option>
              <option value="instapay">إنستاباي</option>
              <option value="vodafone">محفظة إلكترونية</option>
              <option value="card">بطاقة بنكية</option>
            </Select>
          </Field>
          <Field label="ملاحظات">
            <Input value={collectNotes} onChange={(e) => setCollectNotes(e.target.value)} placeholder="اختياري" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCollectTarget(null)}>
              تراجع
            </Button>
            <Button onClick={() => void handleCollectInstallment()} disabled={busy}>
              تأكيد التحصيل
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
