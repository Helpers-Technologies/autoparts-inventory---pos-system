import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Download,
  PlayCircle,
  Check,
  ShieldCheck,
  Calculator,
  ChevronDown,
  MessageCircle,
  ArrowLeft,
  Compass,
  Maximize2,
  X,
  Search,
  Printer,
  WifiOff,
  Smartphone,
  Truck,
  Database,
  FileCheck2,
  Sparkles,
} from "lucide-react";
import LeadDownloadModal from "../components/LeadDownloadModal.jsx";
import AiChatWidget from "../components/AiChatWidget.jsx";
import MetrivoBentoSection from "../components/MetrivoBentoSection.jsx";

const BOARD_TABS = [
  { id: "pos", label: "نقطة البيع POS", src: "/screens/pos.png", stat: "34 فاتورة اليوم", badge: "F10 فوري" },
  { id: "catalog", label: "كتالوج 352 ماركة", src: "/screens/catalog.png", stat: "3,058 موديل", badge: "بدائل جاهزة" },
  { id: "dashboard", label: "لوحة الأرباح", src: "/screens/dashboard.png", stat: "صافي الربح لايف", badge: "تحليل فوري" },
  { id: "inventory", label: "المخزون والرفوف", src: "/screens/inventory.png", stat: "0 رصيد سالب", badge: "وحدات متعددة" },
  { id: "dues", label: "الأقساط والشيكات", src: "/screens/dues.png", stat: "تنبيهات استحقاق", badge: "واتساب فوري" },
  { id: "einvoicing", label: "الفاتورة الإلكترونية", src: "/screens/einvoicing.png", stat: "ETA & ZATCA", badge: "طابور أوفلاين" },
];

const RECEIPT_STORIES = [
  {
    shop: "محلات قطع غيار الملاكي — التوفيقية",
    quote: "كنا بنقفل اليومية في ساعة ونص ودايمًا فيه فروقات درج. مع PartFlow إغلاق الوردية بقى بياخد 30 ثانية بالأرقام المظبوطة.",
    before: "90 دقيقة",
    after: "30 ثانية",
    metricLabel: "وقت إغلاق الوردية اليومي",
    savedBig: "45 ساعة",
    savedSub: "بتتوفّر لصاحب المحل كل شهر",
  },
  {
    shop: "تجار الجملة والموزعين — الحرفيين",
    quote: "نقلنا أكتر من 12,000 صنف وأرصدة العملاء من نظامنا القديم بنفس الباركود من غير ما المحل يقف دقيقة واحدة.",
    before: "أسبوعين",
    after: "3 خطوات",
    metricLabel: "نقل البيانات ومطابقة الـ 4 أرقام",
    savedBig: "0 دقيقة",
    savedSub: "توقف للمحل أثناء الانتقال لـ PartFlow",
  },
  {
    shop: "مراكز الخدمة وقطع الغيار المتخصصة",
    quote: "كتالوج العربيات والبدائل خلّى أي كاشير جديد يطلّع القطعة والبديل ومكان الرف في ثواني من غير ما يسأل الصنايعي.",
    before: "تخمين وذاكرة",
    after: "352 ماركة",
    metricLabel: "مطابقة القطع والبدائل والضمان",
    savedBig: "+28%",
    savedSub: "سرعة خدمة الزبون على الكاشير",
  },
];

const GALLERY_SCREENS = [
  { title: "نقطة البيع والكاشير السريع (POS)", tag: "Starter", src: "/screens/pos.png" },
  { title: "دليل ومستكشف قطع الغيار (352 ماركة)", tag: "Pro ⭐", src: "/screens/catalog.png" },
  { title: "لوحة التحكم والأرباح والمخزون الراكد", tag: "Business", src: "/screens/dashboard.png" },
  { title: "المخزون والرفوف وتعدد الوحدات", tag: "Starter", src: "/screens/inventory.png" },
  { title: "الفروع والتحويلات المخزنية", tag: "Business", src: "/screens/branches.png" },
  { title: "المستحقات والأقساط وحافظة الشيكات", tag: "Pro ⭐", src: "/screens/dues.png" },
  { title: "نقل البيانات من سهل و Excel", tag: "Pro ⭐", src: "/screens/migration.png" },
  { title: "الفاتورة الإلكترونية (ETA / ZATCA)", tag: "Business", src: "/screens/einvoicing.png" },
];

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
      "نقطة بيع سريعة (POS) + باركود + ورديات + قوالب طباعة 80mm و A4",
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
    dark: true,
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
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [boardTab, setBoardTab] = useState("pos");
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

  const activeBoard = BOARD_TABS.find((t) => t.id === boardTab) || BOARD_TABS[0];

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-[#0a0a0d]" dir="rtl">
      {/* Metrivo-style Centered Floating Pill Navbar in DarTech Identity */}
      <div className="sticky top-3 z-40 px-4">
        <header className="mx-auto flex max-w-[1060px] items-center justify-between rounded-full border border-[#dce0e7]/90 bg-white/85 px-4 py-2.5 shadow-[0_8px_30px_rgba(10,10,13,0.06)] backdrop-blur-xl md:px-5">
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
            <span className="font-latin text-sm font-bold tracking-tight text-[#0a0a0d]">PartFlow</span>
          </a>

          <nav className="hidden items-center gap-6 text-xs font-semibold text-[#47566c] md:flex">
            <a href="#board" className="transition hover:text-[#0a4fd1]">النظام</a>
            <a href="#features" className="transition hover:text-[#0a4fd1]">المميزات</a>
            <a href="#receipts" className="transition hover:text-[#0a4fd1]">النتائج</a>
            <a href="#proof" className="transition hover:text-[#0a4fd1]">حاسبة التوفير</a>
            <a href="#pricing" className="transition hover:text-[#0a4fd1]">الأسعار</a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href="https://wa.me/201118445625"
              target="_blank"
              rel="noreferrer"
              className="hidden rounded-full px-3 py-1.5 text-xs font-semibold text-[#47566c] transition hover:text-[#0a4fd1] sm:inline-block"
              dir="ltr"
            >
              01118445625
            </a>
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0a4fd1] px-4 py-2 text-xs font-bold text-white shadow-[0_6px_18px_rgba(10,79,209,0.28)] transition hover:bg-[#063a9e]"
            >
              ابدأ مجانًا
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>
      </div>

      {/* HERO SECTION — Metrivo Sculptural Minimalism + DarTech Mist Canvas */}
      <section id="top" className="dt-hero-canvas relative -mt-16 overflow-hidden border-b border-[#dce0e7] pb-20 pt-32 md:pb-28 md:pt-40">
        <div className="dt-grid-bg pointer-events-none absolute inset-0 opacity-60" />

        <div className="relative mx-auto max-w-[1160px] px-5 md:px-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: EASE }}
            className="mx-auto max-w-3xl text-center"
          >
            {/* Metrivo-style "New" announcement pill */}
            <a
              href="#pricing"
              className="inline-flex items-center gap-2 rounded-full border border-[#dce0e7] bg-white/90 py-1 pl-3.5 pr-1.5 text-xs font-semibold text-[#101114] shadow-sm backdrop-blur transition hover:border-[#0a4fd1]/40"
            >
              <span className="rounded-full bg-[#0a4fd1] px-2.5 py-0.5 text-[10px] font-bold text-white">جديد 11.0</span>
              <span>الفاتورة الإلكترونية (ETA/ZATCA) + شبكة كاشير LAN أوفلاين</span>
            </a>

            {/* Huge Sculptural Headline (Metrivo's "Ops, untangled." adapted natively) */}
            <h1 className="mt-7 text-5xl font-extrabold leading-[1.08] tracking-[-0.035em] text-[#0a0a0d] sm:text-6xl md:text-[74px]">
              محلك،
              <br />
              <span className="text-[#0a4fd1]">على المسطرة.</span>
            </h1>

            <p className="mx-auto mt-6 max-w-xl text-sm leading-[1.85] text-[#47566c] sm:text-lg">
              نظام سطح مكتب أوفلاين من <strong>DarTech</strong> يلمّ الكاشير، كتالوج 352 ماركة سيارة،
              المخزون، الأقساط والشيكات — في مكان واحد هادئ وسريع.
            </p>

            {/* Clean Dual Pill CTAs */}
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[#0a4fd1] px-7 py-3.5 text-sm font-bold text-white shadow-[0_14px_34px_rgba(10,79,209,0.28)] transition hover:-translate-y-0.5 hover:bg-[#063a9e]"
              >
                <Download className="h-4 w-4" />
                حمّل النسخة التجريبية مجانًا
              </button>
              <a
                href="#board"
                className="inline-flex items-center gap-2 rounded-full border border-[#dce0e7] bg-white px-7 py-3.5 text-sm font-bold text-[#0a0a0d] shadow-sm transition hover:border-[#0a4fd1]/40 hover:text-[#063a9e]"
              >
                <PlayCircle className="h-4 w-4 text-[#0a4fd1]" />
                استعرض شاشات النظام
              </a>
            </div>

            {/* Subtle Proof Strip */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-[#47566c]">
              <span>352 ماركة · 3,058 موديل</span>
              <span className="text-[#dce0e7]">•</span>
              <span>شغال 100% أوفلاين (Windows 10/11)</span>
              <span className="text-[#dce0e7]">•</span>
              <span>تبدأ من 13.4 ج.م/يوم أو مدى الحياة</span>
            </div>
          </motion.div>

          {/* SECTION 1 — METRIVO'S ICONIC "ONE CALM BOARD" WITH REAL HD PARTFLOW SCREENSHOTS */}
          <motion.div
            id="board"
            initial={{ opacity: 0, y: 32 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.7, ease: EASE }}
            className="mt-16"
          >
            <div className="mb-6 text-center">
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#063a9e]">
                YOUR WORKSPACE · مساحة تشغيلك
              </div>
              <h2 className="mt-1.5 text-2xl font-extrabold tracking-[-0.025em] text-[#0a0a0d] sm:text-3xl">
                شاشة واحدة هادئة لكل حركة في محلك.
              </h2>
            </div>

            {/* Elevated Metrivo App Bezel */}
            <div className="overflow-hidden rounded-[28px] border border-[#dce0e7] bg-white shadow-[0_32px_90px_rgba(6,58,158,0.13)]">
              {/* App Chrome Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce0e7] bg-[#f7f8fa] px-5 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  </div>
                  <div className="hidden items-center gap-2 rounded-full border border-[#dce0e7] bg-white px-3 py-1 text-[11px] text-[#8b95a8] sm:inline-flex">
                    <Search className="h-3 w-3" />
                    <span>ابحث عن قطعة، رقم OEM، عميل، فاتورة...</span>
                    <kbd className="rounded bg-[#f7f8fa] px-1.5 font-mono text-[10px] text-[#47566c]">Ctrl+K</kbd>
                  </div>
                </div>

                {/* Live Telemetry Pills */}
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-emerald-200">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    أوفلاين · مشفّر
                  </span>
                  <span className="rounded-full bg-[#edf2fa] px-2.5 py-1 text-[#063a9e]">
                    {activeBoard.stat}
                  </span>
                </div>
              </div>

              {/* Interactive Sidebar + Real Screenshot Stage */}
              <div className="grid lg:grid-cols-[230px_1fr]">
                {/* Left Nav Rail (RTL Right) */}
                <div className="flex gap-1.5 overflow-x-auto border-b border-[#dce0e7] bg-[#fbfcfe] p-3 lg:flex-col lg:border-b-0 lg:border-l">
                  <div className="mb-1 hidden px-2.5 text-[10px] font-bold uppercase tracking-wider text-[#8b95a8] lg:block">
                    أقسام PartFlow 11.0
                  </div>
                  {BOARD_TABS.map((tab) => {
                    const active = tab.id === boardTab;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setBoardTab(tab.id)}
                        className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-right text-xs font-bold transition ${
                          active
                            ? "bg-[#0a4fd1] text-white shadow-sm"
                            : "text-[#47566c] hover:bg-[#edf2fa]/70 hover:text-[#0a0a0d]"
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`hidden rounded-md px-1.5 py-0.5 text-[10px] lg:inline-block ${
                            active ? "bg-white/20 text-white" : "bg-[#f2f4f8] text-[#8b95a8]"
                          }`}
                        >
                          {tab.badge}
                        </span>
                      </button>
                    );
                  })}

                  <div className="mt-auto hidden rounded-xl border border-[#0a4fd1]/20 bg-[#edf2fa]/60 p-3 text-[11px] lg:block">
                    <div className="font-extrabold text-[#063a9e]">نسخة تجريبية جاهزة</div>
                    <p className="mt-1 text-[#47566c]">30 فاتورة مجانية + بيانات محل جاهزة وتبديل لحظي بين الباقات.</p>
                    <button
                      type="button"
                      onClick={() => setDownloadOpen(true)}
                      className="mt-2.5 w-full rounded-lg bg-[#0a4fd1] py-1.5 text-[11px] font-bold text-white hover:bg-[#063a9e]"
                    >
                      جرّب على جهازك
                    </button>
                  </div>
                </div>

                {/* Real HD Screenshot Viewport */}
                <div className="relative bg-[#f2f4f8] p-3 md:p-5">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeBoard.id}
                      initial={{ opacity: 0, y: 10, scale: 0.99 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.99 }}
                      transition={{ duration: 0.25, ease: EASE }}
                      className="group relative overflow-hidden rounded-2xl border border-[#dce0e7] bg-white shadow-sm"
                    >
                      <img
                        src={activeBoard.src}
                        alt={activeBoard.label}
                        className="h-auto w-full cursor-zoom-in object-cover"
                        onClick={() => setLightbox({ src: activeBoard.src, title: activeBoard.label })}
                      />
                      <button
                        type="button"
                        onClick={() => setLightbox({ src: activeBoard.src, title: activeBoard.label })}
                        className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[#0a0a0d]/80 px-3.5 py-1.5 text-[11px] font-bold text-white backdrop-blur transition hover:bg-[#0a4fd1]"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        تكبير الشاشة
                      </button>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* SECTION 2 — METRIVO INTERACTIVE BENTO SUITE */}
      <MetrivoBentoSection onOpenDownload={() => setDownloadOpen(true)} />

      {/* SECTION 3 — METRIVO "RECEIPTS, NOT TESTIMONIALS" (Before -> After Numbers) */}
      <section id="receipts" className="border-t border-[#dce0e7] bg-[#f7f8fa] px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.55, ease: EASE }}
            className="max-w-xl"
          >
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#063a9e]">
              REAL IMPACT · أثر حقيقي
            </span>
            <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.03em] text-[#0a0a0d] sm:text-5xl">
              أرقام وإيصالات،
              <br />
              <span className="text-[#8b95a8]">مش كلام دعايا.</span>
            </h2>
          </motion.div>

          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            {RECEIPT_STORIES.map((story, idx) => (
              <motion.div
                key={story.shop}
                initial={{ opacity: 0, y: 22 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: idx * 0.08, ease: EASE }}
                className="flex flex-col justify-between rounded-[24px] border border-[#dce0e7] bg-white p-6 shadow-[0_6px_22px_rgba(10,10,13,0.03)]"
              >
                <div>
                  <div className="text-xs font-extrabold text-[#0a4fd1]">{story.shop}</div>
                  <p className="mt-4 text-sm leading-[1.85] text-[#101114]">“{story.quote}”</p>
                </div>

                <div className="mt-6 space-y-4 border-t border-[#dce0e7] pt-5">
                  <div className="flex items-center justify-between rounded-xl bg-[#f7f8fa] px-3.5 py-2.5 text-xs">
                    <span className="text-[#8b95a8] line-through">{story.before}</span>
                    <span className="font-bold text-[#47566c]">←</span>
                    <span className="font-extrabold text-[#063a9e]">{story.after}</span>
                  </div>
                  <div>
                    <div className="font-latin text-3xl font-extrabold tracking-tight text-[#0a0a0d]">
                      {story.savedBig}
                    </div>
                    <div className="mt-0.5 text-xs text-[#47566c]">{story.savedSub}</div>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 4 — METRIVO "WORKS WITH YOUR TOOLS" (Hardware + Bosta/ETA/Mobile + Sahl Migration) */}
      <section className="border-t border-[#dce0e7] bg-white px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#063a9e]">
              INTEGRATIONS · منظومة متصلة
            </span>
            <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.03em] text-[#0a0a0d] sm:text-5xl">
              جاهز مع كل أدوات محلك في دقايق.
            </h2>
            <p className="mt-3 text-sm text-[#47566c]">
              من قارئ الباركود والطابعة الحرارية، لحد بوسطه وواتساب والفاتورة الإلكترونية ونقل بيانات سهل.
            </p>
          </div>

          <div className="mt-12 grid gap-5 lg:grid-cols-3">
            {/* Card A: Shop Hardware Plug & Play */}
            <div className="flex flex-col justify-between rounded-[24px] border border-[#dce0e7] bg-[#f7f8fa] p-6">
              <div className="space-y-2.5">
                {[
                  [Printer, "طابعة حرارية 80mm و A4", "متصل ✓"],
                  [WifiOff, "عمل أوفلاين + شبكة LAN مشفّرة", "نشط ✓"],
                  [ShieldCheck, "قاعدة بيانات SQLCipher مشفّرة", "محمي ✓"],
                ].map(([Icon, title, status]) => (
                  <div
                    key={title}
                    className="flex items-center justify-between rounded-xl border border-[#dce0e7] bg-white px-3.5 py-3 text-xs"
                  >
                    <span className="flex items-center gap-2 font-bold text-[#101114]">
                      <Icon className="h-4 w-4 text-[#0a4fd1]" />
                      {title}
                    </span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      {status}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-6 border-t border-[#dce0e7] pt-4">
                <h3 className="text-base font-extrabold">شغّال على جهاز محلك الحالي</h3>
                <p className="mt-1 text-xs text-[#47566c]">أي كمبيوتر Windows 10/11 وباركود USB بدون أجهزة غالية.</p>
              </div>
            </div>

            {/* Card B: Bosta + WhatsApp + ETA/ZATCA + Mobile */}
            <div className="flex flex-col justify-between rounded-[24px] border border-[#dce0e7] bg-[#f7f8fa] p-6">
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  [Truck, "بوسطه Bosta", "شحن + COD"],
                  [FileCheck2, "ETA & ZATCA", "فاتورة إلكترونية"],
                  [MessageCircle, "واتساب فوري", "فواتير وكشوف"],
                  [Smartphone, "تطبيق الموبايل", "جرد ولوحة المالك"],
                ].map(([Icon, name, sub]) => (
                  <div key={name} className="rounded-xl border border-[#dce0e7] bg-white p-3.5">
                    <Icon className="h-4 w-4 text-[#0a4fd1]" />
                    <div className="mt-2 text-xs font-extrabold text-[#0a0a0d]">{name}</div>
                    <div className="text-[10px] text-[#8b95a8]">{sub}</div>
                  </div>
                ))}
              </div>
              <div className="mt-6 border-t border-[#dce0e7] pt-4">
                <h3 className="text-base font-extrabold">تكاملات جاهزة بدون برمجة</h3>
                <p className="mt-1 text-xs text-[#47566c]">كبّر محلك للشحن الأونلاين والفروع وتطبيق الموبايل وقت ما تحتاج.</p>
              </div>
            </div>

            {/* Card C: Sahl & Excel Migration with REAL Screenshot */}
            <div className="flex flex-col justify-between rounded-[24px] border border-[#dce0e7] bg-[#f7f8fa] p-6">
              <div className="overflow-hidden rounded-xl border border-[#dce0e7] bg-white">
                <img
                  src="/screens/migration.png"
                  alt="نقل البيانات من سهل و Excel"
                  className="h-40 w-full cursor-zoom-in object-cover object-top"
                  onClick={() => setLightbox({ src: "/screens/migration.png", title: "نقل البيانات من سهل و Excel" })}
                />
              </div>
              <div className="mt-6 border-t border-[#dce0e7] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0a4fd1]">
                  <Database className="h-3.5 w-3.5" />
                  نقل آمن من سهل أو Excel (حتى 50,000 صف)
                </div>
                <h3 className="mt-1 text-base font-extrabold">بتنقل داتاك من غير ما المحل يقف</h3>
                <p className="mt-1 text-xs text-[#47566c]">مراجعة 4 أرقام رئيسية قبل البدء بنفس الباركود والأسعار.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 5 — METRIVO ICONIC "VERIFIED RECEIPT" + INTERACTIVE ROI IN DARTECH BLUE BAND */}
      <section id="proof" className="bg-[#f7f8fa] px-5 py-16 md:px-8">
        <div className="dt-blue-surface mx-auto max-w-[1200px] p-6 text-white md:p-12">
          <div className="relative z-10 grid items-center gap-10 lg:grid-cols-[1fr_0.95fr]">
            {/* Left: Interactive Sliders */}
            <div className="space-y-6">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1 text-[11px] font-bold text-blue-100">
                <Calculator className="h-3.5 w-3.5" />
                إيصال التوفير المتوقع لمحلك
              </span>
              <h2 className="text-3xl font-extrabold leading-tight tracking-[-0.025em] sm:text-4xl">
                احسب بتخسر كام كل شهر من غير سيستم دقيق؟
              </h2>
              <p className="text-sm leading-relaxed text-[#e0eaff]">
                حرّك الأرقام حسب حجم شغلك — الإيصال اللي جنبك هيحسبلك فورًا التوفير الحقيقي وفترة استرداد ثمن النظام.
              </p>

              <div className="space-y-5 rounded-2xl border border-white/20 bg-white/10 p-5 backdrop-blur">
                <div>
                  <div className="flex justify-between text-xs font-bold">
                    <span>متوسط فواتيرك اليومية</span>
                    <span className="rounded-full bg-white/20 px-3 py-0.5">{dailyInvoices} فاتورة / يوم</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={150}
                    step={5}
                    value={dailyInvoices}
                    onChange={(e) => setDailyInvoices(Number(e.target.value))}
                    className="mt-2.5 w-full accent-white"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-bold">
                    <span>قيمة البضاعة التقريبية في المخزن</span>
                    <span className="rounded-full bg-white/20 px-3 py-0.5">
                      {stockThousands.toLocaleString("en-US")} ألف ج.م
                    </span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={3000}
                    step={50}
                    value={stockThousands}
                    onChange={(e) => setStockThousands(Number(e.target.value))}
                    className="mt-2.5 w-full accent-white"
                  />
                </div>
              </div>
            </div>

            {/* Right: Metrivo Iconic "VERIFIED RECEIPT" White Card */}
            <div className="dt-inner-card p-6 text-[#0a0a0d] md:p-8">
              <div className="flex items-center justify-between border-b border-dashed border-[#dce0e7] pb-4">
                <div>
                  <div className="font-latin text-[10px] font-bold uppercase tracking-[0.14em] text-[#8b95a8]">
                    PARTFLOW SAVINGS RECEIPT · 2026
                  </div>
                  <div className="mt-0.5 text-sm font-extrabold text-[#0a0a0d]">إيصال التوفير التقديري لمحلك</div>
                </div>
                <span className="rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 font-latin text-[10px] font-extrabold tracking-wider text-emerald-700">
                  VERIFIED ✓
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-[#f7f8fa] p-4">
                  <div className="text-[11px] font-semibold text-[#47566c]">التسريب الشهري المتوقع</div>
                  <div className="mt-1 font-latin text-2xl font-extrabold text-[#0a4fd1]">
                    {roi.monthlyLoss.toLocaleString("en-US")} <span className="text-xs">ج.م</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-[#f7f8fa] p-4">
                  <div className="text-[11px] font-semibold text-[#47566c]">التوفير السنوي</div>
                  <div className="mt-1 font-latin text-2xl font-extrabold text-emerald-700">
                    {roi.yearlyLoss.toLocaleString("en-US")} <span className="text-xs">ج.م</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-2 border-y border-dashed border-[#dce0e7] py-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#47566c]">استرداد ثمن Starter مدى الحياة (11,900 ج.م)</span>
                  <strong className="text-[#0a0a0d]">في {roi.paybackStarter} شهور فقط</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#47566c]">استرداد ثمن Pro مدى الحياة (21,900 ج.م)</span>
                  <strong className="text-[#063a9e]">في {roi.paybackPro} شهور فقط</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#47566c]">بعد استرداد الثمن</span>
                  <strong className="text-emerald-700">صافي مكسب مدى الحياة ✓</strong>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-[#0a4fd1] py-3.5 text-sm font-bold text-white shadow-[0_12px_28px_rgba(10,79,209,0.25)] transition hover:bg-[#063a9e]"
              >
                <Download className="h-4 w-4" />
                وقف التسريب وجرّب PartFlow مجانًا
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 6 — REAL FULL-HD PRODUCT GALLERY */}
      <section className="bg-white px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#063a9e]">
                PRODUCT GALLERY · صور حقيقية
              </span>
              <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.025em] text-[#0a0a0d] sm:text-4xl">
                شوف كل شاشات PartFlow 11.0 قبل ما تحمّله.
              </h2>
            </div>
            <span className="text-xs font-medium text-[#8b95a8]">اضغط على أي صورة للتكبير Full-HD</span>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {GALLERY_SCREENS.map((item) => (
              <button
                key={item.src}
                type="button"
                onClick={() => setLightbox({ src: item.src, title: item.title })}
                className="group overflow-hidden rounded-[20px] border border-[#dce0e7] bg-[#f7f8fa] text-right transition duration-300 hover:-translate-y-1 hover:border-[#0a4fd1]/45 hover:shadow-[0_16px_38px_rgba(10,79,209,0.1)]"
              >
                <div className="aspect-[16/10] overflow-hidden bg-white">
                  <img
                    src={item.src}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 p-3.5">
                  <span className="text-xs font-bold text-[#0a0a0d]">{item.title}</span>
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#063a9e] ring-1 ring-[#dce0e7]">
                    {item.tag}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 7 — METRIVO AIRY EDITORIAL PRICING + SMART RECOMMENDER */}
      <section id="pricing" className="border-t border-[#dce0e7] bg-[#f7f8fa] px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1240px]">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#063a9e]">
              PRICING · الباقات والأسعار (مصر 2026)
            </span>
            <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.03em] text-[#0a0a0d] sm:text-5xl">
              ابدأ بسيط.
              <br />
              <span className="text-[#0a4fd1]">واكبر وقت ما تحب.</span>
            </h2>
            <p className="mt-3 text-sm text-[#47566c]">
              اشتراك سنوي بأقل بداية، أو ترخيص مدى الحياة دفعة واحدة بدون اشتراك شهري إجباري.
            </p>

            {/* Billing Pill Toggle + Smart Quiz Trigger */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <div className="inline-flex rounded-full border border-[#dce0e7] bg-white p-1 shadow-sm">
                <button
                  type="button"
                  onClick={() => setBilling("annual")}
                  className={`rounded-full px-5 py-2 text-xs font-bold transition ${
                    billing === "annual" ? "bg-[#0a4fd1] text-white" : "text-[#47566c] hover:text-[#0a0a0d]"
                  }`}
                >
                  اشتراك سنوي
                </button>
                <button
                  type="button"
                  onClick={() => setBilling("lifetime")}
                  className={`rounded-full px-5 py-2 text-xs font-bold transition ${
                    billing === "lifetime" ? "bg-[#0a0a0d] text-white" : "text-[#47566c] hover:text-[#0a0a0d]"
                  }`}
                >
                  مدى الحياة — الأوفر
                </button>
              </div>

              <button
                type="button"
                onClick={() => setQuizOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#0a4fd1]/25 bg-white px-4 py-2.5 text-xs font-bold text-[#063a9e] shadow-sm transition hover:bg-[#edf2fa]"
              >
                <Compass className="h-4 w-4 text-[#0a4fd1]" />
                {quizOpen ? "إخفاء مرشّح الباقة" : "مش عارف تختار؟ رشّحلي الباقة"}
              </button>
            </div>
          </div>

          {/* Expandable Smart 4-Question Plan Recommender */}
          <AnimatePresence>
            {quizOpen && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25 }}
                className="mx-auto mt-8 max-w-4xl rounded-[24px] border border-[#0a4fd1]/30 bg-white p-6 shadow-md"
              >
                <div className="grid items-center gap-6 md:grid-cols-2">
                  <div className="space-y-3 text-xs">
                    <div className="font-extrabold text-[#0a0a0d]">جاوب 4 أسئلة في 10 ثواني:</div>
                    <div className="grid grid-cols-3 gap-2">
                      {["1", "2", "3+"].map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setQuizBranches(b)}
                          className={`rounded-xl border py-2 font-bold ${
                            quizBranches === b
                              ? "border-[#0a4fd1] bg-[#0a4fd1] text-white"
                              : "border-[#dce0e7] bg-[#f7f8fa] text-[#47566c]"
                          }`}
                        >
                          {b === "1" ? "فرع 1" : b === "2" ? "فرعين" : "3+ فروع"}
                        </button>
                      ))}
                    </div>
                    {[
                      [quizCatalog, setQuizCatalog, "كتالوج 352 ماركة وبدائل + أقساط وشيكات وضمان"],
                      [quizShipping, setQuizShipping, "شحن بوسطه + واتساب + فاتورة إلكترونية ETA"],
                      [quizMobile, setQuizMobile, "تطبيق موبايل للجرد + نسخة سحابية كاملة"],
                    ].map(([val, setter, label]) => (
                      <label key={label} className="flex cursor-pointer items-center justify-between rounded-xl bg-[#f7f8fa] px-3 py-2 font-semibold">
                        <span>{label}</span>
                        <input type="checkbox" checked={val} onChange={(e) => setter(e.target.checked)} className="h-4 w-4 accent-[#0a4fd1]" />
                      </label>
                    ))}
                  </div>
                  <div className="rounded-2xl bg-[#edf2fa]/70 p-5">
                    <div className="text-[11px] font-bold text-[#063a9e]">الباقة المرشّحة لمحلك:</div>
                    <div className="mt-1 text-2xl font-extrabold text-[#0a0a0d]">
                      {recommendedPlan.nameEn} · {recommendedPlan.nameAr}
                    </div>
                    <p className="mt-1.5 text-xs text-[#47566c]">{recommendedPlan.tagline}</p>
                    <button
                      type="button"
                      onClick={() => setDownloadOpen(true)}
                      className="mt-4 w-full rounded-full bg-[#0a4fd1] py-2.5 text-xs font-bold text-white hover:bg-[#063a9e]"
                    >
                      جرّب باقة {recommendedPlan.nameEn} مجانًا الآن
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 4-Tier Pricing Cards */}
          <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((plan) => {
              const daily = Math.round((plan.annual / 365) * 10) / 10;
              const save3y = plan.lifetime ? plan.annual * 3 - plan.lifetime : null;
              const isDark = Boolean(plan.dark);
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-[26px] border p-6 transition ${
                    isDark
                      ? "border-[#0a0a0d] bg-[#0a0a0d] text-white shadow-[0_20px_50px_rgba(10,10,13,0.18)]"
                      : plan.popular
                        ? "border-[#0a4fd1] bg-white shadow-[0_20px_50px_rgba(10,79,209,0.12)] ring-2 ring-[#0a4fd1]/15"
                        : "border-[#dce0e7] bg-white shadow-[0_6px_20px_rgba(10,10,13,0.03)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-extrabold">
                      <span className="font-latin">{plan.nameEn}</span> · {plan.nameAr}
                    </h3>
                    {plan.badge && (
                      <span className="rounded-full bg-[#0a4fd1] px-2.5 py-0.5 text-[10px] font-bold text-white">
                        {plan.badge}
                      </span>
                    )}
                  </div>
                  <p className={`mt-2 text-xs leading-relaxed ${isDark ? "text-slate-300" : "text-[#47566c]"}`}>
                    {plan.tagline}
                  </p>

                  <div className={`mt-5 rounded-2xl border p-4 ${isDark ? "border-white/15 bg-white/[0.06]" : "border-[#dce0e7] bg-[#f7f8fa]"}`}>
                    {billing === "annual" ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-latin text-3xl font-extrabold">{plan.annual.toLocaleString("en-US")}</span>
                          <span className={`text-xs font-semibold ${isDark ? "text-slate-300" : "text-[#47566c]"}`}>ج.م / سنة</span>
                        </div>
                        <div className={`mt-1 text-xs font-bold ${isDark ? "text-blue-300" : "text-[#0a4fd1]"}`}>
                          {daily} ج.م/يوم فقط · شامل الدعم والتحديثات
                        </div>
                      </>
                    ) : plan.lifetime ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-latin text-3xl font-extrabold">{plan.lifetime.toLocaleString("en-US")}</span>
                          <span className="text-xs font-semibold text-[#47566c]">ج.م مدى الحياة</span>
                        </div>
                        <div className="mt-1 text-xs font-bold text-emerald-700">
                          وفر {save3y.toLocaleString("en-US")} ج.م في أول 3 سنين
                        </div>
                        <div className="mt-1 text-[11px] text-[#47566c]">
                          سنة أولى مجانًا · صيانة اختيارية {plan.maint.toLocaleString("en-US")} ج.م/سنة
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-lg font-extrabold text-white">تسعير مخصص حسب الفروع</div>
                        <div className="mt-1 text-xs text-slate-300">
                          أو سنوي {plan.annual.toLocaleString("en-US")} ج.م/سنة لـ 3+ فروع
                        </div>
                      </>
                    )}
                  </div>

                  <div className={`mt-3 text-xs font-bold ${isDark ? "text-blue-300" : "text-[#063a9e]"}`}>
                    {plan.meta}
                  </div>

                  <ul className="mt-4 flex-1 space-y-2.5 text-xs">
                    {plan.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <Check className={`mt-0.5 h-4 w-4 shrink-0 ${isDark ? "text-blue-400" : "text-[#0a4fd1]"}`} />
                        <span className={isDark ? "text-slate-200" : "text-[#34445c]"}>{h}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-6 space-y-2">
                    <button
                      type="button"
                      onClick={() => setDownloadOpen(true)}
                      className={`w-full rounded-full py-2.5 text-xs font-bold transition ${
                        isDark
                          ? "border border-white/20 bg-white/10 text-white hover:bg-white/20"
                          : "border border-[#dce0e7] bg-[#f7f8fa] text-[#0a0a0d] hover:border-[#0a4fd1]/40 hover:bg-[#edf2fa]"
                      }`}
                    >
                      ابدأ تجربة مجانية
                    </button>
                    <a
                      href={`https://wa.me/201118445625?text=${encodeURIComponent(
                        `السلام عليكم — مهتم بباقة ${plan.nameEn} (${billing === "lifetime" ? "مدى الحياة" : "سنوي"}) من PartFlow 11.0`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className={`flex w-full items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-bold transition ${
                        isDark ? "bg-white text-[#0a0a0d] hover:bg-slate-200" : "bg-[#0a4fd1] text-white hover:bg-[#063a9e]"
                      }`}
                    >
                      <MessageCircle className="h-4 w-4" />
                      اطلب الباقة واتساب
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 8 — MINIMAL FAQ + CLOSING CTA */}
      <section id="faq" className="border-t border-[#dce0e7] bg-white px-5 py-24 md:px-8">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#063a9e]">FAQ · الأسئلة الشائعة</span>
            <h2 className="mt-2 text-3xl font-extrabold text-[#0a0a0d] sm:text-4xl">إجابات واضحة ومباشرة.</h2>
          </div>

          <div className="mt-10 divide-y divide-[#dce0e7] rounded-[24px] border border-[#dce0e7] bg-white">
            {FAQS.map((item, i) => (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === i ? -1 : i)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-5 text-right text-sm font-bold text-[#0a0a0d] transition hover:text-[#0a4fd1]"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#8b95a8] transition ${openFaq === i ? "rotate-180 text-[#0a4fd1]" : ""}`}
                  />
                </button>
                {openFaq === i && (
                  <div className="px-6 pb-5 text-xs leading-[1.9] text-[#47566c]">{item.a}</div>
                )}
              </div>
            ))}
          </div>

          {/* Sculptural Closing CTA */}
          <div className="mt-16 rounded-[28px] border border-[#dce0e7] bg-[#f7f8fa] p-8 text-center md:p-12">
            <h3 className="text-2xl font-extrabold text-[#0a0a0d] sm:text-4xl">
              جاهز تشوف PartFlow شغّال على محلك؟
            </h3>
            <p className="mx-auto mt-3 max-w-lg text-sm text-[#47566c]">
              حمّل النسخة التجريبية المجانية دلوقتي — 30 فاتورة حقيقية + بيانات جاهزة وتبديل لحظي بين كل الباقات.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[#0a4fd1] px-7 py-3.5 text-sm font-bold text-white shadow-[0_14px_34px_rgba(10,79,209,0.28)] transition hover:bg-[#063a9e]"
              >
                <Download className="h-4 w-4" />
                حمّل التجربة المجانية الآن
              </button>
              <a
                href="https://wa.me/201118445625"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-[#dce0e7] bg-white px-7 py-3.5 text-sm font-bold text-[#0a0a0d] transition hover:border-[#0a4fd1]/40"
              >
                <MessageCircle className="h-4 w-4 text-emerald-600" />
                كلمنا واتساب (01118445625)
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Authentic DarTech Dark Obsidian Footer */}
      <footer className="bg-[#0a0a0d] px-5 py-14 text-xs text-[#8b95a8] md:px-8">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-6">
          <div className="space-y-2">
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
              <span className="font-latin text-sm font-bold text-white">PartFlow 11.0</span>
            </div>
            <div className="text-[11px]">
              PartFlow by DarTech · Engineering the Future — Software that works with you, not against you.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 font-semibold text-slate-300">
            <a href="https://dartecheg.com" target="_blank" rel="noreferrer" className="hover:text-white">
              dartecheg.com
            </a>
            <a href="https://wa.me/201118445625" target="_blank" rel="noreferrer" className="hover:text-white">
              واتساب: 01118445625
            </a>
            <a href="mailto:sale@dartecheg.com" className="hover:text-white">
              sale@dartecheg.com
            </a>
            <span dir="ltr">@dartechegy</span>
          </div>
        </div>
      </footer>

      {/* Fullscreen Lightbox */}
      <AnimatePresence>
        {lightbox && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0a0d]/85 p-4 backdrop-blur-sm"
            onClick={() => setLightbox(null)}
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="relative max-h-[92vh] max-w-6xl overflow-hidden rounded-2xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#dce0e7] px-4 py-3 text-xs font-bold text-[#0a0a0d]">
                <span>{lightbox.title}</span>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="rounded-lg bg-[#f7f8fa] p-1.5 text-[#47566c] hover:text-[#0a0a0d]"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <img src={lightbox.src} alt={lightbox.title} className="max-h-[82vh] w-auto object-contain" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <LeadDownloadModal open={downloadOpen} onClose={() => setDownloadOpen(false)} />
      <AiChatWidget onOpenDownload={() => setDownloadOpen(true)} />
    </div>
  );
}
