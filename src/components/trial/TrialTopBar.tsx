import { Crown, Database, RotateCcw, Sparkles, Compass, Headset } from "lucide-react";
import { CATALOG_2026_PLANS, type CatalogTier } from "../../data/catalogPackages2026";
import type { TrialStatus, TrialWorkspaceMode } from "../../types";
import { cn } from "../../lib/utils";

interface TrialTopBarProps {
  trial: TrialStatus;
  onSelectTier: (tier: CatalogTier) => void;
  onSwitchWorkspace: (mode: TrialWorkspaceMode) => void;
  onResetDemo: () => void;
  onOpenPricing: () => void;
  onOpenTour: () => void;
  onOpenActivate: () => void;
  onOpenSupport?: () => void;
}

export function TrialTopBar({
  trial,
  onSelectTier,
  onSwitchWorkspace,
  onResetDemo,
  onOpenPricing,
  onOpenTour,
  onOpenActivate,
  onOpenSupport,
}: TrialTopBarProps) {
  const remainingSales = Math.max(0, trial.quotas.salesInvoices - trial.usage.salesInvoices);
  const isDemo = trial.workspaceMode === "demo";

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/80 bg-gradient-to-l from-slate-900 via-[#0b1f3f] to-[#102c5c] px-3 py-2 text-xs text-white shadow-sm"
      dir="rtl"
    >
      {/* Left: Workspace toggle & remaining quota */}
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-black",
            trial.readOnly
              ? "bg-amber-400 text-slate-950"
              : isDemo
                ? "bg-cyan-400/20 text-cyan-200 ring-1 ring-cyan-400/40"
                : "bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/40",
          )}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {trial.readOnly
            ? "انتهى رصيد التجربة (قراءة فقط)"
            : isDemo
              ? "وضع البيانات التجريبية الجاهزة"
              : `تجربة مجانية · متبقي ${remainingSales}/${trial.quotas.salesInvoices} فاتورة`}
        </span>

        {/* Workspace Switcher */}
        <div className="inline-flex items-center rounded-lg bg-white/10 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => onSwitchWorkspace("demo")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-1 font-bold transition",
              isDemo ? "bg-cyan-400 text-slate-950" : "text-slate-200 hover:bg-white/10",
            )}
          >
            <Database className="h-3 w-3" />
            بيانات جاهزة
          </button>
          <button
            type="button"
            onClick={() => onSwitchWorkspace("real")}
            className={cn(
              "rounded-md px-2 py-1 font-bold transition",
              !isDemo ? "bg-white text-slate-950" : "text-slate-200 hover:bg-white/10",
            )}
          >
            بيانات محلي
          </button>
        </div>

        {isDemo && (
          <button
            type="button"
            onClick={onResetDemo}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-cyan-200 hover:bg-white/20"
            title="إعادة ضبط بيانات التجربة الجاهزة للحالة الأصلية"
          >
            <RotateCcw className="h-3 w-3" />
            إعادة ضبط
          </button>
        )}
      </div>

      {/* Center: Package Simulator Switcher */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="hidden text-[11px] text-slate-300 xl:inline">جرّب باقة:</span>
        <div className="inline-flex rounded-lg bg-white/10 p-0.5 text-[11px]">
          {CATALOG_2026_PLANS.map((plan) => (
            <button
              key={plan.id}
              type="button"
              onClick={() => onSelectTier(plan.id)}
              className={cn(
                "rounded-md px-2 py-1 font-bold transition",
                trial.previewTier === plan.id
                  ? "bg-blue-500 text-white shadow"
                  : "text-slate-200 hover:bg-white/10",
              )}
            >
              {plan.nameEn}
              {plan.mostPopular ? " ★" : ""}
            </button>
          ))}
        </div>
      </div>

      {/* Right: Tour, Pricing, Support, Activate */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenTour}
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/20"
        >
          <Compass className="h-3.5 w-3.5 text-amber-300" />
          الجولة السريعة
        </button>
        <button
          type="button"
          onClick={onOpenPricing}
          className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold text-cyan-200 hover:bg-white/25"
        >
          <Crown className="h-3.5 w-3.5 text-amber-300" />
          الباقات والأسعار
        </button>
        {onOpenSupport && (
          <button
            type="button"
            onClick={onOpenSupport}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-slate-100 hover:bg-white/20"
            title="دعم فني فوري (AnyDesk / RustDesk / TeamViewer / واتساب)"
          >
            <Headset className="h-3.5 w-3.5 text-emerald-300" />
            الدعم
          </button>
        )}
        <button
          type="button"
          onClick={onOpenActivate}
          className="rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-black text-slate-950 transition hover:bg-emerald-400"
        >
          تفعيل النسخة
        </button>
      </div>
    </div>
  );
}
