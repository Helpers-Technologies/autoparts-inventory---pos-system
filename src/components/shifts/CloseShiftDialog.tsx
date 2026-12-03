import { useEffect, useState } from "react";
import { Lock, Printer, CheckCircle2, TrendingUp, TrendingDown, ShieldAlert } from "lucide-react";
import { Dialog } from "../ui/Dialog";
import { Field, Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { Badge } from "../ui/Badge";
import { useInvoicing } from "../../store/InvoicingContext";
import { useSettings } from "../../store/SettingsContext";
import { useAuth } from "../../store/AuthContext";
import { CASH_PAYMENT_METHODS, formatCurrency, formatDateTime, PAYMENT_METHOD_LABELS } from "../../lib/format";
import { useToast } from "../ui/Toast";
import { hasPermission } from "../../lib/permissions";
import { ShiftSummaryCard } from "./ShiftSummaryCard";
import { ShiftCardDetails } from "./ShiftCardDetails";
import type { ShiftCardSelection } from "../../lib/shiftActivity";
import { NON_CASH_PAYMENT_METHODS } from "../../lib/shiftReconciliation";
import type { CashierShift, PaymentMethod } from "../../types";

interface CloseShiftDialogProps {
  shift: CashierShift | null;
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  onPrintZReport?: (shift: CashierShift) => void;
}

export function CloseShiftDialog({
  shift,
  open,
  onClose,
  onSuccess,
  onPrintZReport,
}: CloseShiftDialogProps) {
  const { getShiftSummary, closeShift, salesInvoices = [], cashEntries = [], salesReturns = [] } = useInvoicing();
  const { settings } = useSettings();
  const { currentUser } = useAuth();
  const toast = useToast();

  const [selectedCard, setSelectedCard] = useState<ShiftCardSelection | null>(null);
  const [actualCash, setActualCash] = useState("");
  const [paymentActuals, setPaymentActuals] = useState<Partial<Record<PaymentMethod, string>>>({});
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isShiftOwner = Boolean(
    shift && currentUser && (shift.cashierId === currentUser.id || shift.cashierName === currentUser.name)
  );
  const canCloseShift = hasPermission(currentUser, "pos", "closeShift");
  const canSupervise = hasPermission(currentUser, "pos", "supervisorOverride");
  const isOwner = currentUser?.role === "owner";

  const canCloseThisShift = isOwner || (canCloseShift && (isShiftOwner || canSupervise));

  useEffect(() => {
    if (!open) return;
    setSelectedCard(null);
    setActualCash("");
    setPaymentActuals({});
    setNote("");
    setError("");
  }, [open, shift?.id]);

  if (!shift || !open) return null;

  // Always compute live summary
  const summary = getShiftSummary(shift.id);

  // Non-drawer takings, split by how the money arrived and shown in a fixed
  // order so the cards do not reshuffle between two closes of the same day.
  const nonCashByMethod = [...CASH_PAYMENT_METHODS, "bank" as const, "other" as const]
    .filter((method) => method !== "cash")
    .map((method) => [method, summary.paymentMethodTotals?.[method] ?? 0] as const)
    .filter(([, amount]) => amount !== 0);
  const netNonCashTotal = summary.paymentMethodTotals
    ? Object.values(summary.paymentMethodTotals).reduce((sum, amount) => sum + (amount ?? 0), 0)
    : summary.totalVisaSales;

  const cards: { card: ShiftCardSelection; tone: string }[] = [
    { card: { kind: "opening", title: "الرصيد الافتتاحي (الفكة)", total: summary.openingCash,
      explanation: "المبلغ النقدي المسجل عند فتح الوردية لتوفير الفكة. يضاف إلى رصيد الدرج المتوقع، ولا يعتبر تحصيل مبيعات." }, tone: "text-ink-muted" },
    { card: { kind: "cashSales", title: "+ تحصيلات المبيعات النقدية", total: summary.totalCashSales,
      explanation: "مجموع تحصيلات المبيعات التي دخلت الدرج كاش خلال هذه الوردية، بما فيها دفعات فواتير آجلة. يعرض مبلغ التحصيل الفعلي، وليس إجمالي قيمة الفواتير." }, tone: "text-emerald-700 dark:text-emerald-400" },
    { card: { kind: "additions", title: "+ إضافات نقدية أخرى", total: summary.totalCashAdditions ?? 0,
      explanation: "النقدية المضافة للدرج خلال الوردية بخلاف تحصيلات المبيعات، مثل العهدة والإضافات اليدوية والتسويات الموجبة. كلمة أخرى هنا تصف نوع الحركة وليست وسيلة دفع." }, tone: "text-cyan-700 dark:text-cyan-400" },
    ...(nonCashByMethod.length > 0 ? nonCashByMethod.map(([method, amount]) => ({
      card: { kind: "nonCash" as const, method, title: PAYMENT_METHOD_LABELS[method] ?? method, total: amount,
        explanation: `صافي المبالغ المحصلة خلال الوردية عن طريق ${PAYMENT_METHOD_LABELS[method] ?? method} بعد رد مرتجعات المبيعات بنفس الوسيلة. تعرض الردود كمبالغ سالبة، ولا تؤثر هذه الحركات على نقدية الدرج.` },
      tone: "text-blue-700 dark:text-blue-400",
    })) : [{ card: { kind: "nonCash" as const, title: "مبيعات غير نقدية", total: netNonCashTotal,
      explanation: "صافي التحصيلات غير النقدية خلال الوردية بعد رد مرتجعات المبيعات بنفس الوسيلة. الردود تظهر بالسالب، وتفصل هذه الحركات عن نقدية الدرج." }, tone: "text-blue-700 dark:text-blue-400" }]),
    { card: { kind: "credit", title: "المبيعات الآجلة", total: summary.totalCreditSales,
      explanation: "مجموع المبالغ المتبقية على الفواتير الآجلة الصادرة في هذه الوردية. تظهر التفاصيل إجمالي كل فاتورة والمحصل والمتبقي؛ هذا المبلغ لم يتم تحصيله بعد ولا يضاف إلى رصيد الدرج." }, tone: "text-indigo-700 dark:text-indigo-400" },
    { card: { kind: "refunds", title: "- المرتجعات النقدية", total: summary.totalRefunds,
      explanation: "مجموع المبالغ المدفوعة كاش للعملاء كمرتجعات مبيعات في الوردية. تعرض القيم كمبالغ موجبة للمراجعة، وتطرح من النقدية المتوقعة بالدرج." }, tone: "text-amber-700 dark:text-amber-400" },
    { card: { kind: "expenses", title: "- المصروفات النقدية", total: summary.totalExpenses,
      explanation: "النقدية الخارجة من الدرج خلال الوردية بخلاف مرتجعات المبيعات، مثل سداد المشتريات والسحب اليدوي والتسويات السالبة. تعرض القيم كمبالغ موجبة وتطرح من رصيد الدرج المتوقع." }, tone: "text-rose-700 dark:text-rose-400" },
  ];
  const detailCard = selectedCard ? {
    ...selectedCard,
    total: selectedCard.kind === "nonCash"
      ? selectedCard.method ? summary.paymentMethodTotals?.[selectedCard.method] ?? 0 : netNonCashTotal
      : cards.find(({ card }) => card.kind === selectedCard.kind)?.card.total ?? selectedCard.total,
  } : null;

  const actualNum = Number(actualCash);
  const hasValidActual = actualCash.trim() !== "" && Number.isFinite(actualNum) && actualNum >= 0;
  const diff = hasValidActual
    ? Math.round((actualNum - summary.expectedCash) * 100) / 100
    : null;

  const hasValidPayments = NON_CASH_PAYMENT_METHODS.every((method) => {
    const value = paymentActuals[method] ?? "";
    return value.trim() !== "" && Number.isFinite(Number(value));
  });
  const actualNonCashTotal = NON_CASH_PAYMENT_METHODS.reduce(
    (sum, method) => sum + Number(paymentActuals[method] || 0), 0,
  );

  const handleCloseShift = async () => {
    if (!canCloseThisShift) {
      setError("ليس لديك صلاحية تقفيل هذه الوردية");
      return;
    }
    if (!hasValidActual) {
      setError("عدّ النقدية الموجودة بالدرج وأدخل مبلغًا صحيحًا لا يقل عن صفر");
      return;
    }
    if (!hasValidPayments) {
      setError("أدخل التحصيل الفعلي لكل وسيلة دفع، أو صفر إذا لم يوجد تحصيل");
      return;
    }
    try {
      setLoading(true);
      const closed = await closeShift(shift.id, actualNum, note, Object.fromEntries(
        NON_CASH_PAYMENT_METHODS.map((method) => [method, Number(paymentActuals[method])]),
      ));
      toast.success(`تم تقفيل وإغلاق الوردية رقم #${closed.shiftNumber} بنجاح`);
      
      if (onPrintZReport) {
        onPrintZReport(closed);
      }
      
      onClose();
      if (onSuccess) onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "تعذر إغلاق الوردية";
      toast.error("خطأ", msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={selectedCard ? () => setSelectedCard(null) : onClose}
      title={selectedCard ? `تفاصيل ${selectedCard.title}` : `إغلاق وتقفيل الوردية رقم #${summary.shiftNumber}`}
      width={selectedCard ? "2xl" : "lg"}
      footer={selectedCard ? <Button variant="outline" onClick={() => setSelectedCard(null)}>الرجوع لتقفيل الوردية</Button> :
        <div className="flex items-center justify-between w-full">
          <Button
            type="button"
            variant="outline"
            onClick={() => onPrintZReport && onPrintZReport(summary)}
          >
            <Printer className="w-4 h-4 ml-1.5" />
            معاينة/طباعة التقرير (X-Report)
          </Button>

          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={onClose} disabled={loading}>
              إلغاء
            </Button>
            <Button onClick={handleCloseShift} disabled={loading || !hasValidActual || !hasValidPayments || !canCloseThisShift} variant="primary">
              <Lock className="w-4 h-4 ml-1.5" />
              {loading ? "جاري تقفيل الوردية..." : "تأكيد وتقفيل الوردية (Z-Report)"}
            </Button>
          </div>
        </div>
      }
    >
      {detailCard ? (
        <ShiftCardDetails input={{ shift: summary, salesInvoices, cashEntries, salesReturns }} card={detailCard} currency={settings.currency} />
      ) : <div className="space-y-5">
        {!canCloseThisShift && (
          <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 text-sm text-red-700 dark:text-red-300 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
            <div>
              <div className="font-bold">غير مصرح بتقفيل الوردية</div>
              <div className="text-xs text-red-600/80 dark:text-red-300/80 mt-1 leading-relaxed">
                هذه الوردية تخص الكاشير (<strong>{summary.cashierName}</strong>). يتطلب تقفيل وراديات الموظفين الآخرين صلاحية <strong>مشرف الورديات</strong> أو التبديل لحساب المالك.
              </div>
            </div>
          </div>
        )}
        {/* Shift Details Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-line bg-surface-muted text-xs text-ink-muted">
          <div>
            الكاشير: <span className="font-semibold text-ink">{summary.cashierName}</span>
          </div>
          <div>
            وقت الفتح: <span className="font-semibold text-ink">{formatDateTime(summary.openedAt)}</span>
          </div>
          <div>
            عدد الفواتير: <span className="font-bold text-brand-600">{summary.totalSalesCount} فاتورة</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {cards.map(({ card, tone }) => (
            <ShiftSummaryCard key={`${card.kind}-${card.method ?? "all"}`} card={card} currency={settings.currency}
              tone={tone} onOpen={() => setSelectedCard(card)} />
          ))}
        </div>

        {/* Expected vs Actual Cash Drawer Balance */}
        <div className="p-4 rounded-xl border-2 border-brand-200 dark:border-brand-500/20 bg-brand-50/30 dark:bg-brand-500/5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-ink-muted">المبلغ النقدي المتوقع بالدرج (الصرّاف)</div>
              <div className="text-xs text-ink-faint">الافتتاحي + التحصيلات والإضافات - المرتجعات والمصروفات</div>
            </div>
            <div className="text-xl font-extrabold text-brand-700 dark:text-brand-300">
              {formatCurrency(summary.expectedCash, settings.currency)}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-brand-200/60 dark:border-brand-500/10">
            <Field label="المبلغ النقدي الفعلي الموجود بالدرج" required error={error}>
              <div className="relative">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={actualCash}
                  onChange={(e) => {
                    setActualCash(e.target.value);
                    setError("");
                  }}
                  placeholder="اكتب نتيجة عدّ الدرج"
                  className="text-lg font-bold"
                  autoFocus
                />
                <span className="absolute left-3 top-2.5 text-xs text-ink-faint font-medium">جنيه</span>
              </div>
            </Field>

            <div className="flex flex-col justify-center space-y-1.5">
              <span className="text-xs text-ink-muted">نتيجة التقفيل والمطابقة:</span>
              <div>
                {diff === null ? (
                  <Badge tone="slate" className="py-1 px-3 text-sm">
                    أدخل النقدية الفعلية لإظهار المطابقة
                  </Badge>
                ) : diff === 0 ? (
                  <Badge tone="green" className="py-1 px-3 text-sm">
                    <CheckCircle2 className="w-4 h-4 inline ml-1.5" />
                    مطابق 100% (لا يوجد فارق)
                  </Badge>
                ) : diff < 0 ? (
                  <Badge tone="red" className="py-1 px-3 text-sm">
                    <TrendingDown className="w-4 h-4 inline ml-1.5" />
                    عجز بقيمة: {formatCurrency(Math.abs(diff), settings.currency)}
                  </Badge>
                ) : (
                  <Badge tone="indigo" className="py-1 px-3 text-sm">
                    <TrendingUp className="w-4 h-4 inline ml-1.5" />
                    زيادة بقيمة: {formatCurrency(diff, settings.currency)}
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-line bg-surface-muted space-y-4">
          <div>
            <div className="text-sm font-bold text-ink">عدّ ومطابقة التحصيلات غير النقدية</div>
            <p className="text-xs text-ink-muted mt-1">راجع صافي كل وسيلة من الماكينة أو التطبيق بعد المرتجعات. أدخل صفر إذا لم توجد حركة، أو قيمة سالبة إذا كان الرد أكبر من التحصيل.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {NON_CASH_PAYMENT_METHODS.map((method) => {
              const expected = summary.paymentMethodTotals?.[method] ?? 0;
              const value = paymentActuals[method] ?? "";
              const valid = value.trim() !== "" && Number.isFinite(Number(value));
              const difference = valid ? Math.round((Number(value) - expected) * 100) / 100 : null;
              const label = PAYMENT_METHOD_LABELS[method];
              return (
                <div key={method} className="p-3 rounded-lg border border-line bg-surface space-y-2">
                  <Field label={`التحصيل الفعلي — ${label}`} required>
                    <Input
                      aria-label={`التحصيل الفعلي — ${label}`}
                      type="number"
                      step="0.01"
                      value={value}
                      placeholder="أدخل المبلغ الفعلي"
                      onChange={(e) => {
                        setPaymentActuals((prev) => ({ ...prev, [method]: e.target.value }));
                        setError("");
                      }}
                    />
                  </Field>
                  <div className="text-xs text-ink-muted">المسجل: {formatCurrency(expected, settings.currency)}</div>
                  <Badge tone={difference === null ? "slate" : difference === 0 ? "green" : difference < 0 ? "red" : "indigo"}>
                    {difference === null ? "بانتظار إدخال المبلغ" : difference === 0 ? "مطابق (لا يوجد فارق)" : `${difference < 0 ? "عجز" : "زيادة"}: ${formatCurrency(Math.abs(difference), settings.currency)}`}
                  </Badge>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-sm font-bold text-ink border-t border-line pt-3">
            <span>إجمالي التحصيلات المسجلة (كاش + غير نقدي)</span>
            <span>{formatCurrency(summary.totalCashSales + summary.totalVisaSales, settings.currency)}</span>
          </div>
          {hasValidActual && hasValidPayments && (
            <div className="flex justify-between text-sm font-bold text-brand-600">
              <span>إجمالي المبالغ الفعلية (الدرج + غير النقدي)</span>
              <span>{formatCurrency(actualNum + actualNonCashTotal, settings.currency)}</span>
            </div>
          )}
        </div>

        {/* Optional Note */}
        <Field label="ملاحظات تقفيل الوردية (اختياري)">
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="مثال: تم التقفيل وتسليم الدرج بأمر الإدارة"
          />
        </Field>
      </div>}
    </Dialog>
  );
}
