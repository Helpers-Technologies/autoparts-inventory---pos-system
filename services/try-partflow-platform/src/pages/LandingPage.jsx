import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Download,
  Check,
  ChevronDown,
  MessageCircle,
  ArrowLeft,
  Compass,
  X,
  Sparkles,
  Star,
} from "lucide-react";
import LeadDownloadModal from "../components/LeadDownloadModal.jsx";
import AiChatWidget from "../components/AiChatWidget.jsx";
import MetrivoHeroStream from "../components/MetrivoHeroStream.jsx";
import MetrivoSections, { SectionPill, MetrivoDividerFooter } from "../components/MetrivoSections.jsx";

const PLANS = [
  {
    id: "starter",
    nameEn: "Starter",
    nameAr: "الأساسية",
    tagline: "للمحلات بكاشير واحد لتنظيم البيع والمخزون فورًا.",
    annual: 4900,
    lifetime: 11900,
    meta: "فرع واحد · جهاز واحد",
    highlights: [
      "نقطة بيع سريعة (POS) + باركود + طباعة 80mm و A4",
      "مبيعات ومشتريات ومرتجعات وبيع آجل",
      "وحدات ورفوف وجرد دقيق بدون رصيد سالب",
      "عملاء وموردون وخزينة وتقارير كاملة",
    ],
  },
  {
    id: "pro",
    nameEn: "Pro",
    nameAr: "الاحترافية",
    badge: "الأكثر طلبًا",
    popular: true,
    tagline: "للمحلات المتخصصة: كتالوج السيارات والأقساط والشبكة.",
    annual: 8900,
    lifetime: 21900,
    meta: "فرع واحد · حتى 3 أجهزة LAN",
    highlights: [
      "كل Starter + كتالوج 352 ماركة و 3,058 موديل سيارة",
      "بدائل القطع + الضمان وجراج العملاء",
      "جدول الأقساط وحافظة الشيكات وتنبيهاتها",
      "مرتبات الموظفين + شبكة LAN مشفّرة حتى 3 أجهزة",
    ],
  },
  {
    id: "business",
    nameEn: "Business",
    nameAr: "الأعمال",
    tagline: "لتجار الجملة والأونلاين: بوسطه والتحليلات والضرائب.",
    annual: 14900,
    lifetime: 38000,
    meta: "حتى فرعين · LAN غير محدود",
    highlights: [
      "كل Pro + تنبيهات البضاعة الراكدة (+90 يوم)",
      "تحليلات الربح + رسائل واتساب بضغطة زر",
      "الربط المباشر مع بوسطه (Bosta) + 2FA",
      "الفاتورة الإلكترونية (ETA مصر و ZATCA)",
    ],
  },
  {
    id: "enterprise",
    nameEn: "Enterprise",
    nameAr: "المؤسسات",
    tagline: "لسلاسل الفروع الكبيرة مع تطبيق الموبايل والسحابة.",
    annual: 24900,
    lifetime: null,
    meta: "3+ فروع · LAN مفتوح",
    highlights: [
      "كل Business + تطبيق الموبايل للمالك والجرد",
      "نسخة سحابية مشفّرة واستعادة فورية",
      "تحويلات مخزون غير محدودة بين الفروع",
      "أولوية نقل البيانات من الأنظمة القديمة (مثل سهل)",
    ],
  },
];

const FAQS = [
  {
    q: "هل PartFlow بيحتاج إنترنت عشان يشتغل في المحل؟",
    a: "لأ إطلاقًا! PartFlow مصمم Offline-First — الكاشير والمخزون والفواتير والطباعة وشبكة الـ LAN الداخلية شغالة 100% أوفلاين حتى لو النت فصل تمامًا.",
  },
  {
    q: "إزاي النسخة التجريبية شغالة؟ وهل لو اشتركت بياناتي بتضيع؟",
    a: "بتحمّل نفس البرنامج الرسمي وتجرب ببيانات محل جاهزة أو تدخل بيانات محلك الحقيقية (30 فاتورة مجانية + 5 مكافأة). وأول ما تشترك بتدخل السيريال وكل بياناتك بتكمل معاك فورًا.",
  },
  {
    q: "أنا شغال على برنامج قديم زي سهل أو Excel — هنقل الأصناف إزاي؟",
    a: "فريقنا بيسحب الأصناف والكميات وأرصدة العملاء والموردين بأمان بدون ما يلمس برنامجك القديم وتبدأ بيع فورًا من غير توقف دقيقة واحدة.",
  },
  {
    q: "هل فيه تجديد إجباري بعد الشراء مدى الحياة؟",
    a: "لأ، بتدفع دفعة واحدة وتملك النسخة على جهازك للأبد. السنة الأولى دعم وتحديثات مجانًا وبعدها التجديد السنوي اختياري تمامًا.",
  },
  {
    q: "إيه مواصفات الكمبيوتر والطابعة المطلوبة؟",
    a: "أي كمبيوتر Windows 10 أو 11 (64-bit, 8GB RAM)، ويدعم أي قارئ باركود USB وأي طابعة حرارية 80mm أو A4.",
  },
];

const EASE = [0.22, 1, 0.36, 1];

export default function LandingPage() {
  const [preloaderDone, setPreloaderDone] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [billing, setBilling] = useState("lifetime");
  const [dailyInvoices, setDailyInvoices] = useState(30);
  const [stockThousands, setStockThousands] = useState(600);
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizBranches, setQuizBranches] = useState("1");
  const [quizCatalog, setQuizCatalog] = useState(true);
  const [quizShipping, setQuizShipping] = useState(false);
  const [quizMobile, setQuizMobile] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const [videos, setVideos] = useState([]);
  const [navOverDark, setNavOverDark] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setPreloaderDone(true), 600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const updateNavSurface = () => {
      const probeY = 48;
      const darkIds = ["hero-section", "pricing"];
      const isDark = darkIds.some((id) => {
        const el = document.getElementById(id);
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        return rect.top <= probeY && rect.bottom >= probeY;
      });
      setNavOverDark(isDark);
    };
    updateNavSurface();
    window.addEventListener("scroll", updateNavSurface, { passive: true });
    window.addEventListener("resize", updateNavSurface, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateNavSurface);
      window.removeEventListener("resize", updateNavSurface);
    };
  }, []);

  useEffect(() => {
    fetch("/api/public/videos")
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && Array.isArray(d.videos)) setVideos(d.videos);
      })
      .catch(() => {});
  }, []);

  const roi = useMemo(() => {
    const monthlyRev = dailyInvoices * 26 * 380;
    const loss = Math.round((monthlyRev * 0.012 + stockThousands * 1000 * 0.006) / 100) * 100;
    return {
      monthlyLoss: loss,
      yearlyLoss: loss * 12,
      paybackStarter: Math.max(1, Math.ceil(11900 / Math.max(500, loss))),
      paybackPro: Math.max(1, Math.ceil(21900 / Math.max(500, loss))),
    };
  }, [dailyInvoices, stockThousands]);

  const recommendedPlan = useMemo(() => {
    if (quizBranches === "3+" || quizMobile) return PLANS[3];
    if (quizBranches === "2" || quizShipping) return PLANS[2];
    if (quizCatalog) return PLANS[1];
    return PLANS[0];
  }, [quizBranches, quizCatalog, quizShipping, quizMobile]);

  return (
    <div id="top" className="min-h-screen bg-white text-[#041430]" dir="rtl">
      {/* Metrivo Split-Line Preloader Curtain */}
      <AnimatePresence>
        {!preloaderDone && (
          <motion.div
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.35, ease: EASE } }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#041430] px-6"
          >
            <div className="flex items-center gap-3">
              <img
                src="/brand/dartech-logo.svg"
                alt="DarTech"
                className="h-6 w-auto brightness-0 invert"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
              <span className="h-4 w-px bg-white/25" />
              <span className="font-latin text-base font-semibold tracking-tight text-white">PartFlow</span>
            </div>
            <div className="mt-5 h-[2px] w-48 overflow-hidden rounded-full bg-white/15">
              <motion.div
                initial={{ width: "0%" }}
                animate={{ width: "100%" }}
                transition={{ duration: 0.52, ease: EASE }}
                className="h-full bg-[#9bc4ff]"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ADAPTIVE LIQUID GLASS (LIQUID OS) FLOATING NAVBAR */}
      <div className="fixed inset-x-0 top-4 z-40 px-4">
        <header
          className={`mx-auto flex max-w-[1140px] items-center justify-between rounded-full px-5 py-2.5 transition-all duration-300 md:px-6 ${
            navOverDark
              ? "dt-liquid-nav-dark text-white"
              : "dt-liquid-nav-light text-[#041430]"
          }`}
        >
          <a href="#top" className="flex items-center gap-2.5">
            <img
              src="/brand/dartech-logo.svg"
              alt="DarTech"
              className={`h-7 w-auto object-contain transition duration-300 ${
                navOverDark ? "brightness-0 invert" : ""
              }`}
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <span className={`h-4 w-px transition ${navOverDark ? "bg-white/25" : "bg-[#041430]/15"}`} />
            <span className="font-latin text-sm font-semibold tracking-tight">PartFlow</span>
          </a>

          <nav
            className={`hidden items-center gap-7 text-xs font-medium transition md:flex ${
              navOverDark ? "text-blue-100/85" : "text-[#3d4d66]"
            }`}
          >
            <a href="#board" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              النظام
            </a>
            <a href="#features" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              المميزات
            </a>
            <a href="#pricing" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              الأسعار
            </a>
            <a href="#faq" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              الأسئلة
            </a>
          </nav>

          <button
            type="button"
            onClick={() => setDownloadOpen(true)}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
              navOverDark
                ? "bg-white/95 text-[#041430] shadow-[0_6px_20px_rgba(0,0,0,0.22)] hover:bg-[#b4d2ff]"
                : "bg-[#041430] text-white shadow-[0_6px_18px_rgba(4,20,48,0.18)] hover:bg-[#0a4fd1]"
            }`}
          >
            ابدأ مجانًا
          </button>
        </header>
      </div>

      {/* FULL-BLEED VELVETY MATTE DARTECH MIDNIGHT HERO (ZERO GRID LINES — EXACT METRIVO FEEL!) */}
      <section id="hero-section" className="dt-velvet-hero relative overflow-hidden pt-32 text-center text-white md:pt-36">
        <div className="mx-auto max-w-[820px] px-5">
          {/* Ultra-Clean Swiss Editorial Headline (font-medium, NOT bulky bold!) */}
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.06, ease: EASE }}
            className="mt-4 text-4xl font-medium leading-[1.12] tracking-[-0.03em] text-white sm:text-6xl md:text-[72px]"
          >
            محلك، على المسطرة.
          </motion.h1>

          {/* Calm Short 2-Line Editorial Subtitle */}
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.12, ease: EASE }}
            className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-slate-300/90 sm:text-base"
          >
            أول منظومة مصممة لبيزنس قطع الغيار مش بس تنظم شغلك — بتكشفلك فلوسك المجمّدة في الراكد، تحفظلك كل جنيه في الآجل والشيكات، وتدير فروعك من غير ما الشغل يقف على حد.
          </motion.p>

          {/* Exact Metrivo CTA Pair */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.16, ease: EASE }}
            className="mt-8 flex flex-wrap items-center justify-center gap-3"
          >
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="rounded-xl bg-white px-6 py-3 text-xs font-semibold text-[#041430] shadow-[0_10px_30px_rgba(0,0,0,0.22)] transition hover:bg-[#e8f1ff]"
            >
              ابدأ التجربة المجانية
            </button>
            <a
              href="#board"
              className="rounded-xl border border-white/20 bg-white/[0.06] px-6 py-3 text-xs font-medium text-white transition hover:bg-white/12"
            >
              شوف الشاشات الحقيقية
            </a>
          </motion.div>

          {/* Metrivo-style Subtle Social Proof & Stars Strip */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-300/80">
            <div className="flex -space-x-2 space-x-reverse">
              {["أ", "م", "ك", "س"].map((ch, idx) => (
                <span
                  key={ch}
                  className="grid h-6 w-6 place-items-center rounded-full border border-[#041430] text-[10px] font-semibold text-[#041430]"
                  style={{ backgroundColor: ["#9bc4ff", "#c5ddff", "#7cb2ff", "#dbeaff"][idx] }}
                >
                  {ch}
                </span>
              ))}
            </div>
            <span>تجربة مجانية بدون وقت محدد · ببيانات محل جاهزة أو بياناتك</span>
            <span className="text-white/25">|</span>
            <span className="inline-flex items-center gap-1 text-[#9bc4ff]">
              {[0, 1, 2, 3, 4].map((s) => (
                <Star key={s} className="h-3 w-3 fill-[#9bc4ff] text-[#9bc4ff]" />
              ))}
              <span className="mr-1 font-latin text-slate-200">4.9</span>
            </span>
          </div>
        </div>

        {/* REAL CURVED FLOWING <textPath> STREAM CENTERPIECE */}
        <MetrivoHeroStream />
      </section>

      {/* SECTIONS 01 TO 06 — DOT-MATRIX MARQUEE + AIRY METRIVO EDITORIAL SECTIONS */}
      <MetrivoSections
        onOpenDownload={() => setDownloadOpen(true)}
        onOpenLightbox={(item) => setLightbox(item)}
        dailyInvoices={dailyInvoices}
        setDailyInvoices={setDailyInvoices}
        stockThousands={stockThousands}
        setStockThousands={setStockThousands}
        roi={roi}
        videos={videos}
      />

      {/* SECTION 07 — FULL-BLEED PHOTOGRAPHIC DARK PRICING (EXACT MIRROR OF metrivo-pricing-real.png!) */}
      <section id="pricing" className="relative scroll-mt-20 overflow-hidden bg-[#041430] px-5 pb-28 pt-32 text-white md:px-8">
        {/* Bespoke Atmospheric DarTech Misty Midnight Backdrop Photograph */}
        <img
          src="/brand/pricing-backdrop.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-75"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#041430]/75 via-[#041430]/55 to-[#041430]/90" />

        <div className="relative z-10 mx-auto max-w-[1200px]">
          <div className="text-center">
            <SectionPill num="07" label="الأسعار والباقات" dark />
            <h2 className="mt-5 text-3xl font-medium tracking-[-0.03em] text-white sm:text-5xl">
              ابدأ صغير. واكبر براحتك.
            </h2>
            <p className="mx-auto mt-3 max-w-md text-sm text-slate-300/90">
              الكاشير والمخزون والتشفير والدعم الفني في كل باقة — وجرّب مجانًا الأول.
            </p>

            {/* Exact Metrivo Pure-White Pill Toggle + Optional Smart Recommender */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <div className="inline-flex rounded-xl bg-white p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => setBilling("lifetime")}
                  className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                    billing === "lifetime" ? "bg-[#041430] text-white" : "text-[#47566c] hover:text-[#041430]"
                  }`}
                >
                  مدى الحياة
                </button>
                <button
                  type="button"
                  onClick={() => setBilling("annual")}
                  className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                    billing === "annual" ? "bg-[#041430] text-white" : "text-[#47566c] hover:text-[#041430]"
                  }`}
                >
                  سنوي
                </button>
              </div>

              <button
                type="button"
                onClick={() => setQuizOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-[#b4d2ff] backdrop-blur transition hover:bg-white/15"
              >
                <Compass className="h-4 w-4" />
                رشّحلي الباقة الأنسب
              </button>
            </div>

            {/* Optional 4-Question Interactive Package Recommender */}
            <AnimatePresence>
              {quizOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="mx-auto mt-6 max-w-3xl overflow-hidden text-right"
                >
                  <div className="rounded-2xl border border-white/15 bg-[#041430]/80 p-5 backdrop-blur-xl">
                    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
                      <div>
                        <label className="text-[11px] font-medium text-slate-200">عدد الفروع؟</label>
                        <div className="mt-2 flex gap-1">
                          {["1", "2", "3+"].map((b) => (
                            <button
                              key={b}
                              type="button"
                              onClick={() => setQuizBranches(b)}
                              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                                quizBranches === b ? "bg-[#b4d2ff] text-[#041430]" : "bg-white/10 text-white"
                              }`}
                            >
                              {b}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQuizCatalog((v) => !v)}
                        className={`rounded-xl border p-3 text-right text-xs font-medium transition ${
                          quizCatalog
                            ? "border-[#b4d2ff] bg-[#b4d2ff]/20 text-white"
                            : "border-white/15 bg-white/5 text-slate-300"
                        }`}
                      >
                        كتالوج وبدائل؟
                        <div className="mt-1 text-[10px] text-[#b4d2ff]">{quizCatalog ? "نعم ✓" : "لأ"}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizShipping((v) => !v)}
                        className={`rounded-xl border p-3 text-right text-xs font-medium transition ${
                          quizShipping
                            ? "border-[#b4d2ff] bg-[#b4d2ff]/20 text-white"
                            : "border-white/15 bg-white/5 text-slate-300"
                        }`}
                      >
                        بوسطه أو ETA؟
                        <div className="mt-1 text-[10px] text-[#b4d2ff]">{quizShipping ? "نعم ✓" : "لأ"}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizMobile((v) => !v)}
                        className={`rounded-xl border p-3 text-right text-xs font-medium transition ${
                          quizMobile
                            ? "border-[#b4d2ff] bg-[#b4d2ff]/20 text-white"
                            : "border-white/15 bg-white/5 text-slate-300"
                        }`}
                      >
                        تطبيق موبايل؟
                        <div className="mt-1 text-[10px] text-[#b4d2ff]">{quizMobile ? "نعم ✓" : "لأ"}</div>
                      </button>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-xs">
                      <span className="flex items-center gap-2 text-slate-100">
                        <Sparkles className="h-4 w-4 text-[#b4d2ff]" />
                        الأنسب لمحلك:{" "}
                        <strong className="text-[#b4d2ff]">
                          {recommendedPlan.nameEn} ({recommendedPlan.nameAr})
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setDownloadOpen(true)}
                        className="rounded-lg bg-white px-4 py-2 font-semibold text-[#041430] transition hover:bg-[#b4d2ff]"
                      >
                        جرّب {recommendedPlan.nameEn} مجانًا
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 4 Airy Metrivo Pricing Cards — Price + Tagline + Button FIRST, then 4 Short Scannable Bullets */}
          <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => {
              const isPro = Boolean(plan.popular);
              const price = billing === "lifetime" ? plan.lifetime : plan.annual;
              const isRec = quizOpen && recommendedPlan.id === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-[26px] p-7 transition duration-300 ${
                    isPro
                      ? "bg-[#b4d2ff] text-[#041430] shadow-[0_28px_64px_rgba(4,20,48,0.45)] lg:-translate-y-2"
                      : "bg-white text-[#041430] shadow-[0_24px_56px_rgba(0,0,0,0.3)]"
                  } ${isRec ? "ring-4 ring-emerald-400" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-latin text-sm font-medium text-[#041430]">
                      {plan.nameEn} <span className="font-sans text-xs text-[#526177]">· {plan.nameAr}</span>
                    </span>
                    {plan.badge && (
                      <span className="rounded-full bg-[#041430] px-2.5 py-0.5 text-[10px] font-medium text-white">
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  {/* Huge Calm Metrivo Price Typography */}
                  <div className="mt-6">
                    {price ? (
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-latin text-4xl font-medium tracking-[-0.03em] text-[#041430]">
                          {price.toLocaleString("en-US")}
                        </span>
                        <span className="text-xs text-[#526177]">
                          ج.م / {billing === "lifetime" ? "مدى الحياة" : "سنة"}
                        </span>
                      </div>
                    ) : (
                      <div className="text-3xl font-medium tracking-[-0.02em] text-[#041430]">مخصص</div>
                    )}
                  </div>

                  <p className={`mt-3 min-h-[38px] text-xs leading-relaxed ${isPro ? "text-[#0b2756]" : "text-[#64748b]"}`}>
                    {plan.tagline}
                  </p>

                  {/* CTA Button Right Under Tagline (Exact Metrivo Card Hierarchy!) */}
                  <button
                    type="button"
                    onClick={() => setDownloadOpen(true)}
                    className={`mt-6 w-full rounded-xl py-2.5 text-xs font-medium transition ${
                      isPro
                        ? "bg-[#041430] text-white hover:bg-[#0a4fd1]"
                        : "border border-[#dce3ee] bg-white text-[#041430] hover:border-[#041430] hover:bg-[#041430] hover:text-white"
                    }`}
                  >
                    جرّب {plan.nameEn} مجانًا
                  </button>

                  <div
                    className={`my-6 border-t pt-4 text-[11px] font-medium ${
                      isPro ? "border-[#041430]/15 text-[#063a9e]" : "border-[#e3e8f0] text-[#64748b]"
                    }`}
                  >
                    {plan.meta}
                  </div>

                  <ul className="space-y-2.5 text-xs leading-relaxed">
                    {plan.highlights.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${isPro ? "text-[#041430]" : "text-[#0a4fd1]"}`}
                        />
                        <span className={isPro ? "text-[#041430]" : "text-[#47566c]"}>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 08 — CLEAN AIRY EDITORIAL FAQ */}
      <section id="faq" className="scroll-mt-20 bg-white px-5 py-28 md:px-8">
        <div className="mx-auto max-w-[880px]">
          <div className="text-center">
            <SectionPill num="08" label="أسئلة متكررة" />
            <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-4xl">
              إجابات سريعة قبل ما تبدأ.
            </h2>
          </div>

          <div className="mt-12 divide-y divide-[#e3e8f0] border-y border-[#e3e8f0]">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="flex w-full items-center justify-between gap-4 text-right"
                  >
                    <span className="text-sm font-medium text-[#041430] sm:text-base">{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#526177] transition-transform duration-200 ${
                        isOpen ? "rotate-180 text-[#0a4fd1]" : ""
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.p
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden pt-3 text-xs leading-relaxed text-[#64748b] sm:text-sm"
                      >
                        {item.a}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          <MetrivoDividerFooter label="تواصل معانا مباشرة على واتساب" href="https://wa.me/201118445625" />
        </div>
      </section>

      {/* CLOSING VELVETY CTA BAND */}
      <section className="border-t border-[#e3e8f0] bg-[#f7f9fc] px-5 py-20 md:px-8">
        <div className="dt-velvet-hero mx-auto max-w-[1140px] overflow-hidden rounded-[28px] p-10 text-center text-white md:p-16">
          <h2 className="mx-auto max-w-xl text-3xl font-medium leading-tight tracking-[-0.03em] sm:text-5xl">
            جرّب PartFlow على جهازك النهارده.
          </h2>
          <p className="mx-auto mt-4 max-w-md text-sm text-slate-300/85">
            استلم كود التجربة ورابط التحميل المباشر لـ Windows في 60 ثانية.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-xs font-semibold text-[#041430] transition hover:bg-[#b4d2ff]"
            >
              <Download className="h-4 w-4 text-[#0a4fd1]" />
              حمّل النسخة التجريبية
            </button>
            <a
              href="https://wa.me/201118445625"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3 text-xs font-medium text-white transition hover:bg-white/15"
            >
              <MessageCircle className="h-4 w-4 text-emerald-300" />
              واتساب 01118445625
            </a>
          </div>
        </div>
      </section>

      {/* DARTECH OBSIDIAN FOOTER (#0a0a0d) */}
      <footer className="bg-[#0a0a0d] px-5 py-14 text-slate-400 md:px-8">
        <div className="mx-auto flex max-w-[1140px] flex-col items-start justify-between gap-8 border-b border-white/10 pb-10 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-3">
              <img
                src="/brand/dartech-logo.svg"
                alt="DarTech"
                className="h-5 w-auto brightness-0 invert"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
              <span className="h-4 w-px bg-white/20" />
              <span className="font-latin text-sm font-semibold text-white">PartFlow</span>
            </div>
            <p className="mt-3 max-w-md text-xs leading-relaxed text-slate-400">
              منظومة إدارة محلات ومخازن قطع غيار السيارات من DarTech (دار تيك).
            </p>
          </div>
          <div className="flex flex-wrap gap-6 text-xs">
            <a href="https://dartecheg.com" target="_blank" rel="noreferrer" className="hover:text-white">
              dartecheg.com
            </a>
            <a href="mailto:sale@dartecheg.com" className="hover:text-white">
              sale@dartecheg.com
            </a>
            <a href="https://wa.me/201118445625" target="_blank" rel="noreferrer" className="hover:text-white" dir="ltr">
              +20 111 844 5625
            </a>
            <a href="/admin" className="text-slate-500 hover:text-slate-300">
              لوحة المبيعات
            </a>
          </div>
        </div>
        <div className="mx-auto mt-6 flex max-w-[1140px] flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>© {new Date().getFullYear()} DarTech (دار تيك). جميع الحقوق محفوظة.</span>
          <span className="font-latin">try-partflow.dartecheg.com</span>
        </div>
      </footer>

      {/* Fullscreen Lightbox for Real Full-HD PartFlow 11.0 Screenshots */}
      <AnimatePresence>
        {lightbox && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightbox(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#041430]/90 p-4 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[92vh] w-full max-w-6xl overflow-hidden rounded-2xl border border-white/15 bg-[#0a0a0d] shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-3 text-white">
                <span className="text-xs font-medium sm:text-sm">{lightbox.title}</span>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <img src={lightbox.src} alt={lightbox.title} className="max-h-[82vh] w-full bg-black object-contain" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Lead-Gated Download & Instant Trial Code Modal */}
      <LeadDownloadModal open={downloadOpen} onClose={() => setDownloadOpen(false)} />

      {/* Video-Aware Gemini + Groq Sales Closer AI Assistant */}
      <AiChatWidget onOpenDownload={() => setDownloadOpen(true)} />
    </div>
  );
}
