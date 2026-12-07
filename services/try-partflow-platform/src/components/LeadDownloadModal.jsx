import React, { useState, useMemo } from "react";
import { Download, CheckCircle2, Copy, MessageCircle, Smartphone, X, ShieldCheck } from "lucide-react";

const BUSINESS_TYPES = [
  "قطع غيار ملاكي",
  "قطع غيار نقل وثقيل",
  "تاجر جملة / موزع",
  "مركز خدمة وورشة",
  "قطع غيار موتوسيكلات",
];

function getUtmParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    utmSource: params.get("utm_source") || undefined,
    utmCampaign: params.get("utm_campaign") || undefined,
    utmContent: params.get("utm_content") || undefined,
  };
}

export default function LeadDownloadModal({ open, onClose }) {
  const isMobile = useMemo(() => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent), []);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [shopName, setShopName] = useState("");
  const [email, setEmail] = useState("");
  const [businessType, setBusinessType] = useState(BUSINESS_TYPES[0]);
  const [branchesCount, setBranchesCount] = useState("1");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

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
        setError(data.message || "تأكد من البيانات وحاول مرة أخرى.");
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
      setError("تعذّر الاتصال بالسيرفر — حاول مرة أخرى أو تواصل واتساب 01118445625.");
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0a0d]/55 p-4 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
    >
      <div className="dt-animate-in w-full max-w-lg overflow-hidden rounded-[26px] border border-[#dce0e7] bg-white text-[#0a0a0d] shadow-[0_28px_80px_rgba(6,58,158,0.22)]">
        {/* DarTech Signature Blue Header */}
        <div className="flex items-center justify-between bg-gradient-to-l from-[#0a4fd1] to-[#063a9e] px-6 py-5 text-white">
          <div>
            <div className="text-[11px] font-semibold tracking-wide text-blue-100">
              PARTFLOW 11.0 · BY DARTECH
            </div>
            <h3 className="mt-0.5 text-lg font-extrabold">
              {result ? "كود التجربة ورابط التحميل جاهزين" : "حمّل النسخة التجريبية المجانية"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/20 bg-white/10 p-2 text-white transition hover:bg-white/20"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6">
          {!result ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {isMobile && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#0a4fd1]/20 bg-[#edf2fa] p-3.5 text-xs text-[#063a9e]">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#0a4fd1]" />
                  <span>
                    أنت فاتح من الموبايل — سجّل بياناتك وهنجهّزلك <strong>رابط التحميل + كود التجربة على الواتساب</strong> عشان تفتحه فورًا على كمبيوتر المحل.
                  </span>
                </div>
              )}

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#47566c]">
                    الاسم بالكامل <span className="text-[#0a4fd1]">*</span>
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: م. أحمد محمود"
                    className="w-full rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3.5 py-2.5 text-sm text-[#0a0a0d] placeholder-[#8b95a8] outline-none transition focus:border-[#0a4fd1] focus:bg-white focus:ring-4 focus:ring-[#0a4fd1]/10"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#47566c]">
                    رقم الواتساب / الموبايل <span className="text-[#0a4fd1]">*</span>
                  </label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    dir="ltr"
                    className="w-full rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3.5 py-2.5 text-left text-sm text-[#0a0a0d] placeholder-[#8b95a8] outline-none transition focus:border-[#0a4fd1] focus:bg-white focus:ring-4 focus:ring-[#0a4fd1]/10"
                  />
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#47566c]">
                    اسم المحل / الشركة <span className="text-[#0a4fd1]">*</span>
                  </label>
                  <input
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="مثال: سنتر النور لقطع الغيار"
                    className="w-full rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3.5 py-2.5 text-sm text-[#0a0a0d] placeholder-[#8b95a8] outline-none transition focus:border-[#0a4fd1] focus:bg-white focus:ring-4 focus:ring-[#0a4fd1]/10"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#47566c]">
                    البريد الإلكتروني (اختياري)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    dir="ltr"
                    className="w-full rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3.5 py-2.5 text-left text-sm text-[#0a0a0d] placeholder-[#8b95a8] outline-none transition focus:border-[#0a4fd1] focus:bg-white focus:ring-4 focus:ring-[#0a4fd1]/10"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#47566c]">نوع النشاط</label>
                <div className="flex flex-wrap gap-1.5">
                  {BUSINESS_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setBusinessType(type)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        businessType === type
                          ? "border-[#0a4fd1] bg-[#0a4fd1] text-white shadow-sm"
                          : "border-[#dce0e7] bg-[#f7f8fa] text-[#47566c] hover:border-[#0a4fd1]/40 hover:bg-white"
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#47566c]">عدد الفروع</label>
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3+"].map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBranchesCount(b)}
                      className={`rounded-xl border py-2 text-xs font-bold transition ${
                        branchesCount === b
                          ? "border-[#0a4fd1] bg-[#0a4fd1]/10 text-[#063a9e]"
                          : "border-[#dce0e7] bg-[#f7f8fa] text-[#47566c] hover:bg-white"
                      }`}
                    >
                      {b === "1" ? "فرع واحد" : b === "2" ? "فرعين" : "3+ فروع"}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#0a4fd1] to-[#063a9e] py-3.5 text-sm font-bold text-white shadow-[0_12px_30px_rgba(10,79,209,0.28)] transition hover:brightness-110 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {submitting ? "جاري تجهيز كود التجربة..." : "احصل على كود التجربة ورابط التحميل"}
              </button>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#47566c]">
                <ShieldCheck className="h-4 w-4 text-[#0a4fd1]" />
                <span>نسخة Windows 10/11 موقّعة رقميًا · بيانات جاهزة + 30 فاتورة مجانية</span>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />
                <div className="text-xs leading-relaxed text-emerald-950">
                  <strong>تم تسجيلك بنجاح!</strong> انسخ كود التجربة بتاعك ثم اضغط تحميل الملف للكمبيوتر.
                </div>
              </div>

              <div className="rounded-2xl border border-[#0a4fd1]/25 bg-[#edf2fa]/70 p-4 text-center">
                <div className="text-[11px] font-semibold text-[#47566c]">كود التفعيل التجريبي الخاص بك</div>
                <div className="mt-1 font-mono text-2xl font-extrabold tracking-wider text-[#063a9e]" dir="ltr">
                  {result.trialCode}
                </div>
                <button
                  type="button"
                  onClick={() => void copyCode()}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-[#dce0e7] bg-white px-4 py-1.5 text-xs font-bold text-[#0a0a0d] shadow-sm transition hover:border-[#0a4fd1]"
                >
                  <Copy className="h-3.5 w-3.5 text-[#0a4fd1]" />
                  {copied ? "تم النسخ ✓" : "نسخ الكود"}
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <a
                  href={result.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  download
                  className="flex items-center justify-center gap-2 rounded-xl bg-[#0a4fd1] px-4 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[#063a9e]"
                >
                  <Download className="h-4 w-4" />
                  تحميل الملف للكمبيوتر (.EXE)
                </a>
                <a
                  href={result.mobileWhatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-2 rounded-xl border border-emerald-600/20 bg-emerald-600 px-4 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  ابعتلي الرابط على واتساب
                </a>
              </div>

              <div className="rounded-2xl border border-[#dce0e7] bg-[#f7f8fa] p-4 text-xs leading-relaxed text-[#47566c]">
                <strong className="text-[#0a0a0d]">خطوات البدء في 60 ثانية:</strong>
                <ol className="mt-1.5 list-inside list-decimal space-y-1">
                  <li>افتح ملف <span className="font-mono font-semibold text-[#063a9e]">PartFlow-11.0.0-Setup.exe</span> وثبّت البرنامج.</li>
                  <li>افتح PartFlow من سطح المكتب، اختار <strong>تجربة مجانية</strong>، والصق الكود أعلاه.</li>
                  <li>استكشف البيانات الجاهزة أو جرّب ببيانات محلك الحقيقية (30 فاتورة + 5 مكافأة).</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
