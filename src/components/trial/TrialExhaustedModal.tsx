import { useState, type FormEvent } from "react";
import { Lock, MessageCircle, ShieldCheck, Sparkles, X } from "lucide-react";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { useToast } from "../ui/Toast";
import { buildPlanWhatsappUrl } from "../../data/catalogPackages2026";
import type { TrialStatus } from "../../types";

interface TrialExhaustedModalProps {
  open: boolean;
  onClose: () => void;
  trial: TrialStatus;
  machineCode?: string;
  customMessage?: string | null;
  onActivateSerial: (serial: string) => Promise<{ ok: boolean; message?: string }>;
  onOpenPricing: () => void;
  onResetDemoSandbox?: () => void;
  isDemoResetRequired?: boolean;
}

export function TrialExhaustedModal({
  open,
  onClose,
  trial,
  machineCode,
  customMessage,
  onActivateSerial,
  onOpenPricing,
  onResetDemoSandbox,
  isDemoResetRequired = false,
}: TrialExhaustedModalProps) {
  const toast = useToast();
  const [serial, setSerial] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!serial.trim()) return;
    setSubmitting(true);
    const res = await onActivateSerial(serial.trim());
    setSubmitting(false);
    if (res.ok) {
      toast.success("مبروك! تم تفعيل نسختك الكاملة بنجاح", "كل بياناتك محفوظة وجاهزة للعمل بدون أي قيود.");
      onClose();
    } else {
      toast.error("تعذّر التفعيل", res.message || "تأكد من صحة سيريال التفعيل.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between bg-gradient-to-l from-amber-500 to-orange-600 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-white/20 p-2">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-black">
                {isDemoResetRequired
                  ? "وصلت للحد التجريبي داخل البيانات الجاهزة"
                  : "اكتمل رصيد التجربة المجانية — بياناتك محفوظة بالكامل!"}
              </h2>
              <p className="text-xs text-amber-50">
                {customMessage || "تقدر تتصفح كل بياناتك دلوقتي، وأول ما تفعل السيريال هتكمل شغلك فورًا بدون فقد سجل واحد."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-white/80 hover:bg-white/20 hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {isDemoResetRequired && onResetDemoSandbox ? (
            <div className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-4 text-xs dark:border-blue-900 dark:bg-blue-950/30">
              <p className="font-bold text-slate-800 dark:text-slate-100">
                بيئة البيانات الجاهزة مخصصة للاستكشاف — اضغط إعادة ضبط عشان ترجع نظيفة وتكمل استكشافك، أو بدّل لبيانات محلك الحقيقية.
              </p>
              <Button type="button" className="w-full" onClick={onResetDemoSandbox}>
                إعادة ضبط البيانات التجريبية الآن
              </Button>
            </div>
          ) : (
            <>
              {/* Loss Aversion Summary */}
              <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 text-center dark:bg-slate-800/60">
                <div>
                  <div className="text-lg font-black text-blue-600">{trial.usage.salesInvoices}</div>
                  <div className="text-[11px] text-slate-500">فاتورة محفوظة</div>
                </div>
                <div>
                  <div className="text-lg font-black text-emerald-600">{trial.usage.products}</div>
                  <div className="text-[11px] text-slate-500">صنف محفوظ</div>
                </div>
                <div>
                  <div className="text-lg font-black text-amber-600">{trial.usage.parties}</div>
                  <div className="text-[11px] text-slate-500">عميل ومورد</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button type="button" className="flex-1" onClick={onOpenPricing}>
                  <Sparkles className="ml-1.5 h-4 w-4" />
                  شوف الباقات والأسعار (تبدأ من 13.4 ج.م/يوم)
                </Button>
                <a
                  href={buildPlanWhatsappUrl({
                    tier: trial.previewTier,
                    billing: "lifetime",
                    machineCode,
                    extraNote: `خلصت التجربة المجانية (كود التجربة: ${trial.trialCode || "—"}) وعايز أفعّل النسخة الكاملة`,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  تفعيل فوري عبر واتساب
                </a>
              </div>

              <form onSubmit={handleSubmit} className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  معاك سيريال التفعيل (APLIC.)؟ دخّله هنا وفك القيود فورًا:
                </label>
                <div className="flex gap-2">
                  <Input
                    value={serial}
                    onChange={(e) => setSerial(e.target.value)}
                    placeholder="APLIC.eyJ..."
                    dir="ltr"
                    className="flex-1 font-mono text-xs"
                  />
                  <Button type="submit" disabled={submitting || !serial.trim()}>
                    {submitting ? "جاري..." : "تفعيل"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
