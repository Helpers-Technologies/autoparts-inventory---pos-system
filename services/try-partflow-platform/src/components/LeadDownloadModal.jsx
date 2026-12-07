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
      // Fire marketing pixels if present
      if (typeof window.fbq === "function") window.fbq("track", "Lead");
      if (typeof window.ttq?.track === "function") window.ttq.track("SubmitForm");
      if (typeof window.gtag === "function") window.gtag("event", "generate_lead");
      // Keep the popup open so the user can always read & copy their Trial Code!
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-md"
      dir="rtl"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/15 bg-[#071326] text-white shadow-2xl">
        <div className="flex items-center justify-between bg-gradient-to-l from-blue-700 via-blue-800 to-indigo-900 px-6 py-4">
          <div>
            <div className="text-xs font-bold text-cyan-300">PartFlow 11.0 by DarTech — تجربة مجانية كاملة</div>
            <h3 className="text-lg font-black">
              {result ? "جاهز! كود التجربة ورابط التحميل" : "حمّل النسخة التجريبية المجانية الآن"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/10 p-2 text-white hover:bg-white/20"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6">
          {!result ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {isMobile && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <span>
                    أنت فاتح من الموبايل — سجّل بياناتك هنا وهنبعتلك <strong>رابط التحميل + كود التجربة على الواتساب</strong> عشان تفتحه فورًا على كمبيوتر المحل!
                  </span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">الاسم بالكامل *</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: م. أحمد محمود"
                    className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">رقم الواتساب / الموبايل *</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    dir="ltr"
                    className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-left text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">اسم المحل / الشركة *</label>
                  <input
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="مثال: سنتر النور لقطع الغيار"
                    className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">البريد الإلكتروني (اختياري)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    dir="ltr"
                    className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 text-left text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">نوع النشاط</label>
                <div className="flex flex-wrap gap-1.5">
                  {BUSINESS_TYPES.map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setBusinessType(type)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        businessType === type
                          ? "bg-blue-600 text-white"
                          : "border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                      }`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">عدد الفروع</label>
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3+"].map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBranchesCount(b)}
                      className={`rounded-xl py-2 text-xs font-bold transition ${
                        branchesCount === b
                          ? "bg-cyan-500 text-slate-950"
                          : "border border-white/10 bg-white/[0.04] text-slate-300"
                      }`}
                    >
                      {b === "1" ? "فرع واحد" : b === "2" ? "فرعين" : "3+ فروع"}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-400 to-cyan-400 py-3.5 text-sm font-black text-slate-950 shadow-lg transition hover:brightness-110 disabled:opacity-50"
              >
                <Download className="h-5 w-5" />
                {submitting
                  ? "جاري تجهيز كود التجربة..."
                  : isMobile
                    ? "احصل على كود التجربة ورابط التحميل"
                    : "تحميل PartFlow 11.0 مجانًا الآن"}
              </button>

              <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>نسخة Windows 10/11 موقّعة رقميًا · تشمل أدوات الدعم الفني تلقائيًا</span>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                <CheckCircle2 className="h-7 w-7 shrink-0 text-emerald-400" />
                <div className="text-xs leading-relaxed text-emerald-100">
                  <strong>تم تسجيلك بنجاح!</strong> انسخ كود التجربة الشخصي بتاعك ودخله أول ما تفتح PartFlow على الكمبيوتر.
                </div>
              </div>

              <div className="rounded-2xl border border-cyan-400/30 bg-slate-950/70 p-4 text-center">
                <div className="text-[11px] font-bold text-slate-400">كود التفعيل التجريبي الخاص بك</div>
                <div className="mt-1 font-mono text-2xl font-black tracking-wider text-cyan-300" dir="ltr">
                  {result.trialCode}
                </div>
                <button
                  type="button"
                  onClick={() => void copyCode()}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-1.5 text-xs font-bold text-white hover:bg-white/20"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? "تم النسخ ✓" : "نسخ الكود"}
                </button>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <a
                  href={result.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  download
                  className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-xs font-black text-white hover:bg-blue-500"
                >
                  <Download className="h-4 w-4" />
                  تحميل الملف للكمبيوتر (.EXE)
                </a>
                <a
                  href={result.mobileWhatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-black text-white hover:bg-emerald-500"
                >
                  <MessageCircle className="h-4 w-4" />
                  ابعتلي الرابط على واتساب
                </a>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-[11px] leading-relaxed text-slate-300">
                <strong className="text-white">خطوات التثبيت في 60 ثانية:</strong>
                <ol className="mt-1.5 list-inside list-decimal space-y-1">
                  <li>افتح ملف <span className="font-mono text-cyan-300">PartFlow-11.0.0-Setup.exe</span> واضغط التالي (Next).</li>
                  <li>افتح PartFlow من سطح المكتب واضغط <strong>تجربة مجانية</strong> والصق الكود أعلاه.</li>
                  <li>ابدأ ببيانات المحل الجاهزة (لا تستهلك من رصيدك) أو بيانات محلك الحقيقية (30 فاتورة + 5 مكافأة).</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
