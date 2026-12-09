import React, { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { Download, CheckCircle2, Copy, MessageCircle, Smartphone, X } from "lucide-react";
import DownloadTrustGuide from "./DownloadTrustGuide.jsx";

const BUSINESS_TYPES = {
  ar: ["قطع غيار ملاكي", "قطع غيار نقل وثقيل", "تاجر جملة / موزع"],
  en: ["Passenger Car Parts", "Heavy & Truck Parts", "Wholesaler / Distributor"],
};

function getUtmParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    utmSource: params.get("utm_source") || undefined,
    utmCampaign: params.get("utm_campaign") || undefined,
    utmContent: params.get("utm_content") || undefined,
  };
}

export default function LeadDownloadModal({ open, onClose, lang = "ar" }) {
  const isEn = lang === "en";
  const businessList = isEn ? BUSINESS_TYPES.en : BUSINESS_TYPES.ar;
  const isMobile = useMemo(() => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent), []);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [shopName, setShopName] = useState("");
  const [email, setEmail] = useState("");
  const [businessType, setBusinessType] = useState(businessList[0]);
  const [branchesCount, setBranchesCount] = useState("1");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [showTrustGuide, setShowTrustGuide] = useState(true);

  useEffect(() => {
    setBusinessType(businessList[0]);
  }, [lang]);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          phone,
          shopName,
          email: email.trim() || undefined,
          businessType,
          branchesCount,
          deviceType: isMobile ? "mobile" : "desktop",
          ...getUtmParams(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || (isEn ? "Please check your details and try again." : "تأكد من البيانات وحاول مرة أخرى."));
        return;
      }
      setResult(data);
      if (typeof window.fbq === "function") window.fbq("track", "Lead");
      if (typeof window.ttq?.track === "function") window.ttq.track("SubmitForm");
      if (typeof window.gtag === "function") window.gtag("event", "generate_lead");
      try {
        localStorage.setItem("pf_last_trial_code", data.trialCode || "");
      } catch {}
    } catch {
      setError(
        isEn
          ? "Could not reach server — please try again or WhatsApp +20 111 844 5625."
          : "تعذّر الاتصال بالسيرفر — حاول مرة أخرى أو تواصل واتساب 01118445625.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function copyCode() {
    if (!result?.trialCode) return;
    await navigator.clipboard.writeText(result.trialCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const inputClass =
    "w-full rounded-2xl border border-[#041430]/12 bg-white/65 px-3.5 py-2.5 text-sm text-[#041430] placeholder-[#6b7b94] outline-none backdrop-blur-md transition focus:border-[#0a4fd1] focus:bg-white/95 focus:ring-4 focus:ring-[#0a4fd1]/15";

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto overscroll-contain bg-[#0b192c]/55 p-3 backdrop-blur-md sm:p-4"
      dir={isEn ? "ltr" : "rtl"}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`dt-animate-in dt-liquid-modal relative flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden rounded-[26px] text-[#041430] transition-[max-width] duration-300 sm:rounded-[30px] ${
          result ? "max-w-lg md:max-w-[920px]" : "max-w-lg"
        }`}
      >
        {/* Seamless Light Liquid Glass Header */}
        <div className="relative z-10 flex shrink-0 items-center justify-between border-b border-[#041430]/10 px-4 py-3 sm:px-5 sm:py-3.5">
          <div>
            <div className="font-latin text-[9px] font-semibold tracking-[0.14em] text-[#0a4fd1]">
              PARTFLOW · BY DARTECH
            </div>
            <h3 className="mt-0.5 text-sm font-semibold tracking-tight text-[#041430] sm:text-[15px]">
              {result
                ? isEn
                  ? "Your Trial Code & Download Are Ready"
                  : "كود التجربة ورابط التحميل جاهزين"
                : isEn
                  ? "Download the Free Trial"
                  : "نزّل النسخة التجريبية ببلاش"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#041430]/12 bg-white/65 text-[#041430] backdrop-blur transition hover:bg-white"
            aria-label={isEn ? "Close" : "إغلاق"}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="relative z-10 overflow-y-auto overflow-x-hidden overscroll-contain p-3.5 sm:p-5">
          {!result ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {isMobile && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#0a4fd1]/20 bg-[#0a4fd1]/10 p-3.5 text-xs text-[#063a9e]">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#0a4fd1]" />
                  <span>
                    {isEn ? (
                      <>
                        Browsing from mobile? Submit your details to get your <strong>download link + trial code on WhatsApp</strong> to open on your shop PC.
                      </>
                    ) : (
                      <>
                        أنت فاتح من الموبايل — سجّل بياناتك وهنجهّزلك <strong>رابط التحميل + كود التجربة على الواتساب</strong> عشان تفتحه فورًا على كمبيوتر المحل.
                      </>
                    )}
                  </span>
                </div>
              )}

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#33435c]">
                    {isEn ? "Full Name" : "اسمك"} <span className="text-[#0a4fd1]">*</span>
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isEn ? "e.g. Eng. Ahmed Mahmoud" : "مثال: م. أحمد محمود"}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#33435c]">
                    {isEn ? "WhatsApp / Mobile" : "رقم الواتساب / الموبايل"} <span className="text-[#0a4fd1]">*</span>
                  </label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    dir="ltr"
                    className={`${inputClass} text-left`}
                  />
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#33435c]">
                    {isEn ? "Shop / Company Name" : "اسم المحل"} <span className="text-[#0a4fd1]">*</span>
                  </label>
                  <input
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder={isEn ? "e.g. Al-Nour Auto Parts" : "مثال: سنتر النور لقطع الغيار"}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#33435c]">
                    {isEn ? "Email (Optional)" : "الإيميل (اختياري)"}
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    dir="ltr"
                    className={`${inputClass} text-left`}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#33435c]">
                  {isEn ? "Business Type" : "شغلك إيه؟"}
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {businessList.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setBusinessType(type)}
                      className={`rounded-2xl border px-3 py-2 text-xs font-semibold transition ${
                        businessType === type
                          ? "border-[#041430] bg-[#041430] text-white shadow-[0_6px_16px_rgba(4,20,48,0.18)]"
                          : "border-[#041430]/12 bg-white/55 text-[#33435c] hover:border-[#0a4fd1]/40 hover:bg-white/90"
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#33435c]">
                  {isEn ? "Number of Branches" : "عندك كام فرع؟"}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3+"].map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBranchesCount(b)}
                      className={`rounded-2xl border py-2 text-xs font-semibold transition ${
                        branchesCount === b
                          ? "border-[#0a4fd1] bg-[#0a4fd1]/12 text-[#063a9e] shadow-sm"
                          : "border-[#041430]/12 bg-white/55 text-[#33435c] hover:bg-white/90"
                      }`}
                    >
                      {isEn
                        ? b === "1"
                          ? "1 Branch"
                          : b === "2"
                            ? "2 Branches"
                            : "3+ Branches"
                        : b === "1"
                          ? "فرع واحد"
                          : b === "2"
                            ? "فرعين"
                            : "3+ فروع"}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <div className="rounded-2xl border border-rose-300 bg-rose-50/90 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#041430] py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(4,20,48,0.22)] transition hover:bg-[#0a4fd1] disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {submitting
                  ? isEn
                    ? "Generating trial code..."
                    : "جاري تجهيز كود التجربة..."
                  : isEn
                    ? "Get Trial Code & Download Link"
                    : "ابعتلي كود التجربة ورابط التحميل"}
              </button>
            </form>
          ) : (
            <div className="grid min-w-0 gap-4 md:grid-cols-12 md:items-start md:gap-5">
              {/* Column 1: Trial Code + Download Buttons + Quick Steps */}
              <div className="min-w-0 space-y-3 md:col-span-5">
                <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-300/60 bg-emerald-50/85 p-3 backdrop-blur">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  <div className="min-w-0 text-xs leading-relaxed text-emerald-950">
                    {isEn ? (
                      <>
                        <strong>Registered successfully!</strong> Copy your personal trial code below, then click download for Windows.
                      </>
                    ) : (
                      <>
                        <strong>تم تسجيلك بنجاح!</strong> انسخ كود التجربة بتاعك ثم اضغط تحميل الملف للكمبيوتر.
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#0a4fd1]/20 bg-white/75 p-4 text-center backdrop-blur">
                  <div className="text-[11px] font-semibold text-[#47566c]">
                    {isEn ? "Your Personal Trial Code" : "كود التفعيل التجريبي الخاص بك"}
                  </div>
                  <div className="mt-1 font-mono text-2xl font-extrabold tracking-wider text-[#063a9e]" dir="ltr">
                    {result.trialCode}
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyCode()}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#041430]/15 bg-white px-4 py-1.5 text-xs font-semibold text-[#041430] shadow-sm transition hover:border-[#0a4fd1]"
                  >
                    <Copy className="h-3.5 w-3.5 text-[#0a4fd1]" />
                    {copied ? (isEn ? "Copied ✓" : "تم النسخ ✓") : isEn ? "Copy Code" : "نسخ الكود"}
                  </button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-1">
                  <a
                    href={result.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setShowTrustGuide(true)}
                    className="flex items-center justify-center gap-2 rounded-full bg-[#041430] px-4 py-3 text-xs font-semibold text-white shadow-md transition hover:bg-[#0a4fd1]"
                  >
                    <Download className="h-4 w-4" />
                    {isEn ? "Download for Windows (.EXE)" : "تحميل الملف للكمبيوتر (.EXE)"}
                  </a>
                  <a
                    href={result.mobileWhatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-xs font-semibold text-white shadow-md transition hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {isEn ? "Send Link to WhatsApp" : "ابعتلي الرابط على واتساب"}
                  </a>
                </div>

                <div className="rounded-2xl border border-[#041430]/10 bg-white/65 p-3.5 text-[11.5px] leading-relaxed text-[#47566c]">
                  <strong className="text-[#041430]">
                    {isEn ? "Start in 60 seconds:" : "خطوات البدء في 60 ثانية:"}
                  </strong>
                  <ol className="mt-1.5 list-inside list-decimal space-y-1">
                    <li>
                      {isEn ? "Run the downloaded installer and click Next." : (
                        <>
                          افتح ملف التثبيت بعد التحميل واضغط التالي (<span className="font-latin font-semibold text-[#063a9e]">Next</span>).
                        </>
                      )}
                    </li>
                    <li>
                      {isEn
                        ? "Launch PartFlow from Desktop, choose Free Trial, and paste the code above."
                        : "افتح PartFlow من سطح المكتب، اختار تجربة مجانية، والصق الكود أعلاه."}
                    </li>
                    <li>
                      {isEn
                        ? "Explore the ready-to-use sample store or test with your real inventory."
                        : "استكشف البيانات الجاهزة أو جرّب ببيانات محلك الحقيقية براحتك."}
                    </li>
                  </ol>
                </div>
              </div>

              {/* Column 2 (Wide on Desktop, Open by Default on All Screens): Illustrated 3-Step Trust Guide */}
              <div className="min-w-0 md:col-span-7">
                <DownloadTrustGuide
                  lang={lang}
                  alwaysOpenDesktop
                  open={showTrustGuide}
                  onToggle={() => setShowTrustGuide((v) => !v)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
