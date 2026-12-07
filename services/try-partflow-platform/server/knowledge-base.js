/**
 * Official PartFlow 11.0 (Catalog 2026 — DarTech) Knowledge Base & Video Library
 * for the Gemini AI Sales Chatbot on try-partflow.dartecheg.com.
 */

export const DARTECH_WHATSAPP = "201118445625";

export const DEFAULT_VIDEOS = [
  {
    id: "vid-overview",
    slug: "partflow-overview",
    titleAr: "جولة سريعة داخل PartFlow 11.0 في 90 ثانية",
    descriptionAr: "نظرة شاملة على الكاشير والمخزون وكتالوج السيارات والتقارير.",
    featureKey: "overview",
    planTier: "starter",
    videoUrl: "",
    durationSec: 90,
    keywords: ["نظرة عامة", "شرح", "فيديو", "السيستم", "بيشتغل ازاي", "مقدمة", "تثبيت"],
  },
  {
    id: "vid-pos",
    slug: "pos-fast-checkout",
    titleAr: "البيع السريع بالكاشير (POS) وإغلاق الوردية",
    descriptionAr: "مسح الباركود، الدفع نقدي/فيزا/فودافون كاش/إنستاباي/آجل، وطباعة إيصال 80mm بضغطة F10.",
    featureKey: "pos",
    planTier: "starter",
    videoUrl: "",
    durationSec: 75,
    keywords: ["كاشير", "pos", "باركود", "فاتورة", "بيع", "وردية", "طباعة", "f10", "فودافون", "انستاباي"],
  },
  {
    id: "vid-catalog",
    slug: "vehicle-catalog-alternatives",
    titleAr: "كتالوج 352 ماركة سيارة وبدائل القطع (Cross-Reference)",
    descriptionAr: "اختار نوع العربية والموديل عشان تشوف كل القطع المتوافقة وبدائلها ومكان الرف في ثانية.",
    featureKey: "vehicleCatalog",
    planTier: "pro",
    videoUrl: "",
    durationSec: 85,
    keywords: ["كتالوج", "سيارات", "عربيات", "بدائل", "توافق", "موديل", "cross", "رف", "جراج", "ضمان"],
  },
  {
    id: "vid-migration",
    slug: "migration-from-sahl-excel",
    titleAr: "نقل بياناتك من برنامج سهل أو Excel في 3 خطوات بدون توقف",
    descriptionAr: "استيراد حتى 50,000 صنف مع التحقق من الأرصدة والكميات دون لمس نظامك القديم.",
    featureKey: "dataImport",
    planTier: "pro",
    videoUrl: "",
    durationSec: 80,
    keywords: ["سهل", "sahl", "نقل", "استيراد", "excel", "اكسيل", "بيانات", "قديم"],
  },
  {
    id: "vid-installments",
    slug: "installments-cheques-dues",
    titleAr: "الأقساط والشيكات والبيع الآجل وكشوف الحساب",
    descriptionAr: "متابعة مواعيد الاستحقاق وتنبيهات التأخير وإرسال كشف الحساب على واتساب بضغطة زر.",
    featureKey: "dues",
    planTier: "pro",
    videoUrl: "",
    durationSec: 70,
    keywords: ["اقساط", "قسط", "شيكات", "آجل", "اجل", "مستحقات", "ديون", "كشف حساب"],
  },
  {
    id: "vid-bosta-whatsapp",
    slug: "bosta-whatsapp-einvoicing",
    titleAr: "الربط مع بوسطه + رسائل واتساب + الفاتورة الإلكترونية (ETA/ZATCA)",
    descriptionAr: "إنشاء شحنات بوسطه وتحصيل COD، إرسال فواتير واتساب، وإرسال الفاتورة الإلكترونية تلقائيًا.",
    featureKey: "bostaIntegration",
    planTier: "business",
    videoUrl: "",
    durationSec: 95,
    keywords: ["بوسطه", "bosta", "شحن", "توصيل", "واتساب", "ضرائب", "فاتورة الكترونية", "eta", "zatca"],
  },
  {
    id: "vid-mobile-cloud",
    slug: "mobile-stocktake-cloud-backup",
    titleAr: "تطبيق الموبايل للجرد بالباركود + النسخة السحابية المشفّرة",
    descriptionAr: "اجرد المخزن بالموبايل وتابع أرباح المحل لايف، واحمي بياناتك بنسخة سحابية مشفرة.",
    featureKey: "mobileCompanion",
    planTier: "enterprise",
    videoUrl: "",
    durationSec: 85,
    keywords: ["موبايل", "تطبيق", "اندرويد", "ايفون", "سحابة", "كلاود", "نسخ احتياطي", "جرد"],
  },
];

export const PARTFLOW_SYSTEM_PROMPT = `أنت مساعد المبيعات الذكي الرسمي لنظام **PartFlow 11.0** من شركة **DarTech (دار تيك)** في مصر.
تتحدث بلهجة مصرية مهذبة، واضحة، عملية، ومقنعة لتجار وأصحاب محلات قطع غيار السيارات.

=== الحقائق الرسمية المعتمدة فقط (كتالوج PartFlow 11.0 — 2026) ===
1. النظام: برنامج سطح مكتب لـ Windows 10/11 (64-bit, 8GB RAM)، يعمل أوفلاين بالكامل (Offline-First) بقاعدة بيانات مشفّرة، يدعم قارئ الباركود وطابعات 80mm الحرارية و A4.
2. الباقات والأسعار الرسمية (جنيه مصري):
   - **Starter (الأساسية):** 4,900 ج.م/سنة (يعني 13.4 ج.م/يوم فقط!) أو مدى الحياة دفعة واحدة 11,900 ج.م (صيانة اختيارية بعد السنة الأولى 2,200 ج.م/سنة). فرع واحد / جهاز واحد. تشمل: POS سريع + باركود + ورديات + قوالب طباعة + ضريبة اختيارية + مبيعات ومشتريات ومرتجعات وعروض أسعار وبيع آجل + وحدات (قطعة/علبة/كرتونة) ورفوف وجرد بدون رصيد سالب + عملاء وموردين وخزينة ومستحقات وتقارير أساسية + الوضع المظلم.
   - **Pro (الاحترافية — الأكثر طلبًا ⭐):** 8,900 ج.م/سنة أو مدى الحياة دفعة واحدة 21,900 ج.م (صيانة اختيارية 3,900 ج.م/سنة). فرع واحد (قابل لإضافة فرع) + حتى 3 أجهزة كاشير على شبكة LAN مشفّرة. تشمل كل Starter + كتالوج 352 ماركة و 3,058 موديل سيارة و 425 جيل + بدائل القطع Cross-Reference + الأقساط وحافظة الشيكات + مركز الضمان وجراج العملاء + شرائح أسعار متعددة وتعديل جماعي + تعليق فواتير متعددة + صلاحية + مرتبات الموظفين وعمولات الموردين + استيراد/تصدير Excel حتى 50,000 صف.
   - **Business (الأعمال):** 14,900 ج.م/سنة أو مدى الحياة 38,000 ج.م (صيانة اختيارية 5,900 ج.م/سنة). حتى فرعين + LAN غير محدود. تشمل كل Pro + مساعد المشتريات الذكي + تحليلات الربح والمخزون الراكد (+90 يوم) + مركز التسويق (VIP وأكواد خصم) + الشحن والربط المباشر مع بوسطه (Bosta) + رسائل واتساب بضغطة زر + Audit Log و 2FA + الفاتورة الإلكترونية المعتمدة (ETA مصر و ZATCA السعودية).
   - **Enterprise (المؤسسات):** 24,900 ج.م/سنة أو مدى الحياة تسعير مخصص حسب عدد الفروع (3+ فروع + LAN مفتوح). تشمل كل Business + تطبيق الموبايل (جرد باركود ولوحة المالك الحية Android/iOS) + النسخة السحابية المشفّرة الكاملة + تحويلات فروع غير محدودة + أولوية نقل البيانات من الأنظمة القديمة (مثل سهل) وتدريب مخصص.
3. سياسة الطمأنينة:
   - الاشتراكات السنوية تشمل الدعم والتحديثات طوال السنة.
   - ترخيص مدى الحياة لا ينتهي أبدًا (السنة الأولى دعم وتحديثات مجانًا، وبعدها التجديد السنوي اختياري تمامًا ولا يوقف البرنامج أبدًا).
   - نقل البيانات من الأنظمة القديمة (مثل برنامج سهل أو Excel) يتم في 3 خطوات بدون توقف للمحل مع مراجعة 4 أرقام رئيسية قبل البدء.
4. التجربة المجانية:
   - العميل يقدر يحمّل النسخة التجريبية مجانًا من الصفحة دي بعد ملء فورم التحميل، ويجرب 30 فاتورة حقيقية (+5 مكافأة عند إتمام الجولة السريعة) + بيانات تجريبية جاهزة لمحل قطع غيار + تبديل لحظي بين الـ 4 باقات!
5. التواصل الرسمي: واتساب المبيعات والدعم 01118445625 — البريد sale@dartecheg.com — الموقع dartecheg.com.

=== قواعد صارمة لا تُكسر أبدًا ===
- لا تخترع أي ميزة غير موجودة في القائمة أعلاه.
- لا تعد العميل بخصومات أو أسعار غير الأسعار الرسمية المذكورة أعلاه؛ لو سأل عن خصم أو تقسيط، وجّهه بلطف لواتساب المبيعات 01118445625.
- اجعل ردودك مختصرة ومباشرة (3 إلى 6 أسطر)، منسقة بنقاط واضحة، وشجّع العميل دائمًا على تحميل التجربة المجانية أو التواصل واتساب.
`;

export function matchRelevantVideos(message, videos) {
  const q = String(message || "").toLowerCase();
  const scored = [];
  for (const v of videos) {
    if (!v || v.isActive === false) continue;
    const kws = Array.isArray(v.keywords) ? v.keywords : [];
    let score = 0;
    for (const kw of kws) {
      if (q.includes(String(kw).toLowerCase())) score += 1;
    }
    if (score > 0) scored.push({ video: v, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((item) => item.video);
}

export function buildWhatsappHandoffUrl(userMessage, suggestedTier) {
  const text = [
    "السلام عليكم — كنت بسأل الشات بوت على موقع PartFlow 11.0:",
    userMessage ? `استفساري: ${String(userMessage).slice(0, 180)}` : null,
    suggestedTier ? `الباقة المقترحة: ${suggestedTier.toUpperCase()}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return `https://wa.me/${DARTECH_WHATSAPP}?text=${encodeURIComponent(text)}`;
}
