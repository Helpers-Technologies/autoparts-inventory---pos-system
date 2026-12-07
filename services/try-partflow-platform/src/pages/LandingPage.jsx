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
  Truck,
  Smartphone,
  Calculator,
  ChevronDown,
  MessageCircle,
  Sparkles,
  ArrowLeftRight,
  Crown,
} from "lucide-react";
import LeadDownloadModal from "../components/LeadDownloadModal.jsx";
import AiChatWidget from "../components/AiChatWidget.jsx";

const PLANS = [
  {
    id: "starter",
    name: "Starter — الأساسية",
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
    name: "Pro — الاحترافية",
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
    name: "Business — الأعمال",
    badge: "أعلى عائد للنمو",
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
    name: "Enterprise — المؤسسات",
    badge: "للشركات والفروع",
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

const FEATURE_TABS = [
  {
    id: "pos",
    icon: Zap,
    title: "الكاشير السريع (POS)",
    headline: "امسح الباركود، اختار طريقة الدفع، واضغط F10 في ثواني",
    bullets: [
      "دعم كامل للكاش، الفيزا، فودافون كاش، إنستاباي، والبيع الآجل",
      "تعليق أكتر من فاتورة في نفس الوقت وتبديل سلس بين العملاء",
      "إغلاق وردية الكاشير بضغطة واحدة بتقرير واضح للدرج والعجز/الزيادة",
      "طباعة حرارية 80mm وفواتير A4 مخصصة بشعار وبيانات محلك",
    ],
  },
  {
    id: "catalog",
    icon: CarFront,
    title: "كتالوج 352 ماركة والبدائل",
    headline: "طلّع القطعة الصح وبدائلها ومكان الرف من أول مرة",
    bullets: [
      "قاعدة بيانات مدمجة فيها 352 ماركة سيارة، 3,058 موديل، و 425 جيل وسنة",
      "لو الأصلي خلصان، النظام يطلعلك البدائل المتطابقة (Cross-Reference) المتاحة في المخزن فورًا",
      "جراج سيارات العملاء (VIN ورقم اللوحة) لتكرار الطلبات في ثانية",
      "مركز الضمان لمتابعة مدة ضمان كل قطعة مباعة والتحقق منها عند المرتجع",
    ],
  },
  {
    id: "finance",
    icon: Wallet,
    title: "الأقساط والشيكات والمستحقات",
    headline: "اعرف لك كام وعليك كام من غير ولا دفتر ورق",
    bullets: [
      "جدول أقساط تلقائي + حافظة شيكات مع تنبيهات قبل مواعيد الاستحقاق",
      "أولويات تحصيل العملاء المتأخرين وكشوف حساب جاهزة للطباعة أو واتساب",
      "حساب أوتوماتيك لمرتبات الموظفين والعمولات وبونص الموردين",
      "تتبع دقيق لعهدة السائقين وتحصيل الدفع عند الاستلام (COD)",
    ],
  },
  {
    id: "migration",
    icon: ArrowLeftRight,
    title: "نقل بياناتك من سهل بدون توقف",
    headline: "انقل آلاف الأصناف والأرصدة في 3 خطوات آمنة 100%",
    bullets: [
      "سحب آمن للأصناف والأسعار والمخزون وأرصدة العملاء والموردين بدون لمس نظامك القديم",
      "مراجعة وتطابق 4 أرقام رئيسية (عدد الأصناف، قيمة المخزون، أرصدة العملاء، أرصدة الموردين)",
      "استيراد جماعي لملفات Excel و CSV حتى 50,000 صف في دفعة واحدة",
      "تبدأ تبيع على PartFlow بنفس الباركود والأسعار من أول يوم",
    ],
  },
  {
    id: "scale",
    icon: Network,
    title: "شبكة LAN وبوسطه والموبايل",
    headline: "ابدأ بكاشير واحد وكبّر لفروع وموبايل وسحابة وقت ما تحتاج",
    bullets: [
      "ربط عدة أجهزة كاشير على شبكة المحل الداخلية (LAN) بمزامنة مشفّرة حية",
      "ربط مباشر مع بوسطه (Bosta) لإنشاء الشحنات وتتبعها وتسوية الـ COD",
      "فاتورة إلكترونية معتمدة (ETA مصر و ZATCA السعودية) بطابور أوفلاين تلقائي",
      "تطبيق موبايل Android/iOS للجرد بالباركود ومتابعة أرباح المحل لايف + نسخة سحابية مشفّرة",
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
  const [activeTab, setActiveTab] = useState("pos");
  const [billing, setBilling] = useState("lifetime");
  const [dailyInvoices, setDailyInvoices] = useState(25);
  const [stockThousands, setStockThousands] = useState(500);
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
      paybackPro: Math.max(1, Math.ceil(21900 / Math.max(500, loss))),
    };
  }, [dailyInvoices, stockThousands]);

  const activeFeature = FEATURE_TABS.find((t) => t.id === activeTab) || FEATURE_TABS[0];

  return (
    <div className="min-h-screen bg-[#040b16] text-white" dir="rtl">
      {/* Sticky Navbar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#040b16]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 md:px-8">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400 text-lg font-black text-slate-950 shadow-lg">
              P
            </div>
            <div>
              <div className="text-base font-black tracking-tight">PartFlow 11.0</div>
              <div className="text-[11px] font-semibold text-cyan-300">By DarTech · دار تيك</div>
            </div>
          </div>

          <nav className="hidden items-center gap-6 text-xs font-bold text-slate-300 md:flex">
            <a href="#features" className="hover:text-white">المميزات</a>
            <a href="#compare" className="hover:text-white">الفرق عن نظامك القديم</a>
            <a href="#pricing" className="hover:text-white">الباقات والأسعار</a>
            <a href="#roi" className="hover:text-white">حاسبة التوفير</a>
            <a href="#faq" className="hover:text-white">الأسئلة الشائعة</a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href="https://wa.me/201118445625"
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 sm:inline-flex"
            >
              <MessageCircle className="h-4 w-4" />
              01118445625
            </a>
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-blue-600 to-cyan-500 px-4 py-2 text-xs font-black text-white shadow-lg transition hover:brightness-110"
            >
              <Download className="h-4 w-4" />
              جرّبه مجانًا الآن
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden px-4 pb-20 pt-14 md:px-8 md:pt-20">
        <div className="pointer-events-none absolute -top-24 right-1/4 h-[420px] w-[420px] rounded-full bg-blue-600/20 blur-[140px]" />
        <div className="pointer-events-none absolute bottom-0 left-1/4 h-[360px] w-[360px] rounded-full bg-cyan-500/15 blur-[140px]" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3.5 py-1.5 text-xs font-extrabold text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              الإصدار 11.0 الجديد — مصمم خصيصًا لمحلات قطع غيار السيارات في مصر والخليج
            </div>
            <h1 className="mt-5 text-3xl font-black leading-[1.25] md:text-5xl">
              سيستم بيشتغل <span className="bg-gradient-to-l from-cyan-300 to-blue-400 bg-clip-text text-transparent">معاك</span>، مش ضدك —
              تحكّم في كل جنيه وكل قطعة في محلك
            </h1>
            <p className="mt-5 text-sm leading-relaxed text-slate-300 md:text-base">
              كاشير سريع بالباركود، كتالوج <strong>352 ماركة و 3,058 موديل سيارة</strong> مع بدائل القطع، أقساط وشيكات،
              شبكة كاشير أوفلاين 100%، ونقل بياناتك من نظامك القديم (مثل سهل أو Excel) بدون ما محلك يقف دقيقة واحدة.
            </p>

            <div className="mt-7 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-400 to-cyan-400 px-6 py-4 text-sm font-black text-slate-950 shadow-[0_18px_50px_rgba(34,211,238,0.28)] transition hover:scale-[1.02]"
              >
                <Download className="h-5 w-5" />
                حمّل النسخة التجريبية مجانًا (Windows)
              </button>
              <a
                href="#pricing"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.05] px-6 py-4 text-sm font-extrabold text-white transition hover:bg-white/10"
              >
                <Crown className="h-4 w-4 text-amber-300" />
                شوف الباقات (تبدأ من 13.4 ج.م/يوم)
              </a>
            </div>

            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-white/10 pt-6 text-center sm:text-right">
              <div>
                <div className="text-2xl font-black text-cyan-300">352+</div>
                <div className="text-xs text-slate-400">ماركة سيارة في الكتالوج</div>
              </div>
              <div>
                <div className="text-2xl font-black text-emerald-300">100%</div>
                <div className="text-xs text-slate-400">شغال أوفلاين بقاعدة مشفّرة</div>
              </div>
              <div>
                <div className="text-2xl font-black text-amber-300">30+5</div>
                <div className="text-xs text-slate-400">فاتورة تجربة مجانية + بيانات جاهزة</div>
              </div>
            </div>
          </div>

          {/* Interactive Animated Preview Card */}
          <div className="animate-float-slow relative rounded-3xl border border-white/15 bg-gradient-to-b from-[#0b1c36] to-[#061020] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <div className="text-xs font-bold text-cyan-300">معاينة حية — سنتر النور لقطع الغيار</div>
                <div className="text-lg font-black">لوحة تحكم PartFlow 11.0</div>
              </div>
              <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-bold text-emerald-300">
                Offline-First · مشفّر
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] text-slate-400">صافي مبيعات اليوم</div>
                <div className="mt-1 text-2xl font-black text-emerald-300">18,450 ج.م</div>
                <div className="mt-1 text-[10px] text-emerald-400">▲ +24% عن أمس · وردية #1 مفتوحة</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] text-slate-400">قيمة مخزون راكد (+90 يوم)</div>
                <div className="mt-1 text-2xl font-black text-amber-300">42,800 ج.م</div>
                <div className="mt-1 text-[10px] text-amber-200">14 صنف محتاجين عروض تصفية</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] text-slate-400">مستحقات وأقساط متأخرة</div>
                <div className="mt-1 text-xl font-black text-rose-300">17,250 ج.م</div>
                <div className="mt-1 text-[10px] text-slate-300">تذكير واتساب بضغطة زر</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="text-[11px] text-slate-400">مطابقة نيسان صني N17</div>
                <div className="mt-1 text-xl font-black text-cyan-300">14 قطعة + 4 بدائل</div>
                <div className="mt-1 text-[10px] text-slate-300">موجودة على رف B-01 و A-01</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-xs font-black text-white transition hover:bg-blue-500"
            >
              <PlayCircle className="h-4 w-4" />
              جرّب نفس الشاشات دي على جهازك مجانًا في دقيقتين
            </button>
          </div>
        </div>
      </section>

      {/* Interactive Feature Showcase */}
      <section id="features" className="border-t border-white/10 bg-[#061021] px-4 py-20 md:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="text-center">
            <h2 className="text-2xl font-black md:text-4xl">كل اللي محل قطع الغيار محتاجه من أول يوم</h2>
            <p className="mt-2 text-sm text-slate-400">اختار أي قسم عشان تشوف إزاي PartFlow 11.0 بيريحك ويزوّد مكسبك</p>
          </div>

          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {FEATURE_TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold transition ${
                    activeTab === t.id
                      ? "bg-blue-600 text-white shadow-lg"
                      : "border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {t.title}
                </button>
              );
            })}
          </div>

          <div className="mt-8 grid items-center gap-8 rounded-3xl border border-white/10 bg-[#091830] p-6 md:grid-cols-2 md:p-10">
            <div>
              <div className="text-xs font-bold text-cyan-300">{activeFeature.title}</div>
              <h3 className="mt-2 text-2xl font-black">{activeFeature.headline}</h3>
              <ul className="mt-5 space-y-3 text-sm text-slate-200">
                {activeFeature.bullets.map((b) => (
                  <li key={b} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-xs font-black text-slate-950 hover:bg-emerald-400"
              >
                <Download className="h-4 w-4" />
                جرّب الميزة دي مجانًا الآن
              </button>
            </div>

            {/* Videos Library Preview */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-400">فيديوهات شرح عملية من داخل السيستم:</div>
              {(videos.length > 0 ? videos.slice(0, 4) : []).map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4"
                >
                  <div>
                    <div className="text-sm font-extrabold text-white">{v.titleAr}</div>
                    <div className="mt-0.5 text-xs text-slate-400">{v.descriptionAr}</div>
                  </div>
                  {v.videoUrl ? (
                    <a
                      href={v.videoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-black text-slate-950 hover:bg-cyan-400"
                    >
                      <PlayCircle className="h-4 w-4" />
                      شاهد
                    </a>
                  ) : (
                    <span className="shrink-0 rounded-xl bg-white/10 px-3 py-1.5 text-[11px] font-bold text-slate-300">
                      {v.durationSec} ثانية
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Old System vs PartFlow 11.0 */}
      <section id="compare" className="border-t border-white/10 px-4 py-20 md:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <h2 className="text-2xl font-black md:text-4xl">شغال على سيستم قديم؟ شوف الفرق الحقيقي من أول أسبوع</h2>
          </div>
          <div className="mt-8 overflow-x-auto rounded-3xl border border-white/10 bg-[#081529]">
            <table className="w-full min-w-[640px] text-right text-sm">
              <thead className="bg-blue-700/80 text-white">
                <tr>
                  <th className="px-5 py-4 font-black">العملية اليومية</th>
                  <th className="px-5 py-4 font-black">في السيستم القديم</th>
                  <th className="px-5 py-4 font-black">في PartFlow 11.0</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {OLD_VS_NEW.map(([op, oldText, newText]) => (
                  <tr key={op} className="hover:bg-white/[0.03]">
                    <td className="px-5 py-3.5 font-extrabold text-cyan-300">{op}</td>
                    <td className="px-5 py-3.5 text-slate-400">{oldText}</td>
                    <td className="px-5 py-3.5 font-bold text-emerald-300">{newText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ROI Loss Calculator */}
      <section id="roi" className="border-t border-white/10 bg-[#061021] px-4 py-20 md:px-8">
        <div className="mx-auto grid max-w-6xl items-center gap-8 rounded-3xl border border-cyan-500/25 bg-gradient-to-l from-[#0a1d3a] to-[#071427] p-6 md:grid-cols-2 md:p-10">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/15 px-3 py-1 text-xs font-extrabold text-amber-300">
              <Calculator className="h-4 w-4" />
              حاسبة التوفير والخسارة لتجار قطع الغيار
            </div>
            <h2 className="text-2xl font-black md:text-3xl">احسب محلك بيخسر كام شهريًا من غير سيستم دقيق؟</h2>
            <div>
              <div className="flex justify-between text-xs font-bold">
                <span>متوسط الفواتير اليومية</span>
                <span className="text-cyan-300">{dailyInvoices} فاتورة / يوم</span>
              </div>
              <input
                type="range"
                min={5}
                max={150}
                step={5}
                value={dailyInvoices}
                onChange={(e) => setDailyInvoices(Number(e.target.value))}
                className="mt-2 w-full accent-cyan-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs font-bold">
                <span>قيمة البضاعة التقريبية في المخزن</span>
                <span className="text-cyan-300">{stockThousands.toLocaleString("en-US")} ألف ج.م</span>
              </div>
              <input
                type="range"
                min={100}
                max={3000}
                step={50}
                value={stockThousands}
                onChange={(e) => setStockThousands(Number(e.target.value))}
                className="mt-2 w-full accent-cyan-400"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#040b16]/80 p-6 text-center">
            <div className="text-xs font-bold text-slate-400">التسريب الشهري المتوقع (عجز + نسيان آجل + بضاعة راكدة)</div>
            <div className="mt-2 text-4xl font-black text-amber-300">
              {roi.monthlyLoss.toLocaleString("en-US")} ج.م / شهر
            </div>
            <div className="mt-2 text-sm text-slate-300">
              يعني <strong className="text-white">{roi.yearlyLoss.toLocaleString("en-US")} ج.م سنويًا</strong>!
              باقة Pro مدى الحياة بتجيب تمنها في <strong className="text-emerald-300">{roi.paybackPro} شهور فقط</strong> وبعدها صافي مكسب للأبد.
            </div>
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="mt-5 w-full rounded-xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950 hover:bg-emerald-400"
            >
              وقف التسريب وحمّل التجربة المجانية الآن
            </button>
          </div>
        </div>
      </section>

      {/* Official 2026 Pricing Section */}
      <section id="pricing" className="border-t border-white/10 px-4 py-20 md:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-black md:text-4xl">باقات وأسعار PartFlow 11.0 (مصر — 2026)</h2>
              <p className="mt-2 text-sm text-slate-400">
                اختر اشتراك سنوي بأقل بداية أو ترخيص مدى الحياة دفعة واحدة بدون اشتراك شهري إجباري
              </p>
            </div>

            <div className="inline-flex rounded-2xl border border-white/10 bg-white/[0.05] p-1">
              <button
                type="button"
                onClick={() => setBilling("annual")}
                className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  billing === "annual" ? "bg-blue-600 text-white" : "text-slate-300"
                }`}
              >
                اشتراك سنوي
              </button>
              <button
                type="button"
                onClick={() => setBilling("lifetime")}
                className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  billing === "lifetime" ? "bg-emerald-500 text-slate-950" : "text-slate-300"
                }`}
              >
                مدى الحياة — الأوفر 🔥
              </button>
            </div>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((plan) => {
              const daily = Math.round((plan.annual / 365) * 10) / 10;
              const save3y = plan.lifetime ? plan.annual * 3 - plan.lifetime : null;
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-3xl border p-6 ${
                    plan.popular
                      ? "border-blue-500 bg-gradient-to-b from-blue-950/60 to-[#081529] shadow-[0_20px_60px_rgba(37,99,235,0.25)]"
                      : "border-white/10 bg-[#081529]"
                  }`}
                >
                  {plan.badge && (
                    <span className="mb-3 inline-flex w-fit rounded-full bg-blue-500/20 px-3 py-1 text-[11px] font-black text-cyan-300">
                      {plan.badge}
                    </span>
                  )}
                  <h3 className="text-lg font-black">{plan.name}</h3>
                  <p className="mt-1 text-xs text-slate-400">{plan.tagline}</p>

                  <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                    {billing === "annual" ? (
                      <>
                        <div className="text-3xl font-black text-white">
                          {plan.annual.toLocaleString("en-US")}{" "}
                          <span className="text-xs font-bold text-slate-400">ج.م / سنة</span>
                        </div>
                        <div className="mt-1 text-xs font-bold text-emerald-400">
                          {daily} ج.م/يوم فقط · شامل الدعم والتحديثات
                        </div>
                      </>
                    ) : plan.lifetime ? (
                      <>
                        <div className="text-3xl font-black text-white">
                          {plan.lifetime.toLocaleString("en-US")}{" "}
                          <span className="text-xs font-bold text-slate-400">ج.م مدى الحياة</span>
                        </div>
                        <div className="mt-1 text-xs font-bold text-emerald-400">
                          توفير {save3y.toLocaleString("en-US")} ج.م في أول 3 سنين وبعدها ببلاش!
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          سنة أولى دعم مجانًا · صيانة اختيارية {plan.maint.toLocaleString("en-US")} ج.م/سنة
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-xl font-black text-amber-300">مخصص حسب عدد الفروع</div>
                        <div className="mt-1 text-xs text-slate-300">
                          أو سنوي {plan.annual.toLocaleString("en-US")} ج.م/سنة لـ 3+ فروع
                        </div>
                      </>
                    )}
                  </div>

                  <div className="mt-3 text-xs font-bold text-cyan-300">{plan.meta}</div>

                  <ul className="mt-4 flex-1 space-y-2.5 text-xs text-slate-200">
                    {plan.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-6 space-y-2">
                    <button
                      type="button"
                      onClick={() => setDownloadOpen(true)}
                      className="w-full rounded-xl bg-white/10 py-2.5 text-xs font-extrabold text-white hover:bg-white/20"
                    >
                      جرّب الباقة مجانًا الأول
                    </button>
                    <a
                      href={`https://wa.me/201118445625?text=${encodeURIComponent(
                        `السلام عليكم — مهتم بباقة ${plan.name} (${billing === "lifetime" ? "مدى الحياة" : "سنوي"}) من PartFlow 11.0`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-black text-white hover:bg-emerald-500"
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

      {/* FAQ */}
      <section id="faq" className="border-t border-white/10 bg-[#061021] px-4 py-20 md:px-8">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-center text-2xl font-black md:text-4xl">الأسئلة الشائعة</h2>
          <div className="mt-8 space-y-3">
            {FAQS.map((item, i) => (
              <div key={item.q} className="overflow-hidden rounded-2xl border border-white/10 bg-[#091830]">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === i ? -1 : i)}
                  className="flex w-full items-center justify-between px-5 py-4 text-right text-sm font-extrabold"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`h-4 w-4 transition ${openFaq === i ? "rotate-180 text-cyan-300" : ""}`} />
                </button>
                {openFaq === i && (
                  <div className="border-t border-white/10 px-5 py-4 text-xs leading-relaxed text-slate-300">
                    {item.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#030812] px-4 py-12 text-xs text-slate-400 md:px-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-black text-white">PartFlow 11.0 by DarTech (دار تيك)</div>
            <div className="mt-1">Software that works with you, not against you.</div>
          </div>
          <div className="flex flex-wrap gap-5 font-bold text-slate-300">
            <a href="https://dartecheg.com" target="_blank" rel="noreferrer" className="hover:text-white">dartecheg.com</a>
            <a href="https://wa.me/201118445625" target="_blank" rel="noreferrer" className="hover:text-emerald-400">واتساب: 01118445625</a>
            <a href="mailto:sale@dartecheg.com" className="hover:text-white">sale@dartecheg.com</a>
            <span>@dartechegy</span>
          </div>
        </div>
      </footer>

      <LeadDownloadModal open={downloadOpen} onClose={() => setDownloadOpen(false)} />
      <AiChatWidget onOpenDownload={() => setDownloadOpen(true)} />
    </div>
  );
}
