import { useEffect, useRef, useState } from "react";
import { printColumnLabels, resolveInvoicePrintTemplate, type PrintTemplateSnapshot } from "../../lib/invoicePrintTemplate";
import { printCurrentDocument } from "../../lib/print";
import { useSettings } from "../../store/SettingsContext";
import { useAuth } from "../../store/AuthContext";
import { formatCurrency, formatDate } from "../../lib/format";
import type { CustomerAddressSnapshot, DeliveryMethod, InvoiceLine, SalesVat, Settings } from "../../types";
import { EInvoiceQrBlock } from "../einvoicing/EInvoiceQrBlock";

interface Props {
  invoiceId?: string;
  sellerTaxId?: string;
  buyerTaxId?: string;
  invoiceNumber: string;
  date: string;
  partyName: string;
  driverName?: string;
  lines: InvoiceLine[];
  total: number;
  discount?: number;
  discountCode?: string;
  amountPaid: number;
  remaining: number;
  notes?: string;
  paymentLabel?: string;
  customerBalance?: number;
  customerName?: string;
  overpayment?: number;
  cashierName?: string;
  vehicleLabel?: string;
  branchName?: string;
  collectOnDelivery?: boolean;
  deliveryMethod?: DeliveryMethod;
  deliveryAddress?: CustomerAddressSnapshot;
  shippingProviderName?: string;
  shippingFee?: number;
  vat?: SalesVat;
  settingsOverride?: Settings;
  showToolbar?: boolean;
  printTemplate?: PrintTemplateSnapshot;
}

export function ReceiptPrintLayout({ settingsOverride, showToolbar = true, ...props }: Props) {
  const { settings: contextSettings } = useSettings();
  const { licenseStatus } = useAuth();
  const isTrialPrint = licenseStatus?.mode === "trial";
  const isDemoPrint = isTrialPrint && licenseStatus?.trial?.workspaceMode === "demo";
  const settings = settingsOverride ?? contextSettings;
  const template = resolveInvoicePrintTemplate(settings, "receipt", props.printTemplate);
  const { widthMm, fields, columns } = template;
  const narrow = widthMm === 57;
  const body = useRef<HTMLDivElement>(null);
  const [heightMm, setHeightMm] = useState(120);

  useEffect(() => {
    const node = body.current;
    if (!node) return;
    const update = () => setHeightMm(Math.max(50, Math.ceil(node.scrollHeight * 25.4 / 96 + 8)));
    update();
    if (!globalThis.ResizeObserver) return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [widthMm]);

  useEffect(() => {
    if (!showToolbar) return;
    const prev = document.title;
    document.title = `إيصال مبيعات ${props.invoiceNumber}`;
    return () => {
      document.title = prev;
    };
  }, [props.invoiceNumber, showToolbar]);

  const overpayment = props.overpayment ?? 0;
  const totalCollected = props.amountPaid + overpayment;
  const isCollectOnDelivery = props.collectOnDelivery === true;

  return (
    <div className="receipt-print-root bg-white text-black mx-auto text-xs" dir="rtl"
      style={{ width: widthMm + "mm", maxWidth: "100%" }} data-print-template={template.version}
      data-print-width-mm={widthMm} data-print-height-mm={heightMm}>
      <style dangerouslySetInnerHTML={{
        __html: `
          @media print {
            @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
            body { background: white; -webkit-print-color-adjust: exact; print-color-adjust: exact; margin: 0; }
            .no-print { display: none !important; }
            .receipt-container { width: 100% !important; box-shadow: none !important; margin: 0 !important; }
            .receipt-line { break-inside: avoid; }
          }
          .receipt-print-root {
            font-family: 'Cairo', sans-serif !important;
          }
        `
      }} />

      {/* Screen toolbar */}
      {showToolbar ? <div className="no-print flex items-center justify-between mb-4 pb-2 border-b">
        <button
          onClick={() => window.history.back()}
          className="text-xs text-gray-600 hover:text-black flex items-center gap-1 bg-gray-100 border rounded px-2 py-1"
        >
          ← رجوع
        </button>
        <button
          onClick={() => void printCurrentDocument()}
          className="py-1 px-3 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700"
        >
          طباعة
        </button>
        {window.desktopAPI?.print?.saveCurrentPdf && <button type="button" className="rounded border px-3 py-1 text-sm"
          onClick={() => void window.desktopAPI?.print?.saveCurrentPdf?.()}>حفظ PDF</button>}
      </div> : null}

      <div ref={body} className="receipt-container w-full p-2">
        {/* Header */}
        <div className="text-center mb-3">
          {fields.includes("logo") && settings.logoImage ? (
            <img src={settings.logoImage} alt="شعار المحل" className="mx-auto mb-2 h-14 w-14 object-contain" />
          ) : null}
          <h1 className="font-bold text-sm">{settings.companyNameAr || settings.companyName || "الشركة"}</h1>
          {settings.shopPhone ? <p className="mt-0.5 text-[10px] text-gray-600">موبايل المحل: {settings.shopPhone}</p> : null}
        </div>

        {/* Info */}
        <div className={`mb-2 grid ${narrow ? "grid-cols-1" : "grid-cols-2"} gap-x-3 gap-y-1 border-b pb-2 text-[9.5px]`}>
          <ReceiptInfo label="رقم الفاتورة" value={props.invoiceNumber} bold />
          <ReceiptInfo label="التاريخ" value={formatDate(props.date)} />
          <ReceiptInfo label="العميل" value={props.partyName} bold />
          {(isCollectOnDelivery || props.paymentLabel) ? (
            <ReceiptInfo label="الدفع" value={isCollectOnDelivery ? "عند الاستلام" : props.paymentLabel ?? "—"} bold={isCollectOnDelivery} />
          ) : null}
          {props.cashierName ? <ReceiptInfo label="الكاشير" value={props.cashierName} /> : null}
          {props.branchName ? <ReceiptInfo label="الفرع" value={props.branchName} /> : null}
          {props.vehicleLabel ? (
            <div className={narrow ? "" : "col-span-2"}>
              <ReceiptInfo label="السيارة" value={props.vehicleLabel} bold />
            </div>
          ) : null}
          {props.deliveryMethod && props.deliveryMethod !== "pickup" ? (
            <div className={narrow ? "space-y-1 border-t border-dashed pt-1" : "col-span-2 space-y-1 border-t border-dashed pt-1"}>
              <ReceiptInfo label="التوصيل" value={props.deliveryMethod === "branch_driver" ? `سائق الفرع${props.driverName ? ` — ${props.driverName}` : ""}` : props.shippingProviderName || "شركة شحن"} />
              {props.deliveryAddress ? <ReceiptInfo label="العنوان" value={`${props.deliveryAddress.governorate}، ${props.deliveryAddress.city} — ${props.deliveryAddress.addressLine}`} /> : null}
            </div>
          ) : null}
        </div>

        {/* Lines */}
        <div className="border-b pb-2 mb-3">
          <table className={`w-full table-fixed text-right ${narrow ? "text-[9px]" : "text-[10px]"}`}>
            <thead><tr className="border-b">{columns.map(column => (
              <th key={column} scope="col" className={column === "product" ? "w-2/5 py-1" : "py-1 text-center"}>{printColumnLabels[column]}</th>
            ))}</tr></thead>
            <tbody>{props.lines.map(line => {
              const cells = {
                product: <>{line.productName}{fields.includes("partNumber") && line.partNumber && (
                  <small className="block font-mono text-[8px] text-gray-500" dir="ltr">{line.partNumber}{line.partBrand ? ` · ${line.partBrand}` : ""}{line.warrantyMonths ? ` · ضمان ${line.warrantyMonths} شهر` : ""}</small>
                )}</>,
                quantity: <>{line.quantity}<small className="block">{line.unit}</small></>,
                price: formatCurrency(line.price, settings.currency),
                total: formatCurrency(line.subtotal, settings.currency),
              };
              return <tr key={line.id} className="receipt-line align-top">{columns.map(column => (
                <td key={column} className={`break-words py-1 ${column === "product" ? "font-medium" : "text-center"}`}>{cells[column]}</td>
              ))}</tr>;
            })}</tbody>
          </table>
        </div>

        {/* Financials */}
        <div className="space-y-1 text-[10px] border-b pb-2 mb-3">
          <div className="flex justify-between">
            <span>إجمالي البنود:</span>
            <span>{formatCurrency(props.lines.reduce((sum, line) => sum + line.subtotal, 0), settings.currency)}</span>
          </div>
          {props.discount ? (
            <div className="flex justify-between text-red-600">
              <span>{props.discountCode ? `الخصم (${props.discountCode}):` : "الخصم:"}</span>
              <span>-{formatCurrency(props.discount, settings.currency)}</span>
            </div>
          ) : null}
          {props.vat && <div className="flex justify-between gap-2">
            <span>{props.vat.mode === "inclusive" ? "الضريبة المشمولة" : "ضريبة القيمة المضافة"}</span>
            <span>{formatCurrency(props.vat.amount, settings.currency)}</span>
          </div>}
          {props.shippingFee ? <div className="flex justify-between text-blue-700"><span>رسوم التوصيل:</span><span>+{formatCurrency(props.shippingFee, settings.currency)}</span></div> : null}
          <div className="flex justify-between font-bold text-[11px] pt-1 border-t border-dashed">
            <span>الصافي المطلوب:</span>
            <span>{formatCurrency(props.total, settings.currency)}</span>
          </div>
          {isCollectOnDelivery ? (
            <>
              <div className="flex justify-between font-bold text-[11px] text-amber-700 pt-1 border-t border-dashed">
                <span>حالة التحصيل:</span>
                <span>غير محصّل — دفع عند الاستلام</span>
              </div>
              <div className="flex justify-between font-bold text-[11px]">
                <span>المطلوب عند التسليم:</span>
                <span>{formatCurrency(props.total, settings.currency)}</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>المدفوع:</span>
                <span>{formatCurrency(totalCollected, settings.currency)}</span>
              </div>
              <div className={`flex justify-between ${props.remaining > 0 ? "text-red-600" : "text-gray-700"}`}>
                  <span>الباقي:</span>
                  <span>{formatCurrency(props.remaining, settings.currency)}</span>
              </div>
              {overpayment > 0 ? (
                <div className="flex justify-between text-blue-600">
                  <span>الرصيد الزائد:</span>
                  <span>{formatCurrency(overpayment, settings.currency)}</span>
                </div>
              ) : null}
            </>
          )}
        </div>

        {props.invoiceId ? (
          <EInvoiceQrBlock
            invoiceId={props.invoiceId}
            sellerTaxId={props.sellerTaxId}
            buyerTaxId={props.buyerTaxId}
            variant="receipt"
          />
        ) : null}

        {/* Footer */}
        <div className="text-center space-y-1 text-[9px] text-gray-500 pt-1">
          {fields.includes("notes") && props.notes && <p className="whitespace-pre-line">{props.notes}</p>}
          {fields.includes("footer") && settings.invoiceFooter && <p className="whitespace-pre-line leading-relaxed">{settings.invoiceFooter}</p>}
          {isTrialPrint && (
            <p className="mt-1 border-t border-dashed border-gray-400 pt-1 text-[9px] font-bold text-gray-800">
              {isDemoPrint
                ? "إيصال تجريبي افتراضي — غير صالح للبيع · PartFlow by DarTech"
                : "نسخة تجريبية — PartFlow by DarTech · للتفعيل 01118445625"}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function ReceiptInfo({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex min-w-0 items-baseline gap-1 leading-4">
      <span className="shrink-0 text-gray-500">{label}:</span>
      <span className={`min-w-0 break-words ${bold ? "font-bold" : "font-medium"}`}>{value}</span>
    </div>
  );
}
