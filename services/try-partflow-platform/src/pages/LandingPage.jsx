import React, { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Download,
  Check,
  ChevronDown,
  MessageCircle,
  X,
  Star,
  Globe,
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
    taglineAr: "لمحل واحد وكاشير واحد عايز يظبّط البيع والمخزون والحسابات.",
    taglineEn: "For single-counter shops organizing sales and stock immediately.",
    annual: 4900,
    lifetime: 11900,
    metaAr: "فرع واحد · جهاز واحد",
    metaEn: "1 Branch · 1 Device",
    highlightsAr: [
      "كاشير سريع + باركود + طباعة فواتير 80mm و A4",
      "بيع وشراء ومرتجعات وبيع آجل",
      "وحدات ورفوف وجرد من غير رصيد بالسالب",
      "حسابات عملاء وموردين وتقفيل خزينة ووردية",
    ],
    highlightsEn: [
      "Fast POS + Barcode + 80mm & A4 invoice printing",
      "Sales, purchases, returns & customer credit",
      "Multi-units, shelf tracking & zero negative stock",
      "Customers, suppliers, treasury & full profit reports",
    ],
  },
  {
    id: "pro",
    nameEn: "Pro",
    nameAr: "الاحترافية",
    badgeAr: "الأكتر اختيارًا",
    badgeEn: "Most Popular",
    popular: true,
    taglineAr: "لمحلات قطع الغيار اللي محتاجة كتالوج العربيات والبدائل والآجل والشيكات.",
    taglineEn: "For specialized shops: car catalog, installments & LAN.",
    annual: 8900,
    lifetime: 21900,
    metaAr: "فرع واحد · لحد 3 أجهزة على الشبكة",
    metaEn: "1 Branch · Up to 3 LAN PCs",
    highlightsAr: [
      "كل Starter + كتالوج +352 ماركة عربية وبيتحدّث على طول",
      "بدائل القطع + الضمان وعربيات العملاء",
      "دفاتر الأقساط وحافظة الشيكات وتنبيهات المواعيد",
      "مرتبات الموظفين + شبكة محل داخلية لحد 3 أجهزة",
    ],
    highlightsEn: [
      "All Starter + 352+ continuously updated car brands",
      "Part cross-references + warranty & customer garage",
      "Installment schedules & checkbook due alerts",
      "Staff payroll + encrypted LAN up to 3 counters",
    ],
  },
  {
    id: "business",
    nameEn: "Business",
    nameAr: "الأعمال",
    taglineAr: "لتجار الجملة والشحن: كشف الراكد، واتساب، بوسطه، ومصلحة الضرائب.",
    taglineEn: "For wholesalers & online stores: Bosta, analytics & tax.",
    annual: 14900,
    lifetime: 38000,
    metaAr: "لحد فرعين · شبكة محل مفتوحة",
    metaEn: "Up to 2 Branches · Unlimited LAN",
    highlightsAr: [
      "كل Pro + كشف البضاعة الراكدة (+90 يوم)",
      "تقارير المكسب + رسائل واتساب للعملاء بضغطة",
      "ربط مباشر مع بوسطه + حماية دخول إضافية",
      "الفاتورة الإلكترونية (مصلحة الضرائب مصر والسعودية)",
    ],
    highlightsEn: [
      "All Pro + dead-stock alerts (+90 days)",
      "Profit analytics + 1-click WhatsApp campaigns",
      "Direct Bosta shipping sync + 2FA security",
      "Certified E-Invoicing (Egypt ETA & KSA ZATCA)",
    ],
  },
  {
    id: "enterprise",
    nameEn: "Enterprise",
    nameAr: "الفروع الكبيرة",
    taglineAr: "لمحلات ليها أكتر من فرع وعايزة تتابع الشغل من الموبايل والسحابة.",
    taglineEn: "For multi-branch chains with mobile app & encrypted cloud.",
    annual: 24900,
    lifetime: null,
    metaAr: "3 فروع وأكتر · شبكة مفتوحة",
    metaEn: "3+ Branches · Unlimited LAN",
    highlightsAr: [
      "كل Business + تطبيق موبايل تتابع منه محلك وتجرد بيه",
      "نسخة احتياطية سحابية مقفولة ترجعها في أي وقت",
      "تحويلات بضاعة مفتوحة بين كل الفروع",
      "أولوية نقل بياناتك من السيستم القديم أو Excel",
    ],
    highlightsEn: [
      "All Business + Owner & stocktake mobile app",
      "Encrypted cloud sync & instant device recovery",
      "Unlimited inter-branch stock transfers",
      "Priority migration from legacy systems & Excel",
    ],
  },
];

const FAQS = [
  {
    qAr: "هل PartFlow محتاج نت عشان يشتغل في المحل؟",
    aAr: "لأ خالص. البرنامج شغّال على جهازك من غير نت — الكاشير والمخزون والفواتير والطباعة وشبكة المحل شغالين عادي حتى لو النت فاصل.",
    qEn: "Does PartFlow require an internet connection to run my shop?",
    aEn: "Not at all. PartFlow is built Offline-First — POS, stock, invoices, receipt printing, reports, and internal LAN run 100% offline even if the internet goes down completely.",
  },
  {
    qAr: "التجربة المجانية شغالة إزاي؟ ولو اشتركت شغلي بيضيع؟",
    aAr: "بتنزّل نفس البرنامج وتجرّب على بيانات محل جاهزة أو تدخل بضاعتك الحقيقية. ولما تقرر تشتغل عليه بتفعّل النسخة وكل حساباتك وشغلك بيكملوا زي ما هما من غير ما تعيد حاجة.",
    qEn: "How does the free trial work, and do I keep my data when I upgrade?",
    aEn: "You download the official Windows build and test with a pre-loaded sample store or your real inventory. Once you activate your license key, all your data continues seamlessly.",
  },
  {
    qAr: "أنا شغال على السيستم القديم أو Excel — هنقل بضاعتي إزاي؟",
    aAr: "فريقنا بيسحب الأصناف والكميات وحسابات العملاء والموردين من السيستم القديم أو شيتات Excel من غير ما يبوظ حاجة في القديم، وتكمل بيع من غير ما توقف المحل دقيقة.",
    qEn: "I currently use an old system or Excel — how do I migrate my inventory?",
    aEn: "Our onboarding team safely imports your items, balances, customers, and suppliers without touching your old system, so you start selling with zero downtime.",
  },
  {
    qAr: "لو اشتريت النسخة الدائمة (مدى الحياة) فيه تجديد إجباري؟",
    aAr: "لأ، بتدفع مرة واحدة والبرنامج بتاعك على جهازك على طول ومحدش بيقفلهولك. أول سنة دعم وتحديثات معاك، وبعدها التجديد اختياري براحتك.",
    qEn: "Are there mandatory renewal fees on Lifetime licenses?",
    aEn: "No. You pay once and own the license forever. Year 1 updates and support are included, and optional renewal after that never locks your software.",
  },
  {
    qAr: "إيه مواصفات الكمبيوتر والطابعة اللي محتاجها؟",
    aAr: "أي كمبيوتر ويندوز 10 أو 11 (رام 8 جيجا)، وبيشتغل على أي قارئ باركود USB وأي طابعة فواتير 80mm أو ورق عادي A4.",
    qEn: "What PC and hardware specs are required?",
    aEn: "Any Windows 10 or 11 (64-bit, 8GB RAM) PC or laptop, plus any USB barcode scanner and standard 80mm thermal or A4 printer.",
  },
];

const EASE = [0.22, 1, 0.36, 1];

export default function LandingPage() {
  const [lang, setLang] = useState(() => {
    if (
      window.location.pathname.startsWith("/en") ||
      new URLSearchParams(window.location.search).get("lang") === "en"
    ) {
      return "en";
    }
    try {
      return localStorage.getItem("pf_lang") === "en" ? "en" : "ar";
    } catch {
      return "ar";
    }
  });
  const isEn = lang === "en";

  const [preloaderDone, setPreloaderDone] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [billing, setBilling] = useState("lifetime");
  const [dailyInvoices, setDailyInvoices] = useState(30);
  const [stockThousands, setStockThousands] = useState(600);
  const [openFaq, setOpenFaq] = useState(0);
  const [videos, setVideos] = useState([]);
  const [navOverDark, setNavOverDark] = useState(true);

  useEffect(() => {
    document.documentElement.lang = isEn ? "en" : "ar";
    document.documentElement.dir = isEn ? "ltr" : "rtl";
    document.title = isEn
      ? "PartFlow | DarTech — Auto-Parts Operating System"
      : "PartFlow | DarTech — برنامج إدارة محلات قطع غيار السيارات";
    try {
      localStorage.setItem("pf_lang", lang);
    } catch {}
  }, [lang, isEn]);

  const toggleLang = () => {
    const next = isEn ? "ar" : "en";
    setLang(next);
    if (window.location.pathname === "/en" && next === "ar") {
      window.history.replaceState(null, "", "/");
    } else if (window.location.pathname === "/" && next === "en") {
      window.history.replaceState(null, "", "/en");
    }
  };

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

  return (
    <div id="top" className={`min-h-screen bg-white text-[#041430] ${isEn ? "font-latin" : ""}`} dir={isEn ? "ltr" : "rtl"}>
      {/* Metrivo Split-Line Preloader Curtain */}
      <AnimatePresence>
        {!preloaderDone && (
          <motion.div
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.35, ease: EASE } }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#041430] px-6"
          >
            <div className="flex items-center gap-4">
              <img
                src="/brand/dartech-logo.svg"
                alt="DarTech"
                className="h-14 w-auto brightness-0 invert"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
              <span className="h-8 w-px bg-white/25" />
              <span className="font-latin text-2xl font-semibold tracking-tight text-white">PartFlow</span>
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
      <div className="fixed inset-x-0 top-3 z-40 px-3 sm:top-4 sm:px-4">
        <header
          className={`mx-auto flex max-w-[1140px] items-center justify-between rounded-full px-3.5 py-2 transition-all duration-300 sm:px-5 sm:py-2.5 md:px-6 ${
            navOverDark ? "dt-liquid-nav-dark text-white" : "dt-liquid-nav-light text-[#041430]"
          }`}
        >
          <a href="#top" className="flex items-center gap-2 sm:gap-3">
            <img
              src="/brand/dartech-logo.svg"
              alt="DarTech"
              className={`h-[24px] w-auto object-contain transition duration-300 sm:h-[30px] ${
                navOverDark ? "brightness-0 invert" : ""
              }`}
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <span className={`h-3.5 w-px transition sm:h-4 ${navOverDark ? "bg-white/25" : "bg-[#041430]/15"}`} />
            <span className="font-latin text-xs font-semibold tracking-tight sm:text-sm">PartFlow</span>
          </a>

          <nav
            className={`hidden items-center gap-7 text-xs font-medium transition md:flex ${
              navOverDark ? "text-blue-100/85" : "text-[#3d4d66]"
            }`}
          >
            <a href="#board" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              {isEn ? "System" : "البرنامج"}
            </a>
            <a href="#features" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              {isEn ? "Features" : "المميزات"}
            </a>
            <a href="#pricing" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              {isEn ? "Pricing" : "الأسعار"}
            </a>
            <a href="#faq" className={`transition ${navOverDark ? "hover:text-white" : "hover:text-[#041430]"}`}>
              {isEn ? "FAQ" : "الأسئلة"}
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={toggleLang}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition sm:gap-1.5 sm:px-3 ${
                navOverDark
                  ? "border-white/20 bg-white/10 text-blue-100 hover:bg-white/20 hover:text-white"
                  : "border-[#041430]/15 bg-white/60 text-[#041430] hover:bg-white"
              }`}
              aria-label="Switch Language"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isEn ? "عربي" : "EN"}</span>
            </button>
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition sm:px-4 sm:py-2 sm:text-xs ${
                navOverDark
                  ? "bg-white/95 text-[#041430] shadow-[0_6px_20px_rgba(0,0,0,0.22)] hover:bg-[#b4d2ff]"
                  : "bg-[#041430] text-white shadow-[0_6px_18px_rgba(4,20,48,0.18)] hover:bg-[#0a4fd1]"
              }`}
            >
              {isEn ? "Start Free" : "ابدأ مجانًا"}
            </button>
          </div>
        </header>
      </div>

      {/* FULL-BLEED VELVETY MATTE DARTECH MIDNIGHT HERO */}
      <section
        id="hero-section"
        className="dt-velvet-hero relative flex flex-col justify-between overflow-hidden pb-12 pt-24 text-center text-white md:min-h-screen md:pb-16 md:pt-32"
      >
        <div className="mx-auto max-w-[1040px] px-4 sm:px-5">
          <motion.h1
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.06, ease: EASE }}
            className={`mt-2 text-[28px] font-medium leading-[1.18] tracking-[-0.025em] text-white sm:mt-4 sm:text-5xl ${
              isEn ? "md:whitespace-nowrap md:text-[64px]" : "md:text-[72px]"
            }`}
          >
            {isEn ? "Auto parts, under control." : "فلوس محلك، قدام عينك."}
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.12, ease: EASE }}
            className="mx-auto mt-4 max-w-xl text-[13.5px] leading-[1.75] text-slate-300/90 sm:mt-5 sm:text-base sm:leading-relaxed"
          >
            {isEn
              ? "One OS for your entire auto-parts business — expose dead stock, protect every credit pound, and scale offline."
              : "برنامج ويندوز معمول مخصوص لمحلات قطع الغيار — بيطلّعلك فلوسك اللي نايمة في الراكد، يلمّلك كل جنيه في الآجل والشيكات، ويخلّي فروعك شغالة حتى لو مش واقف في المحل."}
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.16, ease: EASE }}
            className="mt-6 flex flex-wrap items-center justify-center gap-2.5 sm:mt-8 sm:gap-3"
          >
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="rounded-xl bg-white px-5 py-3 text-xs font-semibold text-[#041430] shadow-[0_10px_30px_rgba(0,0,0,0.22)] transition hover:bg-[#e8f1ff] sm:px-6"
            >
              {isEn ? "Start Free Trial" : "ابدأ التجربة المجانية"}
            </button>
            <a
              href="#board"
              className="rounded-xl border border-white/20 bg-white/[0.06] px-5 py-3 text-xs font-medium text-white transition hover:bg-white/12 sm:px-6"
            >
              {isEn ? "See Real Screens" : "شوف شاشات البرنامج"}
            </a>
          </motion.div>

          <div className="mt-6 flex flex-col items-center justify-center gap-2 text-[11px] text-slate-300/80 sm:mt-7 sm:flex-row sm:flex-wrap sm:gap-3">
            <div className="flex items-center gap-2">
              <div className={`flex -space-x-2 ${isEn ? "" : "space-x-reverse"}`}>
                {(isEn ? ["A", "M", "K", "S"] : ["أ", "م", "ك", "س"]).map((ch, idx) => (
                  <span
                    key={ch}
                    className="grid h-6 w-6 place-items-center rounded-full border border-[#041430] text-[10px] font-semibold text-[#041430]"
                    style={{ backgroundColor: ["#9bc4ff", "#c5ddff", "#7cb2ff", "#dbeaff"][idx] }}
                  >
                    {ch}
                  </span>
                ))}
              </div>
              <span className="inline-flex items-center gap-1 text-[#9bc4ff] sm:hidden">
                {[0, 1, 2, 3, 4].map((s) => (
                  <Star key={s} className="h-3 w-3 fill-[#9bc4ff] text-[#9bc4ff]" />
                ))}
                <span className="mx-1 font-latin text-slate-200">4.9</span>
              </span>
            </div>
            <span className="px-2">
              {isEn
                ? "Unlimited-time free trial · Ready sample store or your real data"
                : "جرّب ببلاش من غير مدة محددة · ببيانات محل جاهزة أو بياناتك"}
            </span>
            <span className="hidden text-white/25 sm:inline">|</span>
            <span className="hidden items-center gap-1 text-[#9bc4ff] sm:inline-flex">
              {[0, 1, 2, 3, 4].map((s) => (
                <Star key={s} className="h-3 w-3 fill-[#9bc4ff] text-[#9bc4ff]" />
              ))}
              <span className="mx-1 font-latin text-slate-200">4.9</span>
            </span>
          </div>
        </div>

        {/* REAL CURVED FLOWING <textPath> STREAM CENTERPIECE */}
        <MetrivoHeroStream lang={lang} />
      </section>

      {/* SECTIONS 01 TO 06 */}
      <MetrivoSections
        lang={lang}
        onOpenDownload={() => setDownloadOpen(true)}
        onOpenLightbox={(item) => setLightbox(item)}
        dailyInvoices={dailyInvoices}
        setDailyInvoices={setDailyInvoices}
        stockThousands={stockThousands}
        setStockThousands={setStockThousands}
        roi={roi}
        videos={videos}
      />

      {/* SECTION 07 — FULL-BLEED PHOTOGRAPHIC DARK PRICING */}
      <section id="pricing" className="relative scroll-mt-20 overflow-hidden bg-[#041430] px-4 py-20 text-white sm:px-5 md:px-8 md:pb-36 md:pt-36">
        <img
          src="/brand/pricing-backdrop.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-75"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#041430]/70 via-[#041430]/50 to-[#041430]/80" />

        <div className="relative z-10 mx-auto max-w-[1200px]">
          <div className="text-center">
            <SectionPill num="06" label={isEn ? "Pricing & Plans" : "الأسعار والباقات"} dark />
            <h2 className="mt-5 text-3xl font-medium tracking-[-0.03em] text-white sm:text-5xl">
              {isEn ? "Start small. Scale when it sticks." : "خد على قد محلك، وكبّر لما تحتاج."}
            </h2>
            <p className="mx-auto mt-3 max-w-md text-sm text-slate-300/90">
              {isEn
                ? "POS, inventory, encryption, and support on every plan — try it free first."
                : "الكاشير والمخزون وحماية حساباتك والدعم الفني في كل باقة — وجرّب ببلاش الأول."}
            </p>

            <div className="mt-8 flex items-center justify-center">
              <div className="inline-flex rounded-xl bg-white p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => setBilling("lifetime")}
                  className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                    billing === "lifetime" ? "bg-[#041430] text-white" : "text-[#47566c] hover:text-[#041430]"
                  }`}
                >
                  {isEn ? "Lifetime" : "مدى الحياة"}
                </button>
                <button
                  type="button"
                  onClick={() => setBilling("annual")}
                  className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                    billing === "annual" ? "bg-[#041430] text-white" : "text-[#47566c] hover:text-[#041430]"
                  }`}
                >
                  {isEn ? "Annual" : "سنوي"}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => {
              const isPro = Boolean(plan.popular);
              const price = billing === "lifetime" ? plan.lifetime : plan.annual;
              const highlights = isEn ? plan.highlightsEn : plan.highlightsAr;

              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-[26px] p-7 transition duration-300 ${
                    isPro
                      ? "bg-[#b4d2ff] text-[#041430] shadow-[0_28px_64px_rgba(4,20,48,0.45)] lg:-translate-y-2"
                      : "bg-white text-[#041430] shadow-[0_24px_56px_rgba(0,0,0,0.3)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-latin text-sm font-medium text-[#041430]">
                      {plan.nameEn}
                      {!isEn && <span className="font-sans text-xs text-[#526177]"> · {plan.nameAr}</span>}
                    </span>
                    {(isEn ? plan.badgeEn : plan.badgeAr) && (
                      <span className="rounded-full bg-[#041430] px-2.5 py-0.5 text-[10px] font-medium text-white">
                        {isEn ? plan.badgeEn : plan.badgeAr}
                      </span>
                    )}
                  </div>

                  <div className="mt-6">
                    {price ? (
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-latin text-4xl font-medium tracking-[-0.03em] text-[#041430]">
                          {price.toLocaleString("en-US")}
                        </span>
                        <span className="text-xs text-[#526177]">
                          {isEn
                            ? `EGP / ${billing === "lifetime" ? "lifetime" : "year"}`
                            : `ج.م / ${billing === "lifetime" ? "مدى الحياة" : "سنة"}`}
                        </span>
                      </div>
                    ) : (
                      <div className="text-3xl font-medium tracking-[-0.02em] text-[#041430]">
                        {isEn ? "Custom" : "مخصص"}
                      </div>
                    )}
                  </div>

                  <p className={`mt-3 min-h-[38px] text-xs leading-relaxed ${isPro ? "text-[#0b2756]" : "text-[#64748b]"}`}>
                    {isEn ? plan.taglineEn : plan.taglineAr}
                  </p>

                  <button
                    type="button"
                    onClick={() => setDownloadOpen(true)}
                    className={`mt-6 w-full rounded-xl py-2.5 text-xs font-medium transition ${
                      isPro
                        ? "bg-[#041430] text-white hover:bg-[#0a4fd1]"
                        : "border border-[#dce3ee] bg-white text-[#041430] hover:border-[#041430] hover:bg-[#041430] hover:text-white"
                    }`}
                  >
                    {isEn ? `Try ${plan.nameEn} free` : `جرّب ${plan.nameEn} مجانًا`}
                  </button>

                  <div
                    className={`my-6 border-t pt-4 text-[11px] font-medium ${
                      isPro ? "border-[#041430]/15 text-[#063a9e]" : "border-[#e3e8f0] text-[#64748b]"
                    }`}
                  >
                    {isEn ? plan.metaEn : plan.metaAr}
                  </div>

                  <ul className="space-y-2.5 text-xs leading-relaxed">
                    {highlights.map((feat) => (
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
      <section id="faq" className="scroll-mt-20 bg-white px-4 py-16 sm:px-5 md:px-8 md:py-28">
        <div className="mx-auto max-w-[880px]">
          <div className="text-center">
            <SectionPill num="07" label={isEn ? "FAQ" : "أسئلة أصحاب المحلات"} />
            <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-4xl">
              {isEn ? "Quick answers before you start." : "أسئلة بتيجي في بالك قبل ما تبدأ."}
            </h2>
          </div>

          <div className="mt-12 divide-y divide-[#e3e8f0] border-y border-[#e3e8f0]">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.qEn} className="py-5">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    className={`flex w-full items-center justify-between gap-4 ${isEn ? "text-left" : "text-right"}`}
                  >
                    <span className="text-sm font-medium text-[#041430] sm:text-base">
                      {isEn ? item.qEn : item.qAr}
                    </span>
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
                        {isEn ? item.aEn : item.aAr}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          <MetrivoDividerFooter
            lang={lang}
            label={isEn ? "Message our team on WhatsApp" : "كلّمنا على واتساب دلوقتي"}
            href="https://wa.me/201118445625"
          />
        </div>
      </section>

      {/* CLOSING VELVETY CTA BAND */}
      <section className="bg-gradient-to-b from-white via-[#f5f7fb] to-[#0a0a0d] px-4 py-14 sm:px-5 md:px-8 md:py-24">
        <div className="dt-velvet-hero mx-auto max-w-[1140px] overflow-hidden rounded-[26px] px-6 py-10 text-center text-white sm:rounded-[28px] md:p-16">
          <h2 className="mx-auto max-w-4xl text-[26px] font-medium leading-[1.25] tracking-[-0.025em] sm:text-4xl md:whitespace-nowrap md:text-5xl">
            {isEn ? "Try PartFlow in your shop today." : "جرّب PartFlow على جهازك النهارده."}
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-sm text-slate-300/85">
            {isEn
              ? "Get your personal trial code and Windows download link in 60 seconds."
              : "خد كود التجربة ورابط التحميل لويندوز في دقيقة واحدة."}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-xs font-semibold text-[#041430] transition hover:bg-[#b4d2ff]"
            >
              <Download className="h-4 w-4 text-[#0a4fd1]" />
              {isEn ? "Download Free Trial" : "حمّل النسخة التجريبية"}
            </button>
            <a
              href="https://wa.me/201118445625"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-6 py-3 text-xs font-medium text-white transition hover:bg-white/15"
            >
              <MessageCircle className="h-4 w-4 text-emerald-300" />
              {isEn ? "Chat on WhatsApp" : "تواصل واتساب"}
            </a>
          </div>
        </div>
      </section>

      {/* DARTECH OBSIDIAN FOOTER (#0a0a0d) */}
      <footer className="bg-[#0a0a0d] px-5 pb-20 pt-12 text-slate-400 md:px-8 md:py-14">
        <div className="mx-auto flex max-w-[1140px] flex-col items-start justify-between gap-8 border-b border-white/10 pb-10 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-3.5">
              <img
                src="/brand/dartech-logo.svg"
                alt="DarTech"
                className="h-11 w-auto brightness-0 invert"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
              <span className="h-6 w-px bg-white/20" />
              <span className="font-latin text-base font-semibold text-white">PartFlow</span>
            </div>
            <p className="mt-3 max-w-md text-xs leading-relaxed text-slate-400">
              {isEn
                ? "Auto-parts store & multi-branch operating system crafted by DarTech."
                : "برنامج إدارة محلات ومخازن قطع غيار السيارات من دار تيك (DarTech)."}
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
          </div>
        </div>
        <div className="mx-auto mt-6 flex max-w-[1140px] flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            © {new Date().getFullYear()} DarTech. {isEn ? "All rights reserved." : "جميع الحقوق محفوظة."}
          </span>
          <a href="https://dartecheg.com" target="_blank" rel="noreferrer" className="font-latin hover:text-slate-300">
            dartecheg.com
          </a>
        </div>
      </footer>

      {/* Fullscreen Lightbox for Real Product Screenshots */}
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
      <LeadDownloadModal open={downloadOpen} onClose={() => setDownloadOpen(false)} lang={lang} />

      {/* Video-Aware Gemini + Groq Sales Closer AI Assistant */}
      <AiChatWidget onOpenDownload={() => setDownloadOpen(true)} lang={lang} />
    </div>
  );
}
