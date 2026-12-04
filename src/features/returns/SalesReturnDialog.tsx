import { canApplyDebtFirst } from "@partflow/sales-return-settlement";
import { financialErrorMessage } from "../../lib/moneySafety";
import { moneySum, moneySubtract, moneyAdd } from "@partflow/decimal-money";
import { salesReturnSubtotal, salesReturnUnitPrice, sameFinancialValue } from "../../lib/returnValidation";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Dialog } from "../../components/ui/Dialog";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Table, TBody, TD, TH, THead, TR } from "../../components/ui/Table";
import { useCatalog } from "../../store/CatalogContext";
import { useInvoicing } from "../../store/InvoicingContext";
import { useSettings } from "../../store/SettingsContext";
import { useToast } from "../../components/ui/Toast";
import { getSalesRefundPayments, type RefundPayment } from "../../lib/salesRefund";
import type { SalesInvoice, ReturnLine } from "../../types";
import { formatCurrency, formatDate, PAYMENT_METHOD_LABELS } from "../../lib/format";
import { todayISO, uid } from "../../lib/utils";

export function SalesReturnDialog({
  open,
  onClose,
  invoice,
}: {
  open: boolean;
  onClose: () => void;
  invoice: SalesInvoice;
}) {
  const { addSalesReturn, addSalesReturnAwait, salesReturns, cashEntries = [] } = useInvoicing();
  const { products } = useCatalog();
  const { settings } = useSettings();
  const toast = useToast();
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const canReduceDebt = canApplyDebtFirst(invoice);
  const [refundCollected, setRefundCollected] = useState(() => !canReduceDebt);
  const settlementChanged = !refundCollected && !canReduceDebt;

  function closeDialog() {
    if (saving) return;
    onClose();
  }
  // Products deleted since the sale can't be checked — fail open rather than
  // blocking a legitimate return over data we no longer have.
  function isProductReturnable(productId: string): boolean {
    return products.find((p) => p.id === productId)?.returnable !== false;
  }

  // Return policy days limit verification
  const maxReturnDays = settings.maxReturnDays ?? 14;
  const invoiceDateMs = new Date(invoice.date).getTime();
  const todayMs = new Date().getTime();
  const diffDays = Math.max(0, Math.floor((todayMs - invoiceDateMs) / (1000 * 60 * 60 * 24)));
  const isExpired = maxReturnDays !== 999 && diffDays > maxReturnDays;

  // Compute already-returned quantities per line so users can't over-return
  const returnedQtyByLineId = new Map<string, number>();
  const previousReturns = salesReturns.filter(r => r.originalInvoiceId === invoice.id);
  const previousLines = previousReturns.flatMap(r => r.lines);
  previousReturns.forEach((r) =>
      r.lines.forEach((rl) => {
        const key = rl.sourceLineId ?? rl.id;
        returnedQtyByLineId.set(key, (returnedQtyByLineId.get(key) ?? 0) + rl.quantity);
      })
    );

  const selectedLines = invoice.lines.filter((l) => (quantities[l.id] || 0) > 0);
  let total = 0;
  let maxReturnable = 0;
  let refundable = 0;
  let collected = 0;
  let refundAmount = 0;
  let debtReduction = 0;
  let customerCredit = 0;
  let calculationError: string | undefined;
  let refundPayments: RefundPayment[] = [];
  const subtotals = new Map<string, number>();
  try {
    for (const line of selectedLines) {
      subtotals.set(line.id, salesReturnSubtotal(invoice, line, quantities[line.id], previousLines));
    }
    total = moneySum([...subtotals.values()]);
    const previousReturnsTotal = moneySum(previousReturns.map(r => r.total));
    maxReturnable = Math.max(0, moneySubtract(invoice.total, previousReturnsTotal));
    collected = moneyAdd(invoice.amountReceived, invoice.overpayment ?? 0);
    if (refundCollected) {
      refundable = Math.min(total, collected);
      refundPayments = getSalesRefundPayments(invoice, refundable, salesReturns, cashEntries);
      refundAmount = moneySum(refundPayments.map(payment => payment.amount));
    } else {
      debtReduction = Math.min(total, invoice.remaining);
      customerCredit = moneySubtract(total, debtReduction);
    }
  } catch (error) {
    calculationError = financialErrorMessage(error) || "invalid_money";
  }

  async function handleSave() {
    if (saving || settlementChanged) return;
    if (calculationError){toast.error('تعذر إنشاء المرتجع',calculationError);return;}
    if (isExpired) {
      toast.error(
        "تجاوزت الفاتورة مهلة المرتجعات",
        `تاريخ الفاتورة (${invoice.date}) مضى عليه ${diffDays} يوماً. الحد الأقصى: ${maxReturnDays} يوماً`
      );
      return;
    }
    if (selectedLines.length === 0) {
      toast.error("الرجاء تحديد كميات للإرجاع");
      return;
    }
    const blockedLine = selectedLines.find((l) => !isProductReturnable(l.productId));
    if (blockedLine) {
      toast.error("لا يمكن إرجاع هذا الصنف", `${blockedLine.productName} غير قابل للإرجاع حسب سياسة المنتج`);
      return;
    }
    if (total > maxReturnable + 0.005) {
      toast.error(
        "قيمة المرتجع تتجاوز المتبقي من الفاتورة",
        `الحد الأقصى المتاح للإرجاع: ${maxReturnable.toFixed(2)}`
      );
      return;
    }
    if (refundAmount < refundable && !sameFinancialValue(refundAmount, refundable)) {
      toast.error("تعذر تحديد وسيلة رد المبلغ", "التحصيل الأصلي يتضمن دفعات تاريخية غير نقدية غير موثقة. راجع سجل التحصيل قبل اعتماد المرتجع.");
      return;
    }

    const returnLines: ReturnLine[] = selectedLines.map((l) => {
      const q = quantities[l.id] || 0;
      return {
        id: uid("rl"),
        sourceLineId: l.id,
        productId: l.productId,
        productName: l.productName,
        unit: l.unit,
        quantity: q,
        price: salesReturnUnitPrice(invoice, l),
        costPrice: l.costPrice,
        priceType: l.priceType,
        subtotal: subtotals.get(l.id)!,
        isRetailUnit: l.isRetailUnit,
        unitConversion: l.unitConversion,
      };
    });

    setSaving(true);
    try {
      const request = {
      date: todayISO(),
      originalInvoiceId: invoice.id,
      originalInvoiceNumber: invoice.invoiceNumber,
      customerId: invoice.customerId,
      customerName: invoice.customerName,
      lines: returnLines,
      total,
      refundCash: refundCollected,
      settlementMode: refundCollected ? "original-payment" as const : "debt-first" as const,
      };
      if (addSalesReturnAwait) await addSalesReturnAwait(request);
      else addSalesReturn(request);
    } catch (error) {
      toast.error("تعذر إنشاء المرتجع", financialErrorMessage(error));
      return;
    } finally {
      setSaving(false);
    }

    toast.success("تم إنشاء مرتجع مبيعات بنجاح");
    setQuantities({});
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={closeDialog}
      title={`إنشاء مرتجع - فاتورة ${invoice.invoiceNumber}`}
      width="lg"
      footer={
        <>
          <div className="flex-1 text-right text-lg font-bold text-ink">
            الإجمالي: {formatCurrency(total, settings.currency)}
          </div>
          <Button variant="outline" onClick={closeDialog} disabled={saving}>
            إلغاء
          </Button>
          <Button onClick={handleSave} disabled={saving || selectedLines.length === 0 || isExpired || Boolean(calculationError) || settlementChanged}>
            اعتماد المرتجع
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {calculationError && <div role="alert" className="text-red-600">{calculationError}</div>}
        {settlementChanged && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            تغيّر رصيد الفاتورة. أغلق المرتجع وافتحه من جديد لمراجعة التسوية المتاحة.
          </p>
        )}
        {isExpired && (
          <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 text-sm text-red-700 dark:text-red-300 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
            <div>
              <div className="font-bold">ممنوع الاسترجاع - تجاوز مهلة المرتجعات ({maxReturnDays} يوماً)</div>
              <div className="text-xs text-red-600/80 dark:text-red-300/80 mt-1 leading-relaxed">
                تم إصدار هذه الفاتورة بتاريخ <strong>{formatDate(invoice.date)}</strong> (مضى عليها {diffDays} يوماً).
                تنص سياسة النظام على منع عمل المرتجعات بعد مرور أكثر من {maxReturnDays} يوماً من تاريخ الشراء.
              </div>
            </div>
          </div>
        )}

        <Table>
          <THead>
            <TR>
              <TH>المنتج</TH>
              <TH>السعر</TH>
              <TH>الكمية المتاحة</TH>
              <TH className="w-32">كمية الإرجاع</TH>
              <TH className="text-end">القيمة</TH>
            </TR>
          </THead>
          <TBody>
            {invoice.lines
              .map((l) => ({
                ...l,
                availableQty: Math.max(0, l.quantity - (returnedQtyByLineId.get(l.id) ?? 0)),
              }))
              .filter((l) => l.availableQty > 0)
              .map((l) => {
                const q = quantities[l.id] || 0;
                const returnable = isProductReturnable(l.productId);
                return (
                  <TR key={l.id}>
                    <TD>
                      <div className="flex items-center gap-2">
                        {l.productName}
                        {!returnable && <Badge tone="rose">غير قابل للإرجاع</Badge>}
                      </div>
                    </TD>
                    <TD>{formatCurrency(salesReturnUnitPrice(invoice, l), settings.currency)}</TD>
                    <TD>{l.availableQty}</TD>
                    <TD>
                      <input
                        type="number"
                        min={0}
                        max={l.availableQty}
                        disabled={saving || isExpired || !returnable}
                        title={!returnable ? "هذا المنتج غير قابل للإرجاع حسب سياسة المنتج" : undefined}
                        className="w-full border-line rounded-md text-sm p-1.5 focus:border-brand-500 focus:ring-brand-500 disabled:opacity-50"
                        value={q || ""}
                        onChange={(e) => {
                          let val = Number(e.target.value);
                          if (val < 0) val = 0;
                          if (val > l.availableQty) val = l.availableQty;
                          setQuantities((prev) => ({ ...prev, [l.id]: val }));
                        }}
                      />
                    </TD>
                    <TD className="text-end font-medium">
                      {formatCurrency(subtotals.get(l.id) ?? 0, settings.currency)}
                    </TD>
                  </TR>
                );
              })}
          </TBody>
        </Table>

        {canReduceDebt && (
          <fieldset disabled={saving} className="min-w-0 space-y-2">
            <legend className="mb-2 text-sm font-semibold text-ink">تسوية المرتجع</legend>
            <label className="flex items-start gap-2 text-sm text-ink">
              <input type="radio" name="sales-return-settlement" checked={!refundCollected}
                onChange={() => setRefundCollected(false)} className="mt-0.5 accent-brand-600" />
              <span>خصم من المديونية المتبقية أولًا</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-ink has-[:disabled]:text-ink-muted">
              <input type="radio" name="sales-return-settlement" checked={refundCollected}
                disabled={collected <= 0} onChange={() => setRefundCollected(true)}
                className="mt-0.5 accent-brand-600" />
              <span>رد المبلغ عبر وسائل التحصيل الأصلية</span>
            </label>
          </fieldset>
        )}

        {!refundCollected ? (
          <div aria-live="polite" className="bg-surface-muted border border-line rounded-lg p-4 space-y-2 text-sm text-ink">
            <div className="flex justify-between gap-3">
              <span>خصم من المديونية</span>
              <strong>{formatCurrency(debtReduction, settings.currency)}</strong>
            </div>
            {customerCredit > 0 && (
              <div className="flex justify-between gap-3">
                <span>رصيد دائن للعميل</span>
                <strong>{formatCurrency(customerCredit, settings.currency)}</strong>
              </div>
            )}
            <p className="text-ink-muted">{collected <= 0
              ? "لا يوجد مبلغ محصل متاح للرد على هذه الفاتورة."
              : "يبقى المبلغ المحصل في الخزينة."}</p>
          </div>
        ) : (
          <div className="bg-surface-muted border border-line rounded-lg p-4 space-y-2">
            <div className="text-sm font-semibold text-ink">وسيلة الإرجاع (تلقائية حسب التحصيل الأصلي)</div>
            {refundPayments.length > 0 ? refundPayments.map((payment) => (
              <div key={payment.paymentMethod} className="flex justify-between text-sm text-ink-muted">
                <span>{PAYMENT_METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod}</span>
                <strong>{formatCurrency(payment.amount, settings.currency)}</strong>
              </div>
            )) : <p className="text-sm text-ink-muted">
              {total === 0 ? `وسيلة الشراء: ${PAYMENT_METHOD_LABELS[invoice.paymentMethod ?? "cash"] ?? invoice.paymentMethod}` : "لا يوجد مبلغ محصل متاح للرد على هذه الفاتورة."}
            </p>}
            <p className="text-xs text-ink-faint">يرد المبلغ المدفوع بنفس وسيلة التحصيل، وتقل المديونية بمقدار الجزء غير المدفوع من المرتجع. عند تعدد وسائل التحصيل يوزع الرد عليها تلقائيًا.</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
