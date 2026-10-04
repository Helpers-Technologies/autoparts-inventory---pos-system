import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { Dialog } from "../ui/Dialog";
import { Button } from "../ui/Button";
import { useSettings } from "../../store/SettingsContext";
import { useInvoicing } from "../../store/InvoicingContext";
import { useCollectionHydration } from "../../store/HydrationContext";
import { formatCurrency, formatDateTime, PAYMENT_METHOD_LABELS } from "../../lib/format";
import { NON_CASH_PAYMENT_METHODS } from "../../lib/shiftReconciliation";
import type { CashierShift, PaymentMethod } from "../../types";

interface ShiftReportModalProps {
  shift: CashierShift | null;
  open: boolean;
  onClose: () => void;
}

// A card sale lands in paymentMethodTotals like every other non-drawer method,
// and this table used to have no "card" key — so a Visa sale printed the raw
// English word on the Z-report. The shared table is the one source now.
const NON_CASH_METHOD_LABELS: Partial<Record<PaymentMethod, string>> = {
  ...PAYMENT_METHOD_LABELS,
  other: "أخرى (غير نقدي)",
};

export function ShiftReportModal({ shift: requestedShift, open, onClose }: ShiftReportModalProps) {
  const { settings } = useSettings();
  const { shifts = [], getShiftSummary } = useInvoicing();
  const { hydrateCollections } = useCollectionHydration();
  const printRef = useRef<HTMLDivElement>(null);
  const [loadedShiftId, setLoadedShiftId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const currentShift = shifts.find(item => item.id === requestedShift?.id) ?? requestedShift;
  const reportShiftId = currentShift?.id;
  const reportStatus = currentShift?.status;

  useEffect(() => {
    setLoadedShiftId(null);
    setLoadError(false);
    if (!open || !reportShiftId || reportStatus !== "open") return;
    let active = true;
    void hydrateCollections(["salesInvoices", "cashEntries", "salesReturns"]).then(ok => {
      if (!active) return;
      if (ok) setLoadedShiftId(reportShiftId);
      else setLoadError(true);
    }).catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [open, reportShiftId, reportStatus, hydrateCollections, retry]);

  if (!currentShift || !open) return null;
  if (currentShift.status === "open" && loadedShiftId !== currentShift.id) {
    return (
      <Dialog open onClose={onClose} title={`تقرير الوردية الحالية المفتوحة (X-Report) — وردية #${currentShift.shiftNumber}`} width="md">
        {loadError ? <div role="alert" className="space-y-3">
          <p>تعذر تحميل حركات الوردية. أعد المحاولة لعرض التقرير.</p>
          <Button onClick={() => setRetry(value => value + 1)}>إعادة المحاولة</Button>
        </div> : <p role="status">جارٍ تحميل حركات الوردية...</p>}
      </Dialog>
    );
  }
  // Open shifts keep their initial zero-valued snapshot in storage. Derive
  // X-Reports from live activity; closed Z-Reports retain their saved totals.
  const shift = currentShift.status === "open" ? getShiftSummary(currentShift.id) : currentShift;

  const isZReport = shift.status === "closed";
  const nonCashTotals = isZReport
    ? Object.entries(shift.paymentMethodTotals ?? {}).filter(([, amount]) => (amount ?? 0) !== 0)
    : NON_CASH_PAYMENT_METHODS.map(method => [method, shift.paymentMethodTotals?.[method] ?? 0] as const);
  const reconciledMethods: PaymentMethod[] = [...NON_CASH_PAYMENT_METHODS];
  if (shift.closingPaymentMethodActuals?.bank !== undefined) reconciledMethods.push("bank");
  if (shift.closingPaymentMethodActuals?.other !== undefined) reconciledMethods.push("other");
  const reportTypeTitle = isZReport ? "تقرير تقفيل الوردية (Z-Report)" : "تقرير الوردية الحالية المفتوحة (X-Report)";

  const handlePrint = () => {
    const printContent = printRef.current?.innerHTML;
    if (!printContent) return;

    const printWindow = window.open("", "_blank");
    if (!printWindow) return;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
        <head>
          <title>${reportTypeTitle} #${shift.shiftNumber}</title>
          <style>
            body {
              font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              margin: 0;
              padding: 16px;
              color: #000;
              background: #fff;
              font-size: 13px;
            }
            .receipt {
              max-width: 320px;
              margin: 0 auto;
              border: 1px dashed #000;
              padding: 12px;
            }
            .header {
              text-align: center;
              margin-bottom: 12px;
              border-bottom: 1px solid #000;
              padding-bottom: 8px;
            }
            .row {
              display: flex;
              justify-content: space-between;
              padding: 4px 0;
              border-bottom: 1px dotted #ccc;
            }
            .row.total {
              font-weight: bold;
              font-size: 14px;
              border-bottom: 2px solid #000;
              margin-top: 6px;
              padding-top: 6px;
            }
            .footer {
              text-align: center;
              margin-top: 12px;
              font-size: 11px;
              color: #555;
            }
            @media print {
              .receipt { border: none; width: 100%; max-width: 100%; }
            }
          </style>
        </head>
        <body onload="window.print(); window.close();">
          <div class="receipt">
            ${printContent}
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${reportTypeTitle} — وردية #${shift.shiftNumber}`}
      width="md"
      footer={
        <div className="flex items-center justify-between w-full">
          <Button variant="outline" onClick={onClose}>
            إغلاق
          </Button>
          <Button onClick={handlePrint}>
            <Printer className="w-4 h-4 ml-1.5" />
            طباعة التقرير (Thermal Print)
          </Button>
        </div>
      }
    >
      <div className="space-y-4" ref={printRef}>
        <div className="text-center pb-3 border-b border-line">
          <h2 className="text-base font-bold text-ink">{settings.companyName || "نظام قطع الغيار"}</h2>
          <div className="text-xs font-semibold text-brand-600 dark:text-brand-400 mt-0.5">
            {reportTypeTitle} — وردية #{shift.shiftNumber}
          </div>
          <div className="text-[11px] text-ink-faint mt-1">
            الكاشير: <span className="font-semibold text-ink">{shift.cashierName}</span>
            {shift.branchName ? <> — الفرع: <span className="font-semibold text-ink">{shift.branchName}</span></> : null}
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex justify-between py-1 border-b border-line-soft">
            <span className="text-ink-muted">تاريخ ووقت الفتح:</span>
            <span className="font-medium text-ink">{formatDateTime(shift.openedAt)}</span>
          </div>
          {shift.closedAt && (
            <div className="flex justify-between py-1 border-b border-line-soft">
              <span className="text-ink-muted">تاريخ ووقت الإغلاق:</span>
              <span className="font-medium text-ink">{formatDateTime(shift.closedAt)}</span>
            </div>
          )}
          <div className="flex justify-between py-1 border-b border-line-soft">
            <span className="text-ink-muted">عدد الفواتير الصادرة:</span>
            <span className="font-bold text-ink">{shift.totalSalesCount} فاتورة</span>
          </div>
        </div>

        <div className="space-y-1.5 text-xs bg-surface-muted p-3 rounded-lg border border-line">
          <div className="flex justify-between py-1">
            <span>الرصيد الافتتاحي بالدرج:</span>
            <span className="font-semibold">{formatCurrency(shift.openingCash, settings.currency)}</span>
          </div>
          <div className="flex justify-between py-1 text-emerald-700 dark:text-emerald-400">
            <span>+ تحصيلات المبيعات النقدية:</span>
            <span className="font-bold">{formatCurrency(shift.totalCashSales, settings.currency)}</span>
          </div>
          <div className="flex justify-between py-1 text-cyan-700 dark:text-cyan-400">
            <span>+ إضافات نقدية أخرى:</span>
            <span className="font-bold">{formatCurrency(shift.totalCashAdditions ?? 0, settings.currency)}</span>
          </div>
          {!isZReport || (shift.paymentMethodTotals && Object.keys(shift.paymentMethodTotals).length > 0) ? (
            nonCashTotals.map(([method, amount]) => (
                <div key={method} className="flex justify-between py-1 text-blue-700 dark:text-blue-400">
                  <span>{NON_CASH_METHOD_LABELS[method as PaymentMethod] ?? method}:</span>
                  <span className="font-bold">{formatCurrency(amount ?? 0, settings.currency)}</span>
                </div>
              ))
          ) : (
            // Old shift records closed before the per-method breakdown existed —
            // fall back to the legacy lumped-together "Visa" total.
            <div className="flex justify-between py-1 text-blue-700 dark:text-blue-400">
              <span>مبيعات غير نقدية (فيزا/محافظ/تحويل):</span>
              <span className="font-bold">{formatCurrency(shift.totalVisaSales, settings.currency)}</span>
            </div>
          )}
          <div className="flex justify-between py-1 text-indigo-700 dark:text-indigo-400">
            <span>المبيعات الآجلة (حساب عميل):</span>
            <span className="font-bold">{formatCurrency(shift.totalCreditSales, settings.currency)}</span>
          </div>
          <div className="flex justify-between py-1 text-amber-700 dark:text-amber-400">
            <span>- المرتجعات النقدية:</span>
            <span className="font-bold">{formatCurrency(shift.totalRefunds, settings.currency)}</span>
          </div>
          <div className="flex justify-between py-1 text-rose-700 dark:text-rose-400">
            <span>- المصروفات النقدية:</span>
            <span className="font-bold">{formatCurrency(shift.totalExpenses, settings.currency)}</span>
          </div>

          <div className="flex justify-between py-2 border-t border-line font-bold text-sm text-ink mt-2">
            <span>إجمالي المبيعات الكامل:</span>
            <span>{formatCurrency(shift.totalSalesAmount, settings.currency)}</span>
          </div>
        </div>

        <div className="p-3 rounded-lg border border-brand-200 dark:border-brand-500/20 bg-brand-50/50 dark:bg-brand-500/10 space-y-2 text-xs">
          <div className="flex justify-between font-semibold text-brand-900 dark:text-brand-300">
            <span>المبلغ المتوقع بالدرج:</span>
            <span className="font-bold text-sm">{formatCurrency(shift.expectedCash, settings.currency)}</span>
          </div>

          {isZReport && (
            <>
              <div className="flex justify-between font-semibold text-ink">
                <span>المبلغ الفعلي المقفول:</span>
                <span className="font-bold text-sm">{formatCurrency(shift.closingCashActual ?? 0, settings.currency)}</span>
              </div>
              <div className="flex justify-between items-center pt-1 border-t border-brand-200">
                <span>الفارق (العجز / الزيادة):</span>
                <span>
                  {shift.difference === undefined || shift.difference === 0 ? (
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold">مطابق 100%</span>
                  ) : shift.difference < 0 ? (
                    <span className="text-rose-700 dark:text-rose-400 font-bold">عجز {formatCurrency(Math.abs(shift.difference), settings.currency)}</span>
                  ) : (
                    <span className="text-blue-700 dark:text-blue-400 font-bold">زيادة {formatCurrency(shift.difference, settings.currency)}</span>
                  )}
                </span>
              </div>
            </>
          )}
        </div>

        {isZReport && shift.closingPaymentMethodActuals && (
          <div className="p-3 rounded-lg border border-line space-y-3 text-xs">
            <div className="font-bold text-ink">مطابقة التحصيلات غير النقدية</div>
            {reconciledMethods.map((method) => {
              const actual = shift.closingPaymentMethodActuals?.[method];
              if (actual === undefined) return null;
              const expected = shift.paymentMethodTotals?.[method] ?? 0;
              const difference = shift.paymentMethodDifferences?.[method] ?? Math.round((actual - expected) * 100) / 100;
              return (
                <div key={method} className="space-y-1 border-b border-line-soft pb-2">
                  <div className="font-semibold">{PAYMENT_METHOD_LABELS[method]}</div>
                  <div className="flex justify-between"><span>المسجل:</span><span>{formatCurrency(expected, settings.currency)}</span></div>
                  <div className="flex justify-between"><span>الفعلي:</span><span>{formatCurrency(actual, settings.currency)}</span></div>
                  <div className={`flex justify-between font-bold ${difference < 0 ? "text-rose-600" : difference > 0 ? "text-blue-600" : "text-emerald-600"}`}>
                    <span>{difference === 0 ? "مطابق" : difference < 0 ? "عجز:" : "زيادة:"}</span>
                    <span>{formatCurrency(Math.abs(difference), settings.currency)}</span>
                  </div>
                </div>
              );
            })}
            <div className="flex justify-between font-bold text-sm">
              <span>إجمالي المبالغ الفعلية (الدرج + غير النقدي):</span>
              <span>{formatCurrency((shift.closingCashActual ?? 0) + reconciledMethods.reduce((sum, method) => sum + (shift.closingPaymentMethodActuals?.[method] ?? 0), 0), settings.currency)}</span>
            </div>
          </div>
        )}

        {shift.note && (
          <div className="text-xs text-ink-muted bg-surface p-2.5 rounded-lg border border-line">
            <span className="font-semibold text-ink">ملاحظات:</span> {shift.note}
          </div>
        )}
      </div>
    </Dialog>
  );
}
