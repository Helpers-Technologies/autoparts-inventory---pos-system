import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { EInvoicingDocumentSummary } from "../../types";

interface EInvoiceQrBlockProps {
  invoiceId?: string;
  document?: EInvoicingDocumentSummary | null;
  sellerTaxId?: string;
  buyerTaxId?: string;
  variant?: "a4" | "receipt";
}

const STATUS_AR: Record<string, string> = {
  cleared: "معتمدة (Cleared)",
  reported: "مبلّغة (Reported)",
  valid: "صحيحة ومعتمدة (Valid)",
  queued: "بانتظار الإرسال",
  submitting: "جارٍ الإرسال",
  failed_retryable: "إعادة محاولة مجدولة",
  rejected: "مرفوضة",
  invalid: "غير صالحة",
  cancelled: "ملغاة ضريبياً",
};

export function EInvoiceQrBlock({
  invoiceId,
  document: providedDoc,
  sellerTaxId,
  buyerTaxId,
  variant = "a4",
}: EInvoiceQrBlockProps) {
  const [doc, setDoc] = useState<EInvoicingDocumentSummary | null>(providedDoc ?? null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  useEffect(() => {
    if (providedDoc !== undefined) {
      setDoc(providedDoc);
      return;
    }
    if (!invoiceId || !window.desktopAPI?.integrations?.einvoicing) return;
    let active = true;
    window.desktopAPI.integrations.einvoicing
      .getSourceStatus({ sourceType: "salesInvoice", sourceId: invoiceId })
      .then((res) => {
        if (active && res?.ok) setDoc(res.primary ?? null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [invoiceId, providedDoc]);

  const qrContent = doc?.qr || doc?.verificationUrl || "";

  useEffect(() => {
    if (!qrContent) {
      setQrDataUrl("");
      return;
    }
    let active = true;
    QRCode.toDataURL(qrContent, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: variant === "receipt" ? 136 : 112,
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => { active = false; };
  }, [qrContent, variant]);

  if (!doc || !qrDataUrl) return null;

  const statusLabel = STATUS_AR[doc.status] || doc.status;
  const platformLabel = doc.platform === "zatca" ? "هيئة الزكاة والضريبة والجمارك (ZATCA)" : "مصلحة الضرائب المصرية (ETA)";

  if (variant === "receipt") {
    return (
      <div className="border-t border-dashed border-gray-400 pt-2 mt-2 text-center space-y-1">
        <div className="text-[10px] font-bold text-gray-800">فاتورة إلكترونية — {statusLabel}</div>
        <div className="flex justify-center">
          <img src={qrDataUrl} alt="E-Invoice QR" className="w-[120px] h-[120px]" />
        </div>
        {doc.uuid ? (
          <div className="text-[8px] font-mono break-all text-gray-700" dir="ltr">
            UUID: {doc.uuid}
          </div>
        ) : null}
        {sellerTaxId ? (
          <div className="text-[9px] text-gray-700">الرقم الضريبي للبائع: <span className="font-mono">{sellerTaxId}</span></div>
        ) : null}
        {buyerTaxId ? (
          <div className="text-[9px] text-gray-700">الرقم الضريبي للمشتري: <span className="font-mono">{buyerTaxId}</span></div>
        ) : null}
        {doc.taxSnapshot?.taxAmountText ? (
          <div className="text-[9px] text-gray-700">
            ضريبة القيمة المضافة ({doc.taxSnapshot.vatRate ?? 0}%): <span className="font-mono">{doc.taxSnapshot.taxAmountText}</span>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      style={{
        marginTop: 10,
        padding: "8px 10px",
        border: "1px solid #cbd5e1",
        borderRadius: 8,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        background: "#f8fafc",
      }}
    >
      <div style={{ flex: 1, fontSize: 10, color: "#334155", lineHeight: 1.6 }}>
        <div style={{ fontWeight: 700, color: "#0f172a", marginBottom: 2 }}>
          الفاتورة الإلكترونية الضريبية — {platformLabel}
        </div>
        <div>
          <span style={{ color: "#64748b" }}>الحالة الضريبية: </span>
          <strong>{statusLabel}</strong>
          {doc.environment !== "production" ? (
            <span style={{ marginRight: 6, color: "#b45309" }}>[{doc.environment.toUpperCase()}]</span>
          ) : null}
        </div>
        {doc.uuid ? (
          <div dir="ltr" style={{ fontFamily: "monospace", fontSize: 9, textAlign: "right" }}>
            UUID: {doc.uuid}
          </div>
        ) : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {sellerTaxId ? <span>الرقم الضريبي للبائع: <strong style={{ fontFamily: "monospace" }}>{sellerTaxId}</strong></span> : null}
          {buyerTaxId ? <span>الرقم الضريبي للمشتري: <strong style={{ fontFamily: "monospace" }}>{buyerTaxId}</strong></span> : null}
          {doc.taxSnapshot?.taxAmountText ? (
            <span>
              ضريبة القيمة المضافة ({doc.taxSnapshot.vatRate ?? 0}%):{" "}
              <strong style={{ fontFamily: "monospace" }}>{doc.taxSnapshot.taxAmountText}</strong>
            </span>
          ) : null}
        </div>
      </div>
      <img
        src={qrDataUrl}
        alt="E-Invoice QR Code"
        style={{ width: 92, height: 92, flexShrink: 0, borderRadius: 4, background: "#fff", padding: 2, border: "1px solid #e2e8f0" }}
      />
    </div>
  );
}
