import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Building2, CheckCircle2, Landmark, Plus, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card, CardBody, CardHeader } from "../../components/ui/Card";
import { ConfirmDialog, Dialog } from "../../components/ui/Dialog";
import { Field, Input, Select } from "../../components/ui/Input";
import { Table, TBody, TD, TH, THead, TR } from "../../components/ui/Table";
import { useToast } from "../../components/ui/Toast";
import { useCatalog } from "../../store/CatalogContext";
import { useInvoicing } from "../../store/InvoicingContext";
import { HydrationContext } from "../../store/HydrationContext";
import { useSettings } from "../../store/SettingsContext";
import { formatCurrency, formatDate } from "../../lib/format";
import { todayISO } from "../../lib/utils";
import type { ChequeRecord, ChequeStatus } from "../../types";

const statusMeta: Record<ChequeStatus, { label: string; tone: "blue" | "amber" | "green" | "red" | "slate" }> = {
  received: { label: "مستلم (قيد المتابعة)", tone: "blue" },
  issued: { label: "صادر (قيد الاستحقاق)", tone: "blue" },
  deposited: { label: "مودع بالبنك", tone: "amber" },
  cleared: { label: "تم التحصيل/الصرف", tone: "green" },
  bounced: { label: "مرتد", tone: "red" },
  cancelled: { label: "ملغي", tone: "slate" },
};

export function ChequesTab() {
  const toast = useToast();
  const { settings } = useSettings();
  const { customers, suppliers } = useCatalog();
  const { salesInvoices, purchaseInvoices } = useInvoicing();
  const hydration = useContext(HydrationContext);
  const api = window.desktopAPI?.cheques;

  const [cheques, setCheques] = useState<ChequeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [directionFilter, setDirectionFilter] = useState<"all" | "incoming" | "outgoing">("all");

  // Create cheque dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [direction, setDirection] = useState<"incoming" | "outgoing">("incoming");
  const [chequeNumber, setChequeNumber] = useState("");
  const [bankName, setBankName] = useState("");
  const [partyId, setPartyId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(todayISO());
  const [notes, setNotes] = useState("");

  // Confirm action dialog (clear / bounce / cancel)
  const [actionTarget, setActionTarget] = useState<{
    cheque: ChequeRecord;
    action: "deposit" | "clear" | "bounce" | "cancel";
  } | null>(null);

  const loadCheques = useCallback(async () => {
    if (!api) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.list();
      if (res.ok) setCheques(res.cheques);
      else toast.error("تعذر تحميل حافظة الشيكات", res.error);
    } catch (err) {
      toast.error("تعذر تحميل حافظة الشيكات", err instanceof Error ? err.message : "تعذر الاتصال بالنظام");
    } finally {
      setLoading(false);
    }
  }, [api, toast]);

  useEffect(() => {
    if (api) {
      void hydration?.hydrateCollections(["customers", "salesInvoices", "purchaseInvoices"]);
    }
    void loadCheques();
  }, [api, hydration, loadCheques]);

  const parties = direction === "incoming" ? customers : suppliers;
  const openInvoicesForParty = useMemo(() => {
    if (!partyId) return [];
    if (direction === "incoming") {
      return salesInvoices.filter((inv) => inv.customerId === partyId && !inv.cancelled && inv.remaining > 0);
    }
    return purchaseInvoices.filter((inv) => inv.supplierId === partyId && inv.remaining > 0);
  }, [direction, partyId, salesInvoices, purchaseInvoices]);

  const visibleCheques = useMemo(
    () => cheques.filter((c) => directionFilter === "all" || c.direction === directionFilter),
    [cheques, directionFilter],
  );

  const kpis = useMemo(() => {
    let incomingPending = 0;
    let outgoingPending = 0;
    let cleared = 0;
    let bounced = 0;
    for (const c of cheques) {
      if (["received", "deposited"].includes(c.status) && c.direction === "incoming") incomingPending += c.amount;
      if (c.status === "issued" && c.direction === "outgoing") outgoingPending += c.amount;
      if (c.status === "cleared") cleared += c.amount;
      if (c.status === "bounced") bounced += c.amount;
    }
    return { incomingPending, outgoingPending, cleared, bounced };
  }, [cheques]);

  async function handleCreateCheque() {
    if (!api) return;
    const party = parties.find((p) => p.id === partyId);
    setBusy(true);
    try {
      const res = await api.create({
        operationId: `chqcreate_${crypto.randomUUID()}`,
        direction,
        chequeNumber: chequeNumber.trim(),
        bankName: bankName.trim(),
        partyId,
        partyName: party?.name || "",
        invoiceId: invoiceId || undefined,
        amount: Number(amount),
        dueDate,
        notes: notes.trim(),
      });
      if (!res.ok) {
        toast.error("تعذر تسجيل الشيك", res.error);
        return;
      }
      toast.success("تم تسجيل الشيك", "تمت إضافته لحافظة المتابعة ولن يؤثر على الخزينة حتى تأكيد التسوية.");
      setCreateOpen(false);
      setChequeNumber("");
      setBankName("");
      setPartyId("");
      setInvoiceId("");
      setAmount("");
      setNotes("");
      await loadCheques();
    } catch (err) {
      toast.error("تعذر تسجيل الشيك", err instanceof Error ? err.message : "تعذر إتمام العملية");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmAction() {
    if (!api || !actionTarget) return;
    setBusy(true);
    const { cheque, action } = actionTarget;
    const opId = `chq_${action}_${crypto.randomUUID()}`;
    try {
      const res =
        action === "deposit"
          ? await api.deposit({ operationId: opId, chequeId: cheque.id })
          : action === "clear"
            ? await api.clear({ operationId: opId, chequeId: cheque.id })
            : action === "bounce"
              ? await api.bounce({ operationId: opId, chequeId: cheque.id })
              : await api.cancel({ operationId: opId, chequeId: cheque.id });
      if (!res.ok) {
        toast.error("تعذر تحديث حالة الشيك", res.error);
        return;
      }
      toast.success(
        action === "clear"
          ? "تم تأكيد تسوية الشيك"
          : action === "bounce"
            ? "تم تسجيل ارتداد الشيك"
            : action === "deposit"
              ? "تم تسجيل الإيداع بالبنك"
              : "تم إلغاء الشيك",
      );
      setActionTarget(null);
      await loadCheques();
    } catch (err) {
      toast.error("تعذر تحديث حالة الشيك", err instanceof Error ? err.message : "تعذر إتمام العملية");
    } finally {
      setBusy(false);
    }
  }

  if (!api) {
    return (
      <Card>
        <CardBody className="text-sm text-ink-muted">حافظة الشيكات متاحة في نسخة سطح المكتب (PartFlow Desktop).</CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">شيكات واردة قيد التحصيل</div>
            <div className="text-lg font-bold text-brand-600 mt-1">{formatCurrency(kpis.incomingPending, settings.currency)}</div>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">شيكات صادرة للموردين</div>
            <div className="text-lg font-bold text-amber-600 mt-1">{formatCurrency(kpis.outgoingPending, settings.currency)}</div>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">تم تحصيلها / صرفها</div>
            <div className="text-lg font-bold text-emerald-600 mt-1">{formatCurrency(kpis.cleared, settings.currency)}</div>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <div className="text-xs text-ink-muted">شيكات مرتدة</div>
            <div className="text-lg font-bold text-red-600 mt-1">{formatCurrency(kpis.bounced, settings.currency)}</div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="حافظة الشيكات الواردة والصادرة"
          subtitle="تسجيل الشيك يفتح بند متابعة فقط؛ ويُرحّل التحصيل وتخصيص القسط عند تأكيد التسوية البنكية، مع إمكانية العكس الذري عند الارتداد"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="تصفية الشيكات"
                value={directionFilter}
                onChange={(e) => setDirectionFilter(e.target.value as typeof directionFilter)}
                className="w-36"
              >
                <option value="all">الكل</option>
                <option value="incoming">شيكات واردة</option>
                <option value="outgoing">شيكات صادرة</option>
              </Select>
              <Button size="sm" variant="secondary" onClick={() => void loadCheques()} disabled={busy}>
                <RefreshCw className="w-3.5 h-3.5" />
                تحديث
              </Button>
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="w-4 h-4" />
                تسجيل شيك جديد
              </Button>
            </div>
          }
        />
        <CardBody>
          {loading ? (
            <div className="text-sm text-ink-muted py-4">جاري تحميل حافظة الشيكات...</div>
          ) : visibleCheques.length === 0 ? (
            <div className="py-8 text-center text-sm text-ink-faint flex flex-col items-center gap-2">
              <Landmark className="w-8 h-8 opacity-40" />
              <span>لا توجد شيكات مسجلة حاليًا.</span>
            </div>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>رقم الشيك / البنك</TH>
                  <TH>النوع والطرف</TH>
                  <TH>تاريخ الاستحقاق</TH>
                  <TH>المبلغ</TH>
                  <TH>الحالة</TH>
                  <TH>إجراءات</TH>
                </TR>
              </THead>
              <TBody>
                {visibleCheques.map((cheque) => {
                  const meta = statusMeta[cheque.status];
                  return (
                    <TR key={cheque.id}>
                      <TD>
                        <div className="font-mono font-semibold text-ink">{cheque.chequeNumber}</div>
                        <div className="text-xs text-ink-muted">{cheque.bankName}</div>
                      </TD>
                      <TD>
                        <div className="font-semibold text-ink">
                          {cheque.direction === "incoming" ? "وارد من: " : "صادر إلى: "}
                          {cheque.partyName || cheque.partyId}
                        </div>
                        {cheque.invoiceNumber && (
                          <div className="text-xs text-ink-muted font-mono">فاتورة {cheque.invoiceNumber}</div>
                        )}
                      </TD>
                      <TD>{formatDate(cheque.dueDate)}</TD>
                      <TD className="font-semibold">{formatCurrency(cheque.amount, settings.currency)}</TD>
                      <TD>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </TD>
                      <TD>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cheque.status === "received" && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setActionTarget({ cheque, action: "deposit" })}
                            >
                              <Building2 className="w-3.5 h-3.5" />
                              إيداع
                            </Button>
                          )}
                          {["received", "issued", "deposited"].includes(cheque.status) && (
                            <Button
                              size="sm"
                              onClick={() => setActionTarget({ cheque, action: "clear" })}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              تأكيد التسوية
                            </Button>
                          )}
                          {["received", "issued", "deposited", "cleared"].includes(cheque.status) && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => setActionTarget({ cheque, action: "bounce" })}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              {cheque.status === "cleared" ? "ارتداد وعكس" : "مرتد"}
                            </Button>
                          )}
                          {["received", "issued", "deposited"].includes(cheque.status) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setActionTarget({ cheque, action: "cancel" })}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              إلغاء
                            </Button>
                          )}
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="تسجيل شيك جديد">
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="نوع الشيك">
              <Select
                value={direction}
                onChange={(e) => {
                  setDirection(e.target.value as "incoming" | "outgoing");
                  setPartyId("");
                  setInvoiceId("");
                }}
              >
                <option value="incoming">شيك وارد (من عميل)</option>
                <option value="outgoing">شيك صادر (لمورد)</option>
              </Select>
            </Field>
            <Field label={direction === "incoming" ? "العميل" : "المورد"}>
              <Select value={partyId} onChange={(e) => { setPartyId(e.target.value); setInvoiceId(""); }}>
                <option value="">اختر...</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="رقم الشيك">
              <Input value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} dir="ltr" placeholder="مثال: 0045821" />
            </Field>
            <Field label="اسم البنك">
              <Input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="مثال: البنك الأهلي المصري" />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="المبلغ">
              <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} dir="ltr" />
            </Field>
            <Field label="تاريخ الاستحقاق">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          </div>
          {openInvoicesForParty.length > 0 && (
            <Field label="ربط بفاتورة مفتوحة (اختياري)">
              <Select value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
                <option value="">بدون ربط بفاتورة محددة</option>
                {openInvoicesForParty.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} (متبقي: {formatCurrency(inv.remaining, settings.currency)})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="ملاحظات">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="اختياري" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              إلغاء
            </Button>
            <Button
              onClick={() => void handleCreateCheque()}
              disabled={busy || !chequeNumber.trim() || !bankName.trim() || !partyId || !Number(amount)}
            >
              حفظ الشيك
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(actionTarget)}
        title={
          actionTarget?.action === "clear"
            ? "تأكيد تسوية الشيك"
            : actionTarget?.action === "bounce"
              ? "تأكيد ارتداد الشيك"
              : actionTarget?.action === "deposit"
                ? "تسجيل إيداع الشيك بالبنك"
                : "إلغاء الشيك"
        }
        message={
          actionTarget?.action === "clear"
            ? `هل تم تحصيل/صرف الشيك رقم ${actionTarget.cheque.chequeNumber} بمبلغ ${formatCurrency(actionTarget.cheque.amount, settings.currency)}؟ سيُرحّل القيد المالي وتخصيص القسط في معاملة واحدة.`
            : actionTarget?.action === "bounce" && actionTarget.cheque.status === "cleared"
              ? `الشيك رقم ${actionTarget.cheque.chequeNumber} مُسوّى بالفعل. تأكيد الارتداد سيُنشئ قيدًا عكسيًا ويُعيد فتح الرصيد وتخصيصات الأقساط تلقائيًا.`
              : `هل تريد المتابعة مع الشيك رقم ${actionTarget?.cheque.chequeNumber ?? ""}؟`
        }
        confirmText="تأكيد"
        cancelText="تراجع"
        variant={actionTarget?.action === "bounce" || actionTarget?.action === "cancel" ? "danger" : "primary"}
        onConfirm={() => void handleConfirmAction()}
        onClose={() => setActionTarget(null)}
      />
    </div>
  );
}
