import React, { useEffect, useMemo, useState } from "react";
import {
  Download,
  PlayCircle,
  Check,
  ShieldCheck,
  Zap,
  CarFront,
  Wallet,
  Network,
  Calculator,
  ChevronDown,
  MessageCircle,
  ArrowLeft,
  ArrowLeftRight,
  Compass,
  Maximize2,
  X,
} from "lucide-react";
import LeadDownloadModal from "../components/LeadDownloadModal.jsx";
import AiChatWidget from "../components/AiChatWidget.jsx";

const PLANS = [
  {
    id: "starter",
    nameEn: "Starter",
    nameAr: "الأساسية",
    tagline: "للمحلات الصغيرة بكاشير واحد اللي عايزة تسيب الدفاتر الورق وتنظم شغلها فورًا",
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
    tagline: "للمحلات المتخصصة: كتالوج السيارات والبدائل والأقساط والشيكات وشبكة الكاشير",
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
    tagline: "لتجار الجملة والمتاجر الأونلاين: بوسطه والتحليلات والواتساب والفاتورة الإلكترونية",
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
    tagline: "لسلاسل الفروع الكبيرة: تطبيق الموبايل والنسخة السحابية و 3+ فروع",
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

const HERO_SCREENS = [
  { id: "pos", label: "نقطة البيع (POS)", src: "/screens/pos.png", caption: "كاشير سريع بالباركود، أسعار جملة وقطاعي، وإغلاق وردية بضغطة F10" },
  { id: "catalog", label: "كتالوج 352 ماركة", src: "/screens/catalog.png", caption: "مستكشف القطع المتوافقة لـ 352 ماركة و 3,058 موديل سيارة مع البدائل" },
  { id: "dashboard", label: "لوحة الأرباح", src: "/screens/dashboard.png", caption: "صافي المبيعات، الأرباح الحقيقية، النواقص، والمخزون الراكد في شاشة واحدة" },
  { id: "inventory", label: "المخزون والفروع", src: "/screens/inventory.png", caption: "متابعة الكميات بالوحدات والرفوف بدون رصيد سالب مع تحويلات الفروع" },
  { id: "dues", label: "المستحقات والأقساط", src: "/screens/dues.png", caption: "أولويات التحصيل، الأقساط، وحافظة الشيكات وكشوف الحساب" },
  { id: "einvoicing", label: "الفاتورة الإلكترونية", src: "/screens/einvoicing.png", caption: "ربط معتمد مع مصلحة الضرائب المصرية ETA وهيئة الزكاة السعودية ZATCA" },
];

const GALLERY_SCREENS = [
  { title: "نقطة البيع والكاشير السريع (POS)", tag: "Starter", src: "/screens/pos.png" },
  { title: "دليل ومستكشف قطع الغيار (352 ماركة)", tag: "Pro ⭐", src: "/screens/catalog.png" },
  { title: "لوحة التحكم والأرباح والمخزون الراكد", tag: "Starter / Business", src: "/screens/dashboard.png" },
  { title: "المخزون والرفوف وتعدد الوحدات", tag: "Starter", src: "/screens/inventory.png" },
  { title: "الفروع والتحويلات المخزنية", tag: "Business / Enterprise", src: "/screens/branches.png" },
  { title: "المستحقات والأقساط وحافظة الشيكات", tag: "Pro ⭐", src: "/screens/dues.png" },
  { title: "نقل البيانات من سهل و Excel (50,000 صف)", tag: "Pro ⭐", src: "/screens/migration.png" },
  { title: "الفاتورة الإلكترونية (ETA مصر / ZATCA)", tag: "Business", src: "/screens/einvoicing.png" },
];

const CAPABILITIES = [
  {
    id: "pos",
    icon: Zap,
    image: "/screens/pos.png",
    title: "نقطة البيع السريعة وإغلاق الوردية",
    summary: "امسح الباركود، اختار طريقة الدفع، واضغط F10 — الإيصال يطبع والمخزون والخزينة يتحدثوا في لحظة.",
    badge: "01 / POINT OF SALE",
    bullets: [
      "دعم كامل للكاش، الفيزا، فودافون كاش، إنستاباي، والبيع الآجل",
      "تعليق أكتر من فاتورة في نفس الوقت وتبديل سلس بين العملاء",
      "إغلاق وردية الكاشير بضغطة واحدة بتقرير واضح للدرج",
      "طباعة حرارية 80mm وفواتير A4 مخصصة بشعار وبيانات محلك",
    ],
    metrics: [
      { label: "متوسط وقت الفاتورة", value: "8 ثواني" },
      { label: "طرق الدفع", value: "5 طرق" },
      { label: "طباعة فورية", value: "80mm / A4" },
    ],
  },
  {
    id: "catalog",
    icon: CarFront,
    image: "/screens/catalog.png",
    title: "كتالوج 352 ماركة وبدائل القطع (Cross-Reference)",
    summary: "اختار نوع العربية والموديل عشان تطلع كل القطع المتوافقة وبدائلها ومكان الرف من أول مرة.",
    badge: "02 / VEHICLE CATALOG",
    bullets: [
      "قاعدة بيانات مدمجة فيها 352 ماركة سيارة، 3,058 موديل، و 425 جيل وسنة",
      "إظهار البدائل المتطابقة المتاحة في المخزن فورًا لو الأصلي خلصان",
      "جراج سيارات العملاء (VIN ورقم اللوحة) لتكرار الطلبات في ثانية",
      "مركز الضمان لمتابعة مدة ضمان كل قطعة مباعة والتحقق منها عند المرتجع",
    ],
    metrics: [
      { label: "ماركات السيارات", value: "352 ماركة" },
      { label: "الموديلات", value: "3,058 موديل" },
      { label: "الأجيال والسنوات", value: "425 جيل" },
    ],
  },
  {
    id: "finance",
    icon: Wallet,
    image: "/screens/dues.png",
    title: "الأقساط والشيكات والمستحقات والمرتبات",
    summary: "تحكّم في كل جنيه ليك وعليك — أقساط، شيكات، كشوف حساب، ومرتبات الموظفين في شاشة واحدة.",
    badge: "03 / FINANCE & DUES",
    bullets: [
      "جدول أقساط تلقائي + حافظة شيكات مع تنبيهات قبل مواعيد الاستحقاق",
      "أولويات تحصيل العملاء المتأخرين وكشوف حساب جاهزة للطباعة أو واتساب",
      "حساب أوتوماتيك لمرتبات الموظفين والعمولات وبونص الموردين",
      "تتبع دقيق لعهدة السائقين وتحصيل الدفع عند الاستلام (COD)",
    ],
    metrics: [
      { label: "تسوية تلقائية", value: "100%" },
      { label: "رصيد مخزون سالب", value: "صفر" },
      { label: "دقة الخزينة", value: "فورية" },
    ],
  },
  {
    id: "migration",
    icon: ArrowLeftRight,
    image: "/screens/migration.png",
    title: "نقل بياناتك من برنامج سهل أو Excel بدون توقف",
    summary: "انقل آلاف الأصناف وأرصدة العملاء والموردين في 3 خطوات آمنة مع مراجعة كل رقم قبل التشغيل.",
    badge: "04 / ZERO-DOWNTIME MIGRATION",
    bullets: [
      "سحب آمن للأصناف والأسعار والمخزون والأرصدة بدون لمس نظامك القديم",
      "مطابقة 4 أرقام رئيسية قبل التشغيل (الأصناف، قيمة المخزون، العملاء، الموردين)",
      "استيراد جماعي لملفات Excel و CSV حتى 50,000 صف في دفعة واحدة",
      "تبدأ تبيع على PartFlow بنفس الباركود والأسعار من أول يوم",
    ],
    metrics: [
      { label: "حد استيراد Excel", value: "50,000 صف" },
      { label: "توقف المحل", value: "0 دقيقة" },
      { label: "تطابق الأرصدة", value: "4 مؤشرات" },
    ],
  },
  {
    id: "scale",
    icon: Network,
    image: "/screens/einvoicing.png",
    mobileImage: "/screens/mobile.png",
    title: "شبكة LAN، بوسطه، الفاتورة الإلكترونية والموبايل",
    summary: "ابدأ بكاشير واحد أوفلاين، وتوسّع لشبكة كاشير وفروع وبوسطه وتطبيق موبايل وقت ما تحب.",
    badge: "05 / SCALE & INTEGRATIONS",
    bullets: [
      "ربط عدة أجهزة كاشير على شبكة المحل الداخلية (LAN) بمزامنة مشفّرة حية",
      "ربط مباشر مع بوسطه (Bosta) لإنشاء الشحنات وتتبعها وتسوية الـ COD",
      "فاتورة إلكترونية معتمدة (ETA مصر و ZATCA السعودية) بطابور أوفلاين تلقائي",
      "تطبيق موبايل Android/iOS للجرد بالباركود ومتابعة الأرباح + نسخة سحابية مشفّرة",
    ],
    metrics: [
      { label: "العمل أوفلاين", value: "Offline-First" },
      { label: "تشفير البيانات", value: "SQLCipher" },
      { label: "الربط الضريبي", value: "ETA & ZATCA" },
    ],
  },
];

const OLD_VS_NEW = [
  ["البحث بنوع العربية والبدائل", "مفيش كتالوج — اعتماد على ذاكرة الصنايعي", "352 ماركة و 3,058 موديل + بدائل القطع + جراج العملاء"],
  ["المخزون والوحدات", "أرصدة بالسالب ومشاكل تكلفة وجرد مستمرة", "صفر رصيد سالب + قطعة/علبة/كرتونة + رفوف وصلاحية"],
  ["تعديل الأسعار", "تعديل صنف صنف بياخد ساعات", "شرائح أسعار + تعديل مئات الأصناف بضغطة واحدة"],
  ["إغلاق الوردية", "جرد يدوي بين الكاش والفيزا والمرتجعات", "تقرير وردية في ثواني (كاش، فيزا، فودافون كاش، إنستاباي)"],
  ["الأقساط والشيكات", "متفرقة في دفاتر ورق وتنسي مواعيدها", "جدول أقساط + حافظة شيكات وتنبيهات استحقاق تلقائية"],
  ["البضاعة الراكدة وإعادة الطلب", "تكتشف النواقص أو البضاعة النايمة بعد شهور", "مساعد المشتريات الذكي + تنبيهات المخزون الراكد (+90 يوم)"],
  ["الأمان والنسخ الاحتياطي", "قاعدة بيانات غير مشفرة — لو الهارد باظ شغلك ضاع", "تشفير كامل لقاعدة البيانات + Audit Log + نسخة سحابية مشفّرة"],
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

export default function LandingPage() {
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [heroView, setHeroView] = useState("pos");
  const [lightbox, setLightbox] = useState(null);
  const [activeCap, setActiveCap] = useState("pos");
  const [billing, setBilling] = useState("lifetime");
  const [dailyInvoices, setDailyInvoices] = useState(25);
  const [stockThousands, setStockThousands] = useState(500);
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

  const currentCap = CAPABILITIES.find((c) => c.id === activeCap) || CAPABILITIES[0];

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-[#0a0a0d]" dir="rtl">
      {/* Architectural Frosted Header matching dartecheg.com */}
      <header className="sticky top-0 z-40 border-b border-[#dce0e7]/90 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between px-5 py-3.5 md:px-8">
          <a href="#top" className="flex items-center gap-3">
            <img
              src="/brand/dartech-logo.svg"
              alt="DarTech"
              className="h-7 w-auto object-contain"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
            <span className="h-5 w-px bg-[#dce0e7]" />
            <div className="leading-tight">
              <div className="font-latin text-sm font-bold tracking-tight text-[#0a0a0d]">PartFlow 11.0</div>
              <div className="text-[10px] font-medium text-[#47566c]">نظام محلات قطع الغيار</div>
            </div>
          </a>

          <nav className="hidden items-center gap-7 text-xs font-semibold text-[#47566c] lg:flex">
            <a href="#capabilities" className="transition hover:text-[#0a4fd1]">قدرات النظام</a>
            <a href="#compare" className="transition hover:text-[#0a4fd1]">الفرق عن نظامك القديم</a>
            <a href="#calculator" className="transition hover:text-[#0a4fd1]">حاسبة التوفير</a>
            <a href="#pricing" className="transition hover:text-[#0a4fd1]">الباقات والأسعار</a>
            <a href="#faq" className="transition hover:text-[#0a4fd1]">الأسئلة الشائعة</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <a
              href="https://wa.me/201118445625"
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1.5 rounded-full border border-[#dce0e7] bg-white px-4 py-2 text-xs font-semibold text-[#101114] transition hover:border-[#0a4fd1]/40 hover:text-[#0a4fd1] sm:inline-flex"
            >
              <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
              <span dir="ltr">01118445625</span>
            </a>
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-2 rounded-full bg-[#0a4fd1] px-5 py-2.5 text-xs font-bold text-white shadow-[0_8px_24px_rgba(10,79,209,0.24)] transition hover:bg-[#063a9e]"
            >
              <Download className="h-3.5 w-3.5" />
              جرّب مجانًا
            </button>
          </div>
        </div>
      </header>

      {/* Editorial Hero Canvas — exact dartecheg.com radial mist */}
      <section id="top" className="dt-hero-canvas relative overflow-hidden border-b border-[#dce0e7]">
        <div className="dt-grid-bg pointer-events-none absolute inset-0 opacity-70" />

        <div className="relative mx-auto max-w-[1280px] px-5 pb-16 pt-12 md:px-8 md:pb-24 md:pt-20">
          <div className="mx-auto max-w-4xl text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#0a4fd1]/20 bg-white/85 px-4 py-1.5 text-[11px] font-bold text-[#063a9e] shadow-sm backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-[#0a4fd1]" />
              الإصدار 11.0 الجديد · PartFlow by DarTech
            </div>

            <h1 className="mt-6 text-3xl font-extrabold leading-[1.2] tracking-[-0.025em] text-[#0a0a0d] sm:text-5xl lg:text-[56px]">
              سيستم بيشتغل <span className="text-[#0a4fd1]">معاك</span>، مش ضدك —
              <br className="hidden sm:inline" /> إدارة كاملة لمحل قطع الغيار
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-sm leading-[1.8] text-[#34445c] sm:text-base">
              كاشير سريع بالباركود، كتالوج <strong>352 ماركة و 3,058 موديل سيارة</strong> مع بدائل القطع، أقساط وشيكات،
              عمل أوفلاين 100% بقاعدة بيانات مشفّرة، ونقل آمن لبياناتك من برنامج سهل أو Excel بدون توقف المحل.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="inline-flex items-center gap-2.5 rounded-full bg-[#0a4fd1] px-7 py-3.5 text-sm font-bold text-white shadow-[0_14px_34px_rgba(10,79,209,0.28)] transition hover:-translate-y-0.5 hover:bg-[#063a9e]"
              >
                <Download className="h-4 w-4" />
                حمّل النسخة التجريبية المجانية (Windows)
              </button>
              <a
                href="#pricing"
                className="inline-flex items-center gap-2 rounded-full border border-[#dce0e7] bg-white px-7 py-3.5 text-sm font-bold text-[#101114] shadow-sm transition hover:border-[#0a4fd1]/40 hover:text-[#063a9e]"
              >
                شوف الباقات (تبدأ من 13.4 ج.م/يوم)
                <ArrowLeft className="h-4 w-4" />
              </a>
            </div>

            {/* Clean Editorial Trust Strip */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-[#47566c]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#0a4fd1]" />
                أوفلاين 100% · Windows 10/11
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-[#0a4fd1]" />
                30 فاتورة مجانية + بيانات جاهزة
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-[#0a4fd1]" />
                ترخيص سنوي أو مدى الحياة بدون اشتراك شهري
              </span>
            </div>
          </div>

          {/* Interactive Live Product Frame with REAL Full-HD PartFlow 11.0 Screenshots */}
          <div className="mx-auto mt-12 max-w-5xl overflow-hidden rounded-[24px] border border-[#dce0e7] bg-white shadow-[0_24px_70px_rgba(6,58,158,0.12)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce0e7] bg-[#f7f8fa] px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                <span className="mr-3 text-xs font-bold text-[#47566c]">
                  لقطات حقيقية من داخل PartFlow 11.0
                </span>
              </div>
              <div className="flex flex-wrap gap-1 rounded-2xl border border-[#dce0e7] bg-white p-1 text-[11px] font-bold">
                {HERO_SCREENS.map((scr) => (
                  <button
                    key={scr.id}
                    type="button"
                    onClick={() => setHeroView(scr.id)}
                    className={`rounded-xl px-3 py-1 transition ${
                      heroView === scr.id ? "bg-[#0a4fd1] text-white shadow-sm" : "text-[#47566c] hover:text-[#0a0a0d]"
                    }`}
                  >
                    {scr.label}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const activeScr = HERO_SCREENS.find((s) => s.id === heroView) || HERO_SCREENS[0];
              return (
                <div key={activeScr.id} className="dt-animate-in bg-[#f7f8fa] p-3 md:p-4">
                  <div className="group relative overflow-hidden rounded-2xl border border-[#dce0e7] bg-white">
                    <img
                      src={activeScr.src}
                      alt={activeScr.label}
                      className="h-auto w-full cursor-zoom-in object-cover transition duration-300 group-hover:scale-[1.01]"
                      onClick={() => setLightbox({ src: activeScr.src, title: activeScr.label })}
                    />
                    <button
                      type="button"
                      onClick={() => setLightbox({ src: activeScr.src, title: activeScr.label })}
                      className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[#0a0a0d]/80 px-3.5 py-1.5 text-[11px] font-bold text-white backdrop-blur transition hover:bg-[#0a4fd1]"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      تكبير الصورة
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-[#47566c]">
                    <span className="font-semibold">{activeScr.caption}</span>
                    <button
                      type="button"
                      onClick={() => setDownloadOpen(true)}
                      className="font-bold text-[#0a4fd1] hover:underline"
                    >
                      جرّب الشاشة دي بنفسك مجانًا ←
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </section>

      {/* DarTech Signature Interactive Capability Showcase (exact pattern from dartecheg.com) */}
      <section id="capabilities" className="bg-white px-5 py-20 md:px-8">
        <div className="mx-auto max-w-[1180px]">
          <div className="mx-auto max-w-2xl text-center">
            <div className="font-latin text-[11px] font-semibold uppercase tracking-[0.14em] text-[#063a9e]">
              CAPABILITIES · قدرات النظام
            </div>
            <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.02em] text-[#0a0a0d] md:text-4xl">
              كل اللي بيتغير في محلك من أول يوم تشغيل
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#47566c]">
              PartFlow مش برنامج حسابات عام متفصّل بالعافية — ده نظام هندسي مصمم مخصوص لطبيعة شغل قطع الغيار.
            </p>
          </div>

          <div className="mt-12 grid items-stretch gap-8 lg:grid-cols-[1fr_1.1fr]">
            {/* Accordion Cards (matching dartecheg.com capability-showcase_cards) */}
            <div className="space-y-2.5">
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                const active = cap.id === activeCap;
                return (
                  <div
                    key={cap.id}
                    className={`rounded-[14px] border transition-all duration-200 ${
                      active
                        ? "border-[#0a4fd1]/40 bg-[#0a4fd1]/[0.035] shadow-[0_4px_16px_rgba(10,79,209,0.06)]"
                        : "border-[#dce0e7] bg-white hover:border-[#0a4fd1]/30"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveCap(cap.id)}
                      className="flex w-full items-center gap-3 px-4 py-4 text-right"
                    >
                      <Icon
                        className={`h-5 w-5 shrink-0 transition ${active ? "text-[#0a4fd1]" : "text-[#8b95a8]"}`}
                      />
                      <span className={`flex-1 text-sm font-bold ${active ? "text-[#063a9e]" : "text-[#0a0a0d]"}`}>
                        {cap.title}
                      </span>
                      <span
                        className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition-transform ${
                          active
                            ? "rotate-180 border-[#0a4fd1]/35 text-[#0a4fd1]"
                            : "border-[#dce0e7] text-[#8b95a8]"
                        }`}
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </span>
                    </button>
                    {active && (
                      <div className="dt-animate-in px-4 pb-4 pr-12 text-xs leading-relaxed text-[#47566c]">
                        <p>{cap.summary}</p>
                        <button
                          type="button"
                          onClick={() => setDownloadOpen(true)}
                          className="mt-3 inline-flex items-center gap-1.5 font-bold text-[#063a9e] hover:underline"
                        >
                          جرّب الميزة دي في النسخة المجانية
                          <ArrowLeft className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Crisp White 24px Visual Showcase Panel with REAL Screenshot */}
            <div className="flex flex-col justify-between rounded-[24px] border border-[#dce0e7] bg-white p-6 shadow-[0_8px_28px_rgba(10,10,13,0.04)] md:p-7">
              <div key={currentCap.id} className="dt-animate-in">
                <div className="font-latin text-[11px] font-bold tracking-[0.12em] text-[#0a4fd1]">
                  {currentCap.badge}
                </div>
                <h3 className="mt-1.5 text-xl font-extrabold text-[#0a0a0d]">{currentCap.title}</h3>

                {currentCap.image && (
                  <div className="relative mt-4 overflow-hidden rounded-2xl border border-[#dce0e7] bg-[#f7f8fa]">
                    <img
                      src={currentCap.image}
                      alt={currentCap.title}
                      className="h-auto w-full cursor-zoom-in object-cover"
                      onClick={() => setLightbox({ src: currentCap.image, title: currentCap.title })}
                    />
                    {currentCap.mobileImage && (
                      <img
                        src={currentCap.mobileImage}
                        alt="تطبيق الموبايل PartFlow"
                        className="absolute bottom-2 left-2 hidden h-36 w-auto rounded-xl border-2 border-[#0a0a0d] bg-white shadow-xl sm:block"
                      />
                    )}
                  </div>
                )}

                <ul className="mt-4 space-y-2 text-xs text-[#34445c]">
                  {currentCap.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2">
                      <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[#0a4fd1]/10 text-[#0a4fd1]">
                        <Check className="h-3 w-3" />
                      </span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-5 grid grid-cols-3 gap-2.5 border-t border-[#dce0e7] pt-4">
                  {currentCap.metrics.map((m) => (
                    <div key={m.label} className="rounded-xl bg-[#f7f8fa] p-2.5 text-center">
                      <div className="text-sm font-extrabold text-[#063a9e]">{m.value}</div>
                      <div className="mt-0.5 text-[10px] text-[#47566c]">{m.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Explainer Videos Strip */}
              {videos.length > 0 && (
                <div className="mt-6 border-t border-[#dce0e7] pt-5">
                  <div className="text-[11px] font-bold text-[#47566c]">فيديوهات شرح سريعة:</div>
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                    {videos.slice(0, 2).map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3 py-2.5 text-xs"
                      >
                        <span className="truncate font-semibold text-[#101114]">{v.titleAr}</span>
                        {v.videoUrl ? (
                          <a
                            href={v.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 font-bold text-[#0a4fd1] hover:underline"
                          >
                            <PlayCircle className="h-4 w-4" />
                            شاهد
                          </a>
                        ) : (
                          <span className="shrink-0 text-[10px] font-semibold text-[#8b95a8]">{v.durationSec}ث</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Real Screens Gallery Section */}
      <section className="border-t border-[#dce0e7] bg-white px-5 py-20 md:px-8">
        <div className="mx-auto max-w-[1280px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="font-latin text-[11px] font-semibold uppercase tracking-[0.14em] text-[#063a9e]">
                PRODUCT GALLERY · شاشات حقيقية من النظام
              </div>
              <h2 className="mt-1.5 text-2xl font-extrabold text-[#0a0a0d] md:text-4xl">
                شوف كل شاشات PartFlow 11.0 قبل ما تحمّله
              </h2>
            </div>
            <p className="text-xs font-medium text-[#47566c]">اضغط على أي صورة للتكبير بالوضوح الكامل</p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {GALLERY_SCREENS.map((item) => (
              <button
                key={item.src}
                type="button"
                onClick={() => setLightbox({ src: item.src, title: item.title })}
                className="group overflow-hidden rounded-2xl border border-[#dce0e7] bg-[#f7f8fa] text-right transition hover:-translate-y-1 hover:border-[#0a4fd1]/45 hover:shadow-[0_14px_34px_rgba(10,79,209,0.1)]"
              >
                <div className="aspect-[16/10] overflow-hidden bg-white">
                  <img
                    src={item.src}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition duration-300 group-hover:scale-105"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 p-3.5">
                  <span className="text-xs font-bold text-[#0a0a0d]">{item.title}</span>
                  <span className="shrink-0 rounded-full bg-[#0a4fd1]/10 px-2 py-0.5 text-[10px] font-bold text-[#063a9e]">
                    {item.tag}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Old System vs PartFlow 11.0 (Exact Catalog p.3 Clean Aesthetic) */}
      <section id="compare" className="border-t border-[#dce0e7] bg-[#f7f8fa] px-5 py-20 md:px-8">
        <div className="mx-auto max-w-[1140px]">
          <div className="mx-auto max-w-2xl text-center">
            <div className="font-latin text-[11px] font-semibold uppercase tracking-[0.14em] text-[#063a9e]">
              SWITCHING FROM AN OLD SYSTEM
            </div>
            <h2 className="mt-2 text-2xl font-extrabold text-[#0a0a0d] md:text-4xl">
              شغال على نظام قديم؟ شوف الفرق الحقيقي من أول أسبوع
            </h2>
          </div>

          <div className="mt-10 overflow-x-auto rounded-[22px] border border-[#dce0e7] bg-white shadow-[0_8px_28px_rgba(10,10,13,0.04)]">
            <table className="w-full min-w-[660px] text-right text-sm">
              <thead className="bg-gradient-to-l from-[#0a4fd1] to-[#063a9e] text-white">
                <tr>
                  <th className="px-6 py-4 font-bold">العملية اليومية</th>
                  <th className="px-6 py-4 font-bold">في النظام القديم</th>
                  <th className="px-6 py-4 font-bold">في PartFlow 11.0</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dce0e7]">
                {OLD_VS_NEW.map(([op, oldText, newText]) => (
                  <tr key={op} className="transition hover:bg-[#edf2fa]/40">
                    <td className="px-6 py-4 font-bold text-[#0a0a0d]">{op}</td>
                    <td className="px-6 py-4 text-[#47566c]">{oldText}</td>
                    <td className="px-6 py-4 font-bold text-[#063a9e]">{newText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Signature DarTech Deep-Blue Glass Band (ROI Calculator + Smart Plan Recommender) */}
      <section id="calculator" className="bg-[#f7f8fa] px-5 py-10 md:px-8">
        <div className="dt-blue-surface mx-auto max-w-[1240px] p-6 text-white md:p-10">
          <div className="relative z-10 grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr]">
            {/* Left on DarTech Blue: ROI Loss Calculator */}
            <div className="space-y-6">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1 text-[11px] font-bold text-blue-100">
                  <Calculator className="h-3.5 w-3.5" />
                  حاسبة التوفير والخسارة لمحلات قطع الغيار
                </div>
                <h2 className="mt-3 text-2xl font-extrabold leading-tight md:text-4xl">
                  احسب محلك بيخسر كام كل شهر من غير سيستم دقيق؟
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#e0eaff]">
                  حرّك المؤشرات حسب حجم شغلك الحقيقي — وشوف PartFlow بيجيب تمنه في كام شهر وبعدها صافي مكسب.
                </p>
              </div>

              <div className="space-y-5 rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur">
                <div>
                  <div className="flex justify-between text-xs font-bold">
                    <span>متوسط عدد الفواتير اليومية</span>
                    <span className="rounded-lg bg-white/15 px-2.5 py-0.5">{dailyInvoices} فاتورة / يوم</span>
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
                    <span className="rounded-lg bg-white/15 px-2.5 py-0.5">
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

                <div className="grid grid-cols-2 gap-3 border-t border-white/15 pt-4">
                  <div>
                    <div className="text-[11px] text-blue-100">التسريب الشهري المتوقع</div>
                    <div className="mt-0.5 text-2xl font-extrabold text-white">
                      {roi.monthlyLoss.toLocaleString("en-US")} ج.م
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-blue-100">استرداد ثمن Pro مدى الحياة</div>
                    <div className="mt-0.5 text-2xl font-extrabold text-emerald-300">
                      في {roi.paybackPro} شهور
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Glossy White Inner DarTech Card: Smart Plan Recommender */}
            <div className="dt-inner-card p-6 text-[#0a0a0d] md:p-8">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0a4fd1]">
                <Compass className="h-4 w-4" />
                <span>مرشّح الباقة الذكي — 4 أسئلة في 15 ثانية</span>
              </div>
              <h3 className="mt-1.5 text-xl font-extrabold">أنهي باقة مناسبة لمحلك بالظبط؟</h3>

              <div className="mt-5 space-y-3.5 text-xs">
                <div>
                  <div className="font-bold text-[#47566c]">1. عدد الفروع عندك:</div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {["1", "2", "3+"].map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setQuizBranches(b)}
                        className={`rounded-xl border py-2 font-bold transition ${
                          quizBranches === b
                            ? "border-[#0a4fd1] bg-[#0a4fd1] text-white"
                            : "border-[#dce0e7] bg-[#f7f8fa] text-[#47566c] hover:bg-white"
                        }`}
                      >
                        {b === "1" ? "فرع واحد" : b === "2" ? "فرعين" : "3+ فروع"}
                      </button>
                    ))}
                  </div>
                </div>

                {[
                  [quizCatalog, setQuizCatalog, "2. محتاج كتالوج 352 ماركة وبدائل القطع أو أقساط وشيكات وضمان؟"],
                  [quizShipping, setQuizShipping, "3. بتشحن مع بوسطه أو محتاج واتساب وفاتورة إلكترونية (ETA)؟"],
                  [quizMobile, setQuizMobile, "4. عايز تطبيق موبايل للجرد بالباركود + نسخة سحابية كاملة؟"],
                ].map(([val, setter, label]) => (
                  <label
                    key={label}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3.5 py-2.5 font-semibold text-[#101114] transition hover:border-[#0a4fd1]/40"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={val}
                      onChange={(e) => setter(e.target.checked)}
                      className="h-4 w-4 accent-[#0a4fd1]"
                    />
                  </label>
                ))}
              </div>

              <div className="mt-5 rounded-2xl border border-[#0a4fd1]/25 bg-[#edf2fa]/70 p-4">
                <div className="text-[11px] font-bold text-[#063a9e]">الباقة الأنسب لشغلك:</div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <div className="text-lg font-extrabold text-[#0a0a0d]">
                    {recommendedPlan.nameEn} — {recommendedPlan.nameAr}
                  </div>
                  <div className="text-sm font-extrabold text-[#0a4fd1]">
                    {recommendedPlan.annual.toLocaleString("en-US")} ج.م/سنة
                  </div>
                </div>
                <p className="mt-1 text-xs text-[#47566c]">{recommendedPlan.tagline}</p>
              </div>

              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0a4fd1] py-3.5 text-sm font-bold text-white shadow-[0_10px_28px_rgba(10,79,209,0.24)] transition hover:bg-[#063a9e]"
              >
                <Download className="h-4 w-4" />
                حمّل النسخة وجرّب باقة {recommendedPlan.nameEn} مجانًا
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Official 2026 Catalog 4-Tier Pricing (Exact Page 11 Look: Crisp White + Obsidian Enterprise) */}
      <section id="pricing" className="bg-[#f7f8fa] px-5 py-20 md:px-8">
        <div className="mx-auto max-w-[1280px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="font-latin text-[11px] font-semibold uppercase tracking-[0.14em] text-[#063a9e]">
                PACKAGES & PRICING — EGYPT 2026
              </div>
              <h2 className="mt-1.5 text-2xl font-extrabold text-[#0a0a0d] md:text-4xl">
                اختار الباقة اللي تناسب محلك — ورقّي في أي وقت
              </h2>
              <p className="mt-2 text-sm text-[#47566c]">
                متاحة كاشتراك سنوي شامل الدعم والتحديثات، أو ترخيص مدى الحياة دفعة واحدة بدون اشتراك شهري إجباري.
              </p>
            </div>

            <div className="inline-flex rounded-full border border-[#dce0e7] bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => setBilling("annual")}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                  billing === "annual" ? "bg-[#0a4fd1] text-white" : "text-[#47566c] hover:text-[#0a0a0d]"
                }`}
              >
                اشتراك سنوي
              </button>
              <button
                type="button"
                onClick={() => setBilling("lifetime")}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                  billing === "lifetime" ? "bg-[#0a0a0d] text-white" : "text-[#47566c] hover:text-[#0a0a0d]"
                }`}
              >
                مدى الحياة — الأوفر
              </button>
            </div>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((plan) => {
              const daily = Math.round((plan.annual / 365) * 10) / 10;
              const save3y = plan.lifetime ? plan.annual * 3 - plan.lifetime : null;
              const isDark = Boolean(plan.dark);
              return (
                <div
                  key={plan.id}
                  className={`relative flex flex-col rounded-[24px] border p-6 transition ${
                    isDark
                      ? "border-[#0a0a0d] bg-[#0a0a0d] text-white shadow-[0_18px_48px_rgba(10,10,13,0.18)]"
                      : plan.popular
                        ? "border-[#0a4fd1] bg-white shadow-[0_18px_48px_rgba(10,79,209,0.12)] ring-2 ring-[#0a4fd1]/15"
                        : "border-[#dce0e7] bg-white shadow-[0_6px_20px_rgba(10,10,13,0.03)]"
                  }`}
                >
                  {plan.badge && (
                    <span className="mb-3 inline-flex w-fit rounded-full bg-[#0a4fd1] px-3 py-1 text-[11px] font-bold text-white">
                      {plan.badge}
                    </span>
                  )}

                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-lg font-extrabold">
                      <span className="font-latin">{plan.nameEn}</span> · {plan.nameAr}
                    </h3>
                  </div>
                  <p className={`mt-1.5 text-xs leading-relaxed ${isDark ? "text-slate-300" : "text-[#47566c]"}`}>
                    {plan.tagline}
                  </p>

                  {/* Price Card */}
                  <div
                    className={`mt-5 rounded-2xl border p-4 ${
                      isDark ? "border-white/15 bg-white/[0.06]" : "border-[#dce0e7] bg-[#f7f8fa]"
                    }`}
                  >
                    {billing === "annual" ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-latin text-3xl font-extrabold">
                            {plan.annual.toLocaleString("en-US")}
                          </span>
                          <span className={`text-xs font-semibold ${isDark ? "text-slate-300" : "text-[#47566c]"}`}>
                            ج.م / سنة
                          </span>
                        </div>
                        <div className={`mt-1 text-xs font-bold ${isDark ? "text-blue-300" : "text-[#0a4fd1]"}`}>
                          {daily} ج.م في اليوم فقط · شامل الدعم والتحديثات
                        </div>
                      </>
                    ) : plan.lifetime ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-latin text-3xl font-extrabold">
                            {plan.lifetime.toLocaleString("en-US")}
                          </span>
                          <span className="text-xs font-semibold text-[#47566c]">ج.م مدى الحياة</span>
                        </div>
                        <div className="mt-1 text-xs font-bold text-emerald-700">
                          توفير {save3y.toLocaleString("en-US")} ج.م في أول 3 سنين وبعدها ملكك للأبد
                        </div>
                        <div className="mt-1 text-[11px] text-[#47566c]">
                          سنة أولى دعم مجانًا · صيانة اختيارية {plan.maint.toLocaleString("en-US")} ج.م/سنة
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-lg font-extrabold text-white">تسعير مخصص حسب الفروع</div>
                        <div className="mt-1 text-xs text-slate-300">
                          أو اشتراك سنوي {plan.annual.toLocaleString("en-US")} ج.م/سنة لـ 3+ فروع
                        </div>
                      </>
                    )}
                  </div>

                  <div
                    className={`mt-3 text-xs font-bold ${isDark ? "text-blue-300" : "text-[#063a9e]"}`}
                  >
                    {plan.meta}
                  </div>

                  <ul className="mt-4 flex-1 space-y-2.5 text-xs">
                    {plan.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <Check
                          className={`mt-0.5 h-4 w-4 shrink-0 ${isDark ? "text-blue-400" : "text-[#0a4fd1]"}`}
                        />
                        <span className={isDark ? "text-slate-200" : "text-[#34445c]"}>{h}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-6 space-y-2">
                    <button
                      type="button"
                      onClick={() => setDownloadOpen(true)}
                      className={`w-full rounded-xl py-2.5 text-xs font-bold transition ${
                        isDark
                          ? "border border-white/20 bg-white/10 text-white hover:bg-white/20"
                          : "border border-[#dce0e7] bg-[#f7f8fa] text-[#0a0a0d] hover:border-[#0a4fd1]/40 hover:bg-[#edf2fa]"
                      }`}
                    >
                      جرّب الباقة مجانًا الأول
                    </button>
                    <a
                      href={`https://wa.me/201118445625?text=${encodeURIComponent(
                        `السلام عليكم — مهتم بباقة ${plan.nameEn} (${billing === "lifetime" ? "مدى الحياة" : "سنوي"}) من PartFlow 11.0`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className={`flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition ${
                        isDark
                          ? "bg-white text-[#0a0a0d] hover:bg-slate-200"
                          : "bg-[#0a4fd1] text-white hover:bg-[#063a9e]"
                      }`}
                    >
                      <MessageCircle className="h-4 w-4" />
                      اطلب الباقة عبر واتساب
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Clean Editorial FAQ */}
      <section id="faq" className="border-t border-[#dce0e7] bg-white px-5 py-20 md:px-8">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <div className="font-latin text-[11px] font-semibold uppercase tracking-[0.14em] text-[#063a9e]">
              FAQ · الأسئلة الشائعة
            </div>
            <h2 className="mt-2 text-2xl font-extrabold text-[#0a0a0d] md:text-4xl">كل إجاباتك بوضوح</h2>
          </div>

          <div className="mt-10 divide-y divide-[#dce0e7] rounded-[22px] border border-[#dce0e7] bg-white">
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
                  <div className="dt-animate-in px-6 pb-5 text-xs leading-[1.85] text-[#47566c]">
                    {item.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Authentic DarTech Dark Obsidian Footer */}
      <footer className="bg-[#0a0a0d] px-5 py-14 text-xs text-[#8b95a8] md:px-8">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-6">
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
            <div className="text-[11px] text-[#8b95a8]">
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

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0a0d]/85 p-4 backdrop-blur-sm"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="relative max-h-[92vh] max-w-6xl overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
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
          </div>
        </div>
      )}

      <LeadDownloadModal open={downloadOpen} onClose={() => setDownloadOpen(false)} />
      <AiChatWidget onOpenDownload={() => setDownloadOpen(true)} />
    </div>
  );
}
