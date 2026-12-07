import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Gift, Sparkles, X, ArrowLeft } from "lucide-react";
import { Button } from "../ui/Button";
import { cn } from "../../lib/utils";

interface TourStep {
  id: string;
  titleAr: string;
  descAr: string;
  route: string;
  ctaAr: string;
}

const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "pos",
    titleAr: "1. اعمل أول فاتورة كاشير في 10 ثواني",
    descAr: "افتح نقطة البيع (POS)، اختار أي قطعة أو امسح باركود، ودوس F10 لطباعة الإيصال وتحديث المخزون والخزينة فورًا.",
    route: "/pos",
    ctaAr: "افتح الكاشير الآن",
  },
  {
    id: "catalog",
    titleAr: "2. جرّب البحث بنوع العربية وبدائل القطع",
    descAr: "في مستكشف القطع، اختار العربية والموديل (من 352 ماركة و 3,058 موديل) عشان يطلعلك القطع المتوافقة والبدائل ومكان الرف.",
    route: "/parts-finder",
    ctaAr: "افتح مستكشف القطع",
  },
  {
    id: "dues",
    titleAr: "3. شوف مين من العملاء عليه فلوس متأخرة",
    descAr: "صفحة المستحقات والأقساط بتجمعلك كل الفواتير الآجلة والشيكات اللي قربت تستحق مع كشف حساب جاهز للطباعة أو واتساب.",
    route: "/dues",
    ctaAr: "افتح المستحقات",
  },
  {
    id: "dashboard",
    titleAr: "4. اعرف مكسبك النهاردة والنواقص والبضاعة الراكدة",
    descAr: "لوحة التحكم بتديك صافي الربح اليومي، الأصناف اللي قربت تخلص، وقيمة المخزون الراكد (+90 يوم) في لمحة واحدة.",
    route: "/",
    ctaAr: "افتح لوحة التحكم",
  },
  {
    id: "packages",
    titleAr: "5. بدّل بين الباقات وشوف حاسبة التوفير",
    descAr: "جرّب تبديل الباقة من الشريط العلوي (Starter / Pro / Business / Enterprise) واحسب محلك هيوفر كام مع PartFlow!",
    route: "/",
    ctaAr: "افتح الباقات وحاسبة التوفير",
  },
];

interface GuidedTourOverlayProps {
  open: boolean;
  onClose: () => void;
  tourBonusClaimed: boolean;
  onClaimBonus: () => Promise<void>;
  onOpenPricing: () => void;
}

export function GuidedTourOverlay({
  open,
  onClose,
  tourBonusClaimed,
  onClaimBonus,
  onOpenPricing,
}: GuidedTourOverlayProps) {
  const navigate = useNavigate();
  const [completed, setCompleted] = useState<string[]>([]);
  const [claiming, setClaiming] = useState(false);

  if (!open) return null;

  const allDone = completed.length === TOUR_STEPS.length;

  function markAndGo(step: TourStep) {
    setCompleted((prev) => (prev.includes(step.id) ? prev : [...prev, step.id]));
    if (step.id === "packages") {
      onOpenPricing();
    } else {
      navigate(step.route);
    }
  }

  async function handleClaim() {
    setClaiming(true);
    try {
      await onClaimBonus();
      onClose();
    } finally {
      setClaiming(false);
    }
  }

  return (
    <div
      className="fixed bottom-4 left-4 z-[80] w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-2xl dark:border-blue-900/60 dark:bg-slate-900"
      dir="rtl"
    >
      <div className="flex items-center justify-between bg-gradient-to-l from-blue-700 to-indigo-700 px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-300" />
          <div>
            <div className="text-xs font-black">جولة PartFlow السريعة (3 دقايق)</div>
            <div className="text-[10px] text-blue-100">
              {tourBonusClaimed
                ? "تم استلام مكافأة +5 فواتير مجانية ✓"
                : "كمّل الـ 5 خطوات واكسب +5 فواتير إضافية مجانًا!"}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white"
          aria-label="إغلاق الجولة"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Progress */}
      <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-800/50">
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
          <span>التقدم: {completed.length} من {TOUR_STEPS.length}</span>
          <span>{Math.round((completed.length / TOUR_STEPS.length) * 100)}%</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${(completed.length / TOUR_STEPS.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="max-h-[340px] space-y-2 overflow-y-auto p-3">
        {TOUR_STEPS.map((step) => {
          const done = completed.includes(step.id);
          return (
            <div
              key={step.id}
              className={cn(
                "rounded-xl border p-3 transition",
                done
                  ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                  : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900",
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">{step.titleAr}</div>
                {done && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">{step.descAr}</p>
              <button
                type="button"
                onClick={() => markAndGo(step)}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-extrabold text-blue-600 hover:underline dark:text-blue-400"
              >
                {step.ctaAr}
                <ArrowLeft className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {allDone && !tourBonusClaimed && (
        <div className="border-t border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
          <Button type="button" className="w-full bg-emerald-600 hover:bg-emerald-700" disabled={claiming} onClick={handleClaim}>
            <Gift className="ml-1.5 h-4 w-4" />
            {claiming ? "جاري إضافة المكافأة..." : "استلم مكافأتك الآن (+5 فواتير مجانية)"}
          </Button>
        </div>
      )}
    </div>
  );
}
