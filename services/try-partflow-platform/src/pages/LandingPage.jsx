import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Download,
  PlayCircle,
  Check,
  ShieldCheck,
  ChevronDown,
  MessageCircle,
  ArrowLeft,
  Compass,
  X,
  Sparkles,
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
    tagline: "للمحلات الصغيرة بكاشير واحد اللي عايزة تسيب الدفاتر الورق وتنظم شغلها فورًا.",
    annual: 4900,
    lifetime: 11900,
    maint: 2200,
    meta: "فرع واحد · جهاز واحد",
    highlights: [
      "نقطة بيع سريعة (POS) + باركود + ورديات + طباعة 80mm و A4",
      "مبيعات ومشتريات ومرتجعات وعروض أسعار وبيع آجل",
      "وحدات (قطعة/علبة/كرتونة) + رفوف + جرد دقيق بدون رصيد سالب",
      "العملاء والموردون والخزينة والمستحقات والتقارير + الوضع المظلم",
    ],
  },
  {
    id: "pro",
    nameEn: "Pro",
    nameAr: "الاحترافية",
    badge: "الأكثر طلبًا ⭐",
    popular: true,
    tagline: "للمحلات المتخصصة: كتالوج السيارات والبدائل والأقساط والشيكات وشبكة الكاشير.",
    annual: 8900,
    lifetime: 21900,
    maint: 3900,
    meta: "فرع واحد · حتى 3 أجهزة LAN",
    highlights: [
      "كل Starter + كتالوج 352 ماركة و 3,058 موديل سيارة + بدائل القطع",
      "جدول الأقساط + حافظة الشيكات وتنبيهات الاستحقاق + الضمان وجراج العملاء",
      "شرائح أسعار متعددة + تعديل أسعار جماعي + استيراد Excel حتى 50,000 صف",
      "مرتبات الموظفين وعمولات الموردين + شبكة LAN مشفّرة حتى 3 كاشير",
    ],
  },
  {
    id: "business",
    nameEn: "Business",
    nameAr: "الأعمال",
    tagline: "لتجار الجملة والمتاجر الأونلاين: بوسطه والتحليلات والواتساب والفاتورة الإلكترونية.",
    annual: 14900,
    lifetime: 38000,
    maint: 5900,
    meta: "حتى فرعين · LAN غير محدود",
    highlights: [
      "كل Pro + مساعد المشتريات الذكي وتنبيهات البضاعة الراكدة (+90 يوم)",
      "تحليلات الربح + مركز التسويق (VIP) + رسائل واتساب بضغطة زر",
      "إدارة الشحن والربط المباشر مع بوسطه (Bosta) + Audit Log و 2FA",
      "الفاتورة الإلكترونية المعتمدة (ETA مصر و ZATCA السعودية)",
    ],
  },
  {
    id: "enterprise",
    nameEn: "Enterprise",
    nameAr: "المؤسسات",
    tagline: "لسلاسل الفروع الكبيرة: تطبيق الموبايل والنسخة السحابية و 3+ فروع.",
    annual: 24900,
    lifetime: null,
    maint: null,
    meta: "3+ فروع · LAN مفتوح",
    highlights: [
      "كل Business + تطبيق الموبايل (جرد بالباركود + لوحة المالك الحية)",
      "النسخة السحابية الكاملة المشفّرة والاستعادة على أي جهاز جديد",
      "تحويلات مخزون غير محدودة ورؤية لحظية لكل الفروع",
      "أولوية نقل البيانات من الأنظمة القديمة (مثل سهل) وتهيئة مخصصة",
    ],
  },
];

const FAQS = [
  {
    q: "هل PartFlow بيحتاج إنترنت عشان يشتغل في المحل؟",
    a: "لأ إطلاقًا! PartFlow مصمم Offline-First — الكاشير والمخزون والفواتير والطباعة والتقارير وشبكة الـ LAN الداخلية شغالة 100% أوفلاين حتى لو النت فصل تمامًا.",
  },
  {
    q: "إزاي النسخة التجريبية شغالة؟ وهل لو اشتركت بياناتي بتضيع؟",
    a: "بتحمّل نفس البرنامج الرسمي وتجرب ببيانات محل جاهزة (بدون ما تلمس رصيدك) أو تدخل بيانات محلك الحقيقية (30 فاتورة مجانية + 5 مكافأة عند إتمام الجولة). وأول ما تشترك بتدخل السيريال في نفس البرنامج وكل بياناتك بتكمل معاك فورًا!",
  },
  {
    q: "أنا شغال حاليًا على برنامج قديم زي سهل أو Excel — هنقل الأصناف إزاي؟",
    a: "فريقنا بيسحب الأصناف والكميات وأرصدة العملاء والموردين بأمان بدون ما يلمس برنامجك القديم، ونطابق معاك الـ 4 أرقام الأساسية، وتبدأ بيع فورًا من غير ما المحل يقف دقيقة واحدة.",
  },
  {
    q: "هل لازم أدفع اشتراك شهري أو تجديد إجباري بعد الشراء مدى الحياة؟",
    a: "في ترخيص مدى الحياة بتدفع دفعة واحدة وتملك النسخة على جهازك للأبد. السنة الأولى دعم وتحديثات مجانًا، وبعدها التجديد السنوي اختياري تمامًا وعمره ما بيوقف البرنامج لو مجددتش.",
  },
  {
    q: "إيه مواصفات الكمبيوتر والطابعة المطلوبة؟",
    a: "أي كمبيوتر أو لابتوب Windows 10 أو 11 (64-bit, 8GB RAM)، ويدعم أي قارئ باركود USB وأي طابعة إيصالات حرارية 80mm أو طابعة A4 عادية.",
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

  useEffect(() => {
    const timer = setTimeout(() => setPreloaderDone(true), 680);
    return () => clearTimeout(timer);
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
      {/* Metrivo Signature Split-Line Preloader Curtain in DarTech Midnight Navy */}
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
                className="h-7 w-auto brightness-0 invert"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
              <span className="h-5 w-px bg-white/25" />
              <span className="font-latin text-lg font-extrabold tracking-tight text-white">PartFlow 11.0</span>
            </div>
            <div className="mt-5 h-[2px] w-56 overflow-hidden rounded-full bg-white/15">
              <motion.div
                initial={{ width: "0%" }}
                animate={{ width: "100%" }}
                transition={{ duration: 0.58, ease: EASE }}
                className="h-full bg-[#7cb2ff]"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FULL-BLEED DEEP DARTECH MIDNIGHT NAVY HERO (EXACT METRIVO ARCHITECTURE) */}
      <div className="dt-metrivo-dark relative overflow-hidden text-white">
        {/* Floating Pure-White Rounded-2xl Navbar (Exact Metrivo Geometry!) */}
        <div className="sticky top-4 z-40 px-4 pt-4">
          <header className="mx-auto flex max-w-[1160px] items-center justify-between rounded-2xl border border-[#dce0e7]/90 bg-white/95 px-4 py-2.5 text-[#041430] shadow-[0_14px_40px_rgba(4,20,48,0.22)] backdrop-blur-xl md:px-6">
            <a href="#top" className="flex items-center gap-2.5">
              <img
                src="/brand/dartech-logo.svg"
                alt="DarTech"
                className="h-6 w-auto object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
              <span className="h-4 w-px bg-[#dce0e7]" />
              <span className="font-latin text-sm font-extrabold tracking-tight text-[#041430]">PartFlow</span>
            </a>

            <nav className="hidden items-center gap-7 text-xs font-semibold text-[#47566c] md:flex">
              <a href="#board" className="transition hover:text-[#0a4fd1]">
                النظام
              </a>
              <a href="#features" className="transition hover:text-[#0a4fd1]">
                المميزات
              </a>
              <a href="#proof" className="transition hover:text-[#0a4fd1]">
                حاسبة التوفير
              </a>
              <a href="#pricing" className="transition hover:text-[#0a4fd1]">
                الأسعار
              </a>
              <a href="#faq" className="transition hover:text-[#0a4fd1]">
                الأسئلة
              </a>
            </nav>

            <div className="flex items-center gap-2.5">
              <a
                href="https://wa.me/201118445625"
                target="_blank"
                rel="noreferrer"
                className="hidden rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3 py-2 text-xs font-bold text-[#041430] transition hover:border-[#0a4fd1] hover:text-[#0a4fd1] sm:inline-flex"
                dir="ltr"
              >
                01118445625
              </a>
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#041430] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0a4fd1]"
              >
                جرّب مجانًا
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </header>
        </div>

        {/* Centered Editorial Hero Copy + High-Contrast Buttons */}
        <section className="relative px-5 pb-14 pt-16 text-center md:px-8 md:pb-20 md:pt-24">
          <div className="mx-auto max-w-[920px]">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE }}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-[11px] font-semibold text-blue-100 backdrop-blur"
            >
              <span className="h-2 w-2 rounded-full bg-[#7cb2ff] shadow-[0_0_12px_#7cb2ff]" />
              الإصدار الرسمي 11.0 من DarTech لمحلات ومخازن قطع الغيار
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.08, ease: EASE }}
              className="mt-7 text-4xl font-extrabold leading-[1.15] tracking-[-0.03em] text-white sm:text-6xl md:text-[70px]"
            >
              محلك، على المسطرة.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.14, ease: EASE }}
              className="mx-auto mt-6 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base md:text-lg"
            >
              PartFlow بيلمّ الفواتير والآجل وكتالوج 352 ماركة سيارة والمخزون والأرباح في شاشة واحدة هادئة
              — شغّال 100% أوفلاين، وبتجرّبه مجانًا بـ 30 فاتورة حقيقية قبل ما تدفع جنيه واحد.
            </motion.p>

            {/* Metrivo High-Contrast CTA Pair: Pure White Primary + Translucent Bordered Secondary */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2, ease: EASE }}
              className="mt-9 flex flex-wrap items-center justify-center gap-3"
            >
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-extrabold text-[#041430] shadow-[0_14px_34px_rgba(0,0,0,0.28)] transition hover:-translate-y-0.5 hover:bg-[#e8f1ff]"
              >
                <Download className="h-4 w-4 text-[#0a4fd1]" />
                حمّل النسخة التجريبية مجانًا (Windows)
              </button>
              <a
                href="#board"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur transition hover:bg-white/15"
              >
                <PlayCircle className="h-4 w-4 text-[#7cb2ff]" />
                شوف الشاشات الحقيقية
              </a>
            </motion.div>

            {/* Subtle Trust Strip */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11px] font-medium text-slate-300/90">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[#7cb2ff]" />
                بدون كارت بنكي
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[#7cb2ff]" />
                بيانات محل جاهزة للتجربة فورًا
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[#7cb2ff]" />
                شغّال أوفلاين بالكامل على Windows 10/11
              </span>
            </div>
          </div>

          {/* Iconic Metrivo Chaos -> Hub -> Single Clean Line Visualization */}
          <MetrivoHeroStream />
        </section>
      </div>

      {/* SECTIONS 01 TO 06 — EXACT METRIVO VISUAL ARCHITECTURE IN DARTECH IDENTITY */}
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

      {/* SECTION 07 — DRAMATIC FULL-BLEED DARK ATMOSPHERIC PRICING (EXACT MIRROR OF metrivo-pricing-real.png!) */}
      <section id="pricing" className="dt-metrivo-dark relative overflow-hidden px-5 py-24 text-white md:px-8">
        <div className="mx-auto max-w-[1220px]">
          <div className="text-center">
            <SectionPill num="07" label="باقات 2026 الرسمية" dark />
            <h2 className="mt-5 text-3xl font-extrabold tracking-[-0.03em] text-white sm:text-5xl">
              باقات واضحة. بدون مفاجآت.
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm text-slate-300">
              اختار بين الترخيص السنوي أو امتلاك النسخة مدى الحياة — وابدأ بالتجربة المجانية الأول بنفس البرنامج.
            </p>

            {/* Crisp White Metrivo Billing Toggle + Smart Recommender Button */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <div className="inline-flex rounded-xl bg-white/10 p-1 ring-1 ring-white/15 backdrop-blur">
                <button
                  type="button"
                  onClick={() => setBilling("lifetime")}
                  className={`rounded-lg px-5 py-2 text-xs font-extrabold transition ${
                    billing === "lifetime" ? "bg-white text-[#041430] shadow-sm" : "text-slate-200 hover:text-white"
                  }`}
                >
                  مدى الحياة (الأوفر)
                </button>
                <button
                  type="button"
                  onClick={() => setBilling("annual")}
                  className={`rounded-lg px-5 py-2 text-xs font-extrabold transition ${
                    billing === "annual" ? "bg-white text-[#041430] shadow-sm" : "text-slate-200 hover:text-white"
                  }`}
                >
                  اشتراك سنوي
                </button>
              </div>

              <button
                type="button"
                onClick={() => setQuizOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-bold text-[#b8d4ff] transition hover:bg-white/15"
              >
                <Compass className="h-4 w-4" />
                مش متأكد تختار أنهي باقة؟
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
                  <div className="rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur-xl">
                    <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
                      <div>
                        <label className="text-[11px] font-bold text-slate-200">عدد الفروع؟</label>
                        <div className="mt-2 flex gap-1">
                          {["1", "2", "3+"].map((b) => (
                            <button
                              key={b}
                              type="button"
                              onClick={() => setQuizBranches(b)}
                              className={`flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                                quizBranches === b ? "bg-[#b8d4ff] text-[#041430]" : "bg-white/10 text-white"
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
                        className={`rounded-xl border p-3 text-right text-xs font-bold transition ${
                          quizCatalog
                            ? "border-[#b8d4ff] bg-[#b8d4ff]/20 text-white"
                            : "border-white/15 bg-white/5 text-slate-300"
                        }`}
                      >
                        كتالوج سيارات وبدائل؟
                        <div className="mt-1 text-[10px] font-normal text-[#b8d4ff]">{quizCatalog ? "نعم ✓" : "لأ"}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizShipping((v) => !v)}
                        className={`rounded-xl border p-3 text-right text-xs font-bold transition ${
                          quizShipping
                            ? "border-[#b8d4ff] bg-[#b8d4ff]/20 text-white"
                            : "border-white/15 bg-white/5 text-slate-300"
                        }`}
                      >
                        شحن بوسطه أو ETA؟
                        <div className="mt-1 text-[10px] font-normal text-[#b8d4ff]">{quizShipping ? "نعم ✓" : "لأ"}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizMobile((v) => !v)}
                        className={`rounded-xl border p-3 text-right text-xs font-bold transition ${
                          quizMobile
                            ? "border-[#b8d4ff] bg-[#b8d4ff]/20 text-white"
                            : "border-white/15 bg-white/5 text-slate-300"
                        }`}
                      >
                        تطبيق موبايل وسحابي؟
                        <div className="mt-1 text-[10px] font-normal text-[#b8d4ff]">{quizMobile ? "نعم ✓" : "لأ"}</div>
                      </button>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-xs">
                      <span className="flex items-center gap-2 text-slate-100">
                        <Sparkles className="h-4 w-4 text-[#b8d4ff]" />
                        الأنسب لمحلك:{" "}
                        <strong className="text-[#b8d4ff]">
                          {recommendedPlan.nameEn} ({recommendedPlan.nameAr})
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setDownloadOpen(true)}
                        className="rounded-lg bg-white px-4 py-2 font-extrabold text-[#041430] transition hover:bg-[#b8d4ff]"
                      >
                        جرّب باقة {recommendedPlan.nameEn} مجانًا
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 4 Pricing Cards — 3 Pure Crisp White Cards + 1 Signature Luminous DarTech Sky-Blue Card for Pro! */}
          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => {
              const isPro = Boolean(plan.popular);
              const price = billing === "lifetime" ? plan.lifetime : plan.annual;
              const isRec = quizOpen && recommendedPlan.id === plan.id;

              return (
                <div
                  key={plan.id}
                  className={`relative flex flex-col justify-between rounded-[26px] p-6 transition duration-300 ${
                    isPro
                      ? "bg-[#b8d4ff] text-[#041430] shadow-[0_24px_60px_rgba(124,178,255,0.28)] ring-2 ring-[#7cb2ff] lg:-translate-y-2"
                      : "bg-white text-[#041430] shadow-[0_20px_50px_rgba(0,0,0,0.24)]"
                  } ${isRec ? "ring-4 ring-emerald-400" : ""}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-latin text-xl font-extrabold tracking-tight text-[#041430]">
                          {plan.nameEn}
                        </span>
                        <span className="mr-2 text-xs font-bold text-[#47566c]">{plan.nameAr}</span>
                      </div>
                      {plan.badge && (
                        <span className="rounded-full bg-[#041430] px-2.5 py-1 text-[10px] font-extrabold text-white">
                          {plan.badge}
                        </span>
                      )}
                    </div>

                    <p className={`mt-2.5 text-xs leading-relaxed ${isPro ? "text-[#0b2756]" : "text-[#47566c]"}`}>
                      {plan.tagline}
                    </p>

                    <div
                      className={`mt-5 border-y py-4 ${
                        isPro ? "border-[#041430]/15" : "border-[#dce0e7]"
                      }`}
                    >
                      {price ? (
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-latin text-3xl font-extrabold tracking-tight text-[#041430]">
                            {price.toLocaleString("en-US")}
                          </span>
                          <span className="text-xs font-bold text-[#47566c]">
                            ج.م {billing === "lifetime" ? "/ مدى الحياة" : "/ سنويًا"}
                          </span>
                        </div>
                      ) : (
                        <div className="text-xl font-extrabold text-[#041430]">عرض سعر مخصص</div>
                      )}

                      <div className={`mt-1.5 text-[11px] font-semibold ${isPro ? "text-[#063a9e]" : "text-[#47566c]"}`}>
                        {plan.meta}
                      </div>
                      {billing === "lifetime" && plan.maint && (
                        <div className={`mt-1 text-[10px] ${isPro ? "text-[#0b2756]/80" : "text-[#8b95a8]"}`}>
                          السنة الأولى دعم وتحديثات مجانًا · تجديد اختياري {plan.maint.toLocaleString("en-US")} ج.م/سنة
                        </div>
                      )}
                    </div>

                    <ul className="mt-5 space-y-2.5 text-xs leading-relaxed">
                      {plan.highlights.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <span
                            className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${
                              isPro ? "bg-[#041430] text-white" : "bg-[#edf2fa] text-[#0a4fd1]"
                            }`}
                          >
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                          <span className={isPro ? "font-medium text-[#041430]" : "text-[#2c3a4f]"}>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDownloadOpen(true)}
                    className={`mt-7 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-xs font-extrabold transition ${
                      isPro
                        ? "bg-[#041430] text-white shadow-lg hover:bg-[#0a4fd1]"
                        : "bg-[#f5f7fb] text-[#041430] ring-1 ring-[#dce0e7] hover:bg-[#041430] hover:text-white"
                    }`}
                  >
                    جرّب {plan.nameEn} مجانًا
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 08 — CLEAN WHITE EDITORIAL FAQ */}
      <section id="faq" className="bg-white px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[960px]">
          <div className="text-center">
            <SectionPill num="08" label="أسئلة متكررة" />
            <h2 className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[#041430] sm:text-4xl">
              كل اللي بتسأل عنه قبل ما تحمّل.
            </h2>
          </div>

          <div className="mt-10 divide-y divide-[#dce0e7] rounded-[24px] border border-[#dce0e7] bg-white px-6 shadow-sm">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="py-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className="flex w-full items-center justify-between gap-4 text-right"
                  >
                    <span className="text-sm font-extrabold text-[#041430] sm:text-base">{item.q}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-[#0a4fd1] transition-transform duration-200 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.p
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden pt-3 text-xs leading-relaxed text-[#47566c] sm:text-sm"
                      >
                        {item.a}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          <MetrivoDividerFooter label="لسه عندك سؤال؟ اسألنا على واتساب" href="https://wa.me/201118445625" />
        </div>
      </section>

      {/* CLOSING HIGH-CONTRAST METRIVO × DARTECH CTA BAND */}
      <section className="border-t border-[#dce0e7] bg-[#f5f7fb] px-5 py-20 md:px-8">
        <div className="dt-metrivo-dark mx-auto max-w-[1160px] overflow-hidden rounded-[30px] p-8 text-center text-white shadow-[0_24px_60px_rgba(4,20,48,0.22)] md:p-16">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1 text-[11px] font-bold text-[#b8d4ff]">
            <ShieldCheck className="h-3.5 w-3.5" />
            جاهز تسيب الدفاتر في 60 ثانية؟
          </div>
          <h2 className="mx-auto mt-5 max-w-2xl text-3xl font-extrabold leading-tight tracking-[-0.03em] sm:text-5xl">
            جرّب PartFlow 11.0 على جهاز محلك النهارده.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm text-slate-300">
            سجّل رقمك واستلم كود التجربة ورابط التحميل المباشر لـ Windows فورًا — ومعاك بيانات محل جاهزة و 30 فاتورة حقيقية.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-7 py-3.5 text-sm font-extrabold text-[#041430] shadow-lg transition hover:-translate-y-0.5 hover:bg-[#b8d4ff]"
            >
              <Download className="h-4 w-4 text-[#0a4fd1]" />
              حمّل النسخة التجريبية الآن
            </button>
            <a
              href="https://wa.me/201118445625"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3.5 text-sm font-bold text-white transition hover:bg-white/15"
            >
              <MessageCircle className="h-4 w-4 text-emerald-300" />
              تواصل مبيعات واتساب (01118445625)
            </a>
          </div>
        </div>
      </section>

      {/* DARTECH OBSIDIAN FOOTER (#0a0a0d) */}
      <footer className="bg-[#0a0a0d] px-5 py-14 text-slate-400 md:px-8">
        <div className="mx-auto flex max-w-[1160px] flex-col items-start justify-between gap-8 border-b border-white/10 pb-10 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-3">
              <img
                src="/brand/dartech-logo.svg"
                alt="DarTech"
                className="h-6 w-auto brightness-0 invert"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
              <span className="h-4 w-px bg-white/20" />
              <span className="font-latin text-sm font-extrabold text-white">PartFlow 11.0</span>
            </div>
            <p className="mt-3 max-w-md text-xs leading-relaxed text-slate-400">
              منظومة إدارة محلات ومخازن قطع غيار السيارات المصممة خصيصًا للسوق المصري والعربي بواسطة دار تيك (DarTech).
            </p>
          </div>
          <div className="flex flex-wrap gap-6 text-xs font-semibold">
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
        <div className="mx-auto mt-6 flex max-w-[1160px] flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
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
                <span className="text-xs font-bold sm:text-sm">{lightbox.title}</span>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <img src={lightbox.src} alt={lightbox.title} className="max-h-[82vh] w-full object-contain bg-black" />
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
