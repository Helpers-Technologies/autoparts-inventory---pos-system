import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowRight, Printer, Wand2 } from "lucide-react";
import JsBarcode from "jsbarcode";
import { Button } from "../components/ui/Button";
import { generateEAN13, isValidEAN13 } from "../lib/barcode";
import { hasPermission } from "../lib/permissions";
import { useFeatures } from "../lib/useFeatures";
import { useAuth } from "../store/AuthContext";
import { useCatalog } from "../store/CatalogContext";

export function ProductBarcodePrintPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const count = Number(params.get("copies") ?? "1");
  const copies = Number.isInteger(count) ? Math.max(1, Math.min(100, count)) : 1;
  const { products, updateProduct } = useCatalog();
  const { currentUser, auth } = useAuth();
  const { isEnabled } = useFeatures();
  const barcodeEnabled = isEnabled("barcodeSystem");
  const product = products.find(item => item.id === id);
  const barcode = product?.barcode ?? "";
  const printable = isValidEAN13(barcode);
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const isInternalPrint = Boolean(window.desktopAPI?.isInternalPrint);
  const authorized = isInternalPrint || (auth.isAuthenticated && hasPermission(currentUser, "products"));
  const canGenerate = !isInternalPrint && barcodeEnabled && hasPermission(currentUser, "products", "edit");

  useEffect(() => {
    if (!authorized || !barcodeEnabled || !printable || !containerRef.current) return;
    for (const svg of containerRef.current.querySelectorAll<SVGSVGElement>("svg[data-barcode]")) {
      JsBarcode(svg, barcode, {
        format: "EAN13",
        width: 2,
        height: 70,
        displayValue: true,
        fontSize: 13,
        margin: 6,
        background: "#ffffff",
        lineColor: "#000000",
      });
    }
    if (isInternalPrint) window.print();
  }, [authorized, barcode, barcodeEnabled, copies, isInternalPrint, printable]);

  function generateBarcode() {
    if (!product || barcode || !canGenerate) return;
    const used = new Set(products.flatMap(item => item.barcode ? [item.barcode] : []));
    const generated = generateEAN13(used);
    if (!generated) {
      setError("تعذّر العثور على رقم باركود متاح. أعد المحاولة.");
      return;
    }
    updateProduct(product.id, { barcode: generated });
    setError("");
  }

  if (!authorized) return <p className="p-4">ليس لديك صلاحية لعرض هذه الصفحة</p>;
  const unavailable = !barcodeEnabled ? "نظام الباركود غير مفعل في الباقة الحالية"
    : !product ? "المنتج غير موجود"
    : !barcode ? "هذا المنتج ليس له باركود"
    : !printable ? "رقم الباركود غير صالح للطباعة" : "";

  return (
    <>
      {!isInternalPrint && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-3">
          <Button variant="outline" onClick={() => navigate(product ? `/products/${product.id}` : "/products")}>
            <ArrowRight className="h-4 w-4" aria-hidden="true" /> رجوع
          </Button>
          {product && !barcode && canGenerate && <Button onClick={generateBarcode}>
            <Wand2 className="h-4 w-4" aria-hidden="true" /> توليد باركود
          </Button>}
          {!unavailable && <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" /> طباعة الباركود
          </Button>}
        </div>
      )}
      {error && <p role="alert" className="no-print p-4 text-sm text-red-600">{error}</p>}
      {unavailable && <p className="p-4 text-sm text-ink-muted">{unavailable}</p>}
      {product && !unavailable && (
        <div ref={containerRef} dir="rtl" className="flex flex-wrap gap-[6px] bg-white p-[10px] font-[Arial,sans-serif] text-black">
          {Array.from({ length: copies }, (_, index) => (
            <div key={index} className="inline-flex w-[200px] flex-col items-center border border-dashed border-[#bbb] bg-white px-[10px] pb-1 pt-[6px]">
              <div className="mb-0.5 max-w-[180px] truncate text-center text-xs font-bold">{product.name}</div>
              <div className="mb-1 text-[10px] text-[#555]">{product.code}</div>
              <svg data-barcode className="max-w-[180px]" aria-label={barcode} />
            </div>
          ))}
          <style>{"@media print { body { margin: 0; } @page { margin: 8mm; } }"}</style>
        </div>
      )}
    </>
  );
}
