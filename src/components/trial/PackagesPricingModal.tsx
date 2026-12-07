import { useMemo, useState } from "react";
import {
  Check,
  X,
  Sparkles,
  Calculator,
  Compass,
  MessageCircle,
  ShieldCheck,
  Crown,
  ArrowLeft,
  Minus,
} from "lucide-react";
import {
  CATALOG_2026_PLANS,
  CATALOG_2026_COMPARISON,
  getDailyCostEgp,
  getLifetimeSavings,
  estimateMonthlyLeakageEgp,
  recommendCatalogTier,
  buildPlanWhatsappUrl,
  type CatalogTier,
  type QuizAnswers,
} from "../../data/catalogPackages2026";
import { Button } from "../ui/Button";
import { cn } from "../../lib/utils";

interface PackagesPricingModalProps {
  open: boolean;
  onClose: () => void;
  currentTier?: CatalogTier;
  machineCode?: string;
  onPreviewTier?: (tier: CatalogTier) => void;
  onActivateSerialClick?: () => void;
}

type ModalTab = "plans" | "compare" | "roi" | "quiz";

export function PackagesPricingModal({
  open,
  onClose,
  currentTier = "pro",
  machineCode,
  onPreviewTier,
  onActivateSerialClick,
}: PackagesPricingModalProps) {
  const [tab, setTab] = useState<ModalTab>("plans");
  const [billing, setBilling] = useState<"annual" | "lifetime">("lifetime");

  // ROI Calculator state
  const [dailyInvoices, setDailyInvoices] = useState(25);
  const [stockThousands, setStockThousands] = useState(450);

  // Smart Recommender Quiz state
  const [quiz, setQuiz] = useState<QuizAnswers>({
    branches: "1",
    needsCatalogAndInstallments: true,
    needsShippingOrTaxOrWhatsapp: false,
    needsMobileAndCloud: false,
  });

  const roi = useMemo(
    () => estimateMonthlyLeakageEgp(dailyInvoices, stockThousands),
    [dailyInvoices, stockThousands],
  );
  const quizResult = useMemo(() => recommendCatalogTier(quiz), [quiz]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm md:p-6"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-label="الباقات والأسعار — PartFlow 11.0"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-l from-slate-900 via-[#0a1d3a] to-[#0f2d5e] px-5 py-4 text-white dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <Crown className="h-4 w-4" />
              <span>كتالوج PartFlow 11.0 الرسمي — DarTech 2026</span>
            </div>
            <h2 className="mt-0.5 text-lg font-black md:text-xl">
              اختار الباقة اللي تكبّر محلك وتوفّر فلوسك — تقدر ترقّي في أي وقت بدون فقد سجل واحد
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 bg-white/10 p-2 text-white transition hover:bg-white/20"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "plans", label: "الباقات والأسعار", icon: Sparkles },
              { id: "compare", label: "مقارنة الـ 20 ميزة", icon: ShieldCheck },
              { id: "roi", label: "حاسبة التوفير والخسارة", icon: Calculator },
              { id: "quiz", label: "رشّحلي الباقة المناسبة", icon: Compass },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as ModalTab)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition",
                    tab === item.id
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {tab === "plans" && (
            <div className="inline-flex rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setBilling("annual")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-bold transition",
                  billing === "annual"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white"
                    : "text-slate-600 dark:text-slate-300",
                )}
              >
                اشتراك سنوي (بداية بأقل تكلفة)
              </button>
              <button
                type="button"
                onClick={() => setBilling("lifetime")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-bold transition",
                  billing === "lifetime"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300",
                )}
              >
                مدى الحياة — دفعة واحدة (الأوفر 🔥)
              </button>
            </div>
          )}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === "plans" && (
            <div className="space-y-5">
              {/* Psychological anchor banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                <div className="font-bold">
                  💡 ليه التجار بيفضّلوا PartFlow عن الأنظمة الشهرية؟
                  <span className="mr-1 font-normal">
                    في الأنظمة الشهرية بتدفع 1,500–2,500 ج.م كل شهر (= 60,000+ ج.م في 3 سنين) ولو وقفت الدفع شغلك يقف. مع PartFlow السنوي يبدأ من <strong>13.4 ج.م/يوم</strong> ومدى الحياة ملكك على جهازك أوفلاين للأبد!
                  </span>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                {CATALOG_2026_PLANS.map((plan) => {
                  const savings = getLifetimeSavings(plan);
                  const dailyCost = getDailyCostEgp(plan.annualEgp);
                  const isCurrent = currentTier === plan.id;
                  return (
                    <div
                      key={plan.id}
                      className={cn(
                        "relative flex flex-col rounded-2xl border p-4 transition",
                        plan.mostPopular
                          ? "border-blue-500 bg-blue-50/30 shadow-lg ring-2 ring-blue-500/20 dark:bg-blue-950/20"
                          : plan.id === "enterprise"
                            ? "border-slate-800 bg-slate-950 text-white"
                            : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900",
                      )}
                    >
                      {plan.badgeAr && (
                        <div
                          className={cn(
                            "mb-2 inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
                            plan.mostPopular
                              ? "bg-blue-600 text-white"
                              : plan.id === "enterprise"
                                ? "bg-amber-400 text-slate-950"
                                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
                          )}
                        >
                          {plan.badgeAr}
                        </div>
                      )}

                      <h3 className="text-base font-black">{plan.nameAr}</h3>
                      <p
                        className={cn(
                          "mt-1 text-xs leading-relaxed",
                          plan.id === "enterprise" ? "text-slate-300" : "text-slate-500 dark:text-slate-400",
                        )}
                      >
                        {plan.taglineAr}
                      </p>

                      {/* Price Block */}
                      <div className="mt-4 rounded-xl border border-current/10 bg-black/[0.03] p-3 dark:bg-white/[0.04]">
                        {billing === "annual" ? (
                          <>
                            <div className="flex items-baseline gap-1">
                              <span className="text-2xl font-black">
                                {plan.annualEgp.toLocaleString("en-US")}
                              </span>
                              <span className="text-xs font-bold opacity-75">ج.م / سنة</span>
                            </div>
                            <div className="mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              يعني {dailyCost} ج.م في اليوم فقط — شامل الدعم والتحديثات!
                            </div>
                            {plan.lifetimeEgp && (
                              <div className="mt-1 text-[11px] opacity-70">
                                أو مدى الحياة دفعة واحدة: {plan.lifetimeEgp.toLocaleString("en-US")} ج.م
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            {plan.lifetimeEgp ? (
                              <>
                                <div className="flex items-baseline gap-1">
                                  <span className="text-2xl font-black">
                                    {plan.lifetimeEgp.toLocaleString("en-US")}
                                  </span>
                                  <span className="text-xs font-bold opacity-75">ج.م مدى الحياة</span>
                                </div>
                                {savings && (
                                  <div className="mt-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                    وفر {savings.threeYearSavingsEgp.toLocaleString("en-US")} ج.م في 3 سنين و{" "}
                                    {savings.fiveYearSavingsEgp.toLocaleString("en-US")} ج.م في 5 سنين!
                                  </div>
                                )}
                                {plan.optionalMaintEgp && (
                                  <div className="mt-1 text-[11px] opacity-70">
                                    سنة أولى دعم مجانًا · صيانة اختيارية بعد كده {plan.optionalMaintEgp.toLocaleString("en-US")} ج.م/سنة
                                  </div>
                                )}
                              </>
                            ) : (
                              <>
                                <div className="text-lg font-black text-amber-300">تسعير مخصص حسب الفروع</div>
                                <div className="mt-1 text-[11px] text-slate-300">
                                  أو اشتراك سنوي: {plan.annualEgp.toLocaleString("en-US")} ج.م/سنة لـ 3+ فروع
                                </div>
                              </>
                            )}
                          </>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-bold">
                        <span className="rounded-lg bg-blue-500/10 px-2 py-1 text-blue-600 dark:text-blue-300">
                          {plan.branchesLabelAr}
                        </span>
                        <span className="rounded-lg bg-slate-500/10 px-2 py-1">
                          {plan.lanLabelAr}
                        </span>
                      </div>

                      <ul className="mt-3 flex-1 space-y-2 text-xs">
                        {plan.highlightsAr.map((h) => (
                          <li key={h} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-4 space-y-2">
                        {onPreviewTier && (
                          <Button
                            type="button"
                            variant={isCurrent ? "secondary" : "outline"}
                            className="w-full text-xs"
                            onClick={() => {
                              onPreviewTier(plan.id);
                              onClose();
                            }}
                          >
                            {isCurrent ? "أنت تجرب هذه الباقة الآن ✓" : `جرّب شكل ${plan.nameEn} الآن`}
                          </Button>
                        )}
                        <a
                          href={buildPlanWhatsappUrl({ tier: plan.id, billing, machineCode })}
                          target="_blank"
                          rel="noreferrer"
                          className={cn(
                            "flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-extrabold transition",
                            plan.mostPopular
                              ? "bg-blue-600 text-white hover:bg-blue-700"
                              : "bg-emerald-600 text-white hover:bg-emerald-700",
                          )}
                        >
                          <MessageCircle className="h-4 w-4" />
                          اشترك عبر واتساب الآن
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "compare" && (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[680px] text-right text-xs">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="px-4 py-3 font-bold">الميزة</th>
                    <th className="px-3 py-3 text-center font-bold">Starter</th>
                    <th className="bg-blue-700 px-3 py-3 text-center font-bold">Pro ⭐</th>
                    <th className="px-3 py-3 text-center font-bold">Business</th>
                    <th className="px-3 py-3 text-center font-bold">Enterprise</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {CATALOG_2026_COMPARISON.map((row) => (
                    <tr key={row.labelAr} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100">{row.labelAr}</td>
                      {(["starter", "pro", "business", "enterprise"] as const).map((tierKey) => {
                        const val = row[tierKey];
                        return (
                          <td
                            key={tierKey}
                            className={cn(
                              "px-3 py-2.5 text-center",
                              tierKey === "pro" && "bg-blue-50/50 dark:bg-blue-950/20",
                            )}
                          >
                            {val === true ? (
                              <Check className="mx-auto h-4 w-4 text-emerald-600" />
                            ) : val === false ? (
                              <Minus className="mx-auto h-4 w-4 text-slate-300 dark:text-slate-600" />
                            ) : (
                              <span className="font-bold text-blue-700 dark:text-blue-300">{val}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === "roi" && (
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-5 rounded-2xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    احسب محلك بيخسر كام شهريًا من غير سيستم دقيق؟
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    حرّك الأرقام حسب حجم شغلك الحقيقي وشوف PartFlow بيجيب تمنه في كام شهر:
                  </p>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-bold">
                    <span>متوسط عدد الفواتير اليومية</span>
                    <span className="text-blue-600">{dailyInvoices} فاتورة / يوم</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={150}
                    step={5}
                    value={dailyInvoices}
                    onChange={(e) => setDailyInvoices(Number(e.target.value))}
                    className="mt-2 w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-bold">
                    <span>قيمة البضاعة التقريبية في المخزن</span>
                    <span className="text-blue-600">{stockThousands.toLocaleString("en-US")} ألف ج.م</span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={3000}
                    step={50}
                    value={stockThousands}
                    onChange={(e) => setStockThousands(Number(e.target.value))}
                    className="mt-2 w-full accent-blue-600"
                  />
                </div>

                <div className="rounded-xl bg-white p-3.5 text-xs text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                  الحسبة المحافظة مبنية على: نسيان تسعير/آجل بنسبة 1.2% فقط من المبيعات + بضاعة راكدة وعجز مخزون بنسبة 0.6% شهريًا.
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl bg-gradient-to-br from-slate-900 via-[#0a1d3a] to-[#0f2d5e] p-6 text-white">
                <div className="space-y-4">
                  <div className="text-xs font-bold text-cyan-300">التسريب الشهري المتوقع بدون PartFlow</div>
                  <div className="text-4xl font-black text-amber-300">
                    {roi.monthlyLossEgp.toLocaleString("en-US")} ج.م{" "}
                    <span className="text-sm font-semibold text-white/80">/ شهريًا</span>
                  </div>
                  <div className="text-sm text-slate-200">
                    يعني تقريبًا{" "}
                    <strong className="text-white">{roi.yearlyLossEgp.toLocaleString("en-US")} ج.م في السنة</strong>{" "}
                    بتروح في غلطة آجل أو صنف راكد أو فرق جرد!
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="rounded-xl bg-white/10 p-3">
                      <div className="text-[11px] text-slate-300">استرداد ثمن Starter مدى الحياة</div>
                      <div className="mt-1 text-lg font-black text-emerald-300">
                        في {roi.paybackMonthsStarter} شهور فقط
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/10 p-3">
                      <div className="text-[11px] text-slate-300">استرداد ثمن Pro مدى الحياة</div>
                      <div className="mt-1 text-lg font-black text-emerald-300">
                        في {roi.paybackMonthsPro} شهور فقط
                      </div>
                    </div>
                  </div>
                </div>

                <a
                  href={buildPlanWhatsappUrl({
                    tier: "pro",
                    billing: "lifetime",
                    machineCode,
                    extraNote: `حسبت التوفير في حاسبة PartFlow (${dailyInvoices} فاتورة يوميًا)`,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-6 flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-emerald-400"
                >
                  <MessageCircle className="h-4 w-4" />
                  وقف التسريب واشترك في PartFlow الآن
                </a>
              </div>
            </div>
          )}

          {tab === "quiz" && (
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-4 rounded-2xl border border-slate-200 p-5 dark:border-slate-800">
                <h3 className="text-base font-black">4 أسئلة سريعة نرشحلك بيها الباقة الأنسب لمحلك:</h3>

                <div>
                  <div className="text-xs font-bold">1. عندك كام فرع حاليًا (أو بتخطط تفتح)؟</div>
                  <div className="mt-2 flex gap-2">
                    {(["1", "2", "3+"] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setQuiz((prev) => ({ ...prev, branches: b }))}
                        className={cn(
                          "flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition",
                          quiz.branches === b
                            ? "border-blue-600 bg-blue-600 text-white"
                            : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800",
                        )}
                      >
                        {b === "1" ? "فرع واحد" : b === "2" ? "فرعين" : "3 فروع فأكثر"}
                      </button>
                    ))}
                  </div>
                </div>

                {[
                  {
                    key: "needsCatalogAndInstallments" as const,
                    label: "2. محتاج كتالوج توافق السيارات وبدائل القطع أو أقساط وشيكات وضمان أو أكتر من كاشير؟",
                  },
                  {
                    key: "needsShippingOrTaxOrWhatsapp" as const,
                    label: "3. بتشحن مع بوسطه أو محتاج إرسال فواتير واتساب وفاتورة إلكترونية (ETA) وتحليلات المخزون الراكد؟",
                  },
                  {
                    key: "needsMobileAndCloud" as const,
                    label: "4. عايز تطبيق موبايل للجرد بالباركود ومتابعة المحل من الموبايل + نسخة سحابية كاملة؟",
                  },
                ].map((q) => (
                  <label
                    key={q.key}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs font-bold dark:border-slate-800"
                  >
                    <span>{q.label}</span>
                    <input
                      type="checkbox"
                      checked={quiz[q.key]}
                      onChange={(e) => setQuiz((prev) => ({ ...prev, [q.key]: e.target.checked }))}
                      className="h-4 w-4 accent-blue-600"
                    />
                  </label>
                ))}
              </div>

              <div className="flex flex-col justify-between rounded-2xl border-2 border-blue-500 bg-blue-50/40 p-6 dark:bg-blue-950/20">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3 py-1 text-xs font-extrabold text-white">
                    <Sparkles className="h-3.5 w-3.5" />
                    الباقة المرشحة لمحلك
                  </div>
                  <h3 className="mt-3 text-2xl font-black text-slate-900 dark:text-white">
                    {CATALOG_2026_PLANS.find((p) => p.id === quizResult.tier)?.nameAr}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {quizResult.reasonAr}
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap gap-2">
                  {onPreviewTier && (
                    <Button
                      type="button"
                      className="flex-1"
                      onClick={() => {
                        onPreviewTier(quizResult.tier);
                        onClose();
                      }}
                    >
                      جرّب الباقة المرشحة الآن
                      <ArrowLeft className="mr-1.5 h-4 w-4" />
                    </Button>
                  )}
                  <a
                    href={buildPlanWhatsappUrl({ tier: quizResult.tier, billing: "lifetime", machineCode })}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-4 w-4" />
                    اسأل على عرضها واتساب
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-slate-600 dark:text-slate-400">
            🔒 السنة الأولى ضمان ودعم وتحديثات مجانًا — بياناتك على جهازك أوفلاين بالكامل.
          </span>
          <div className="flex items-center gap-2">
            {onActivateSerialClick && (
              <Button type="button" variant="outline" size="sm" onClick={onActivateSerialClick}>
                عندي سيريال تفعيل بالفعل
              </Button>
            )}
            <a
              href={buildPlanWhatsappUrl({ tier: currentTier, billing, machineCode })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" />
              تواصل مع مبيعات DarTech (01118445625)
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
