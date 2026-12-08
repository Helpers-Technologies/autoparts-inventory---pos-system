import React, { useState, useRef, useEffect } from "react";
import { MessageSquare, Send, X, Sparkles, PlayCircle, MessageCircle } from "lucide-react";

const QUICK_PROMPTS = {
  ar: [
    "عندي دفاتر آجل مش عارف أحصّلها",
    "إزاي أنقل حساباتي من السيستم القديم أو Excel؟",
    "إيه أسعار الباقات والفرق بين السنوي ومدى الحياة؟",
    "هل البرنامج شغّال من غير نت في المحل؟",
  ],
  en: [
    "I have credit ledgers I can't collect properly",
    "How do I migrate my data from my old system or Excel?",
    "What are the plans & pricing (Annual vs Lifetime)?",
    "Does PartFlow work 100% offline without internet?",
  ],
};

function FormattedChatText({ text }) {
  const lines = String(text || "").split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((line, lineIdx) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        const parts = trimmed.split(/(\*\*[^*]+\*\*)/g);
        return (
          <p key={lineIdx} className="leading-relaxed">
            {parts.map((part, pIdx) => {
              if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
                return (
                  <strong key={pIdx} className="font-bold text-[#0a0a0d]">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              return <React.Fragment key={pIdx}>{part.replace(/\*/g, "")}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export default function AiChatWidget({ onOpenDownload, lang = "ar" }) {
  const isEn = lang === "en";
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [leadPhone, setLeadPhone] = useState("");
  const [leadCaptured, setLeadCaptured] = useState(false);
  const [sessionId] = useState(() => `s-${Math.random().toString(36).slice(2, 10)}`);
  const [messages, setMessages] = useState(() => [
    {
      role: "bot",
      text: isEn
        ? "Welcome to PartFlow by DarTech! 👋\nAsk me anything about features, plans & pricing, or migrating from your old system."
        : "أهلًا بيك في PartFlow من دار تيك! 👋\nاسألني أي سؤال عن شغل البرنامج، الباقات، أو إزاي تنقل حساباتك من السيستم القديم أو Excel.",
      videos: [],
      capturedLead: null,
      whatsappUrl: "https://wa.me/201118445625",
    },
  ]);
  const listRef = useRef(null);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length !== 1 || prev[0].role !== "bot") return prev;
      return [
        {
          ...prev[0],
          text: isEn
            ? "Welcome to PartFlow by DarTech! 👋\nAsk me anything about features, plans & pricing, or migrating from your old system."
            : "أهلًا بيك في PartFlow من دار تيك! 👋\nاسألني أي سؤال عن شغل البرنامج، الباقات، أو إزاي تنقل حساباتك من السيستم القديم أو Excel.",
        },
      ];
    });
  }, [isEn]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, open]);

  async function sendMessage(textToSend) {
    const clean = String(textToSend || input).trim();
    if (!clean || loading) return;
    setInput("");
    const nextHistory = [...messages, { role: "user", text: clean }];
    setMessages(nextHistory);
    setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: clean,
          language: lang,
          sessionId,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      if (data.capturedLead) setLeadCaptured(true);
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text:
            data.reply ||
            (isEn
              ? "Temporary connection issue — reach us directly on WhatsApp +20 111 844 5625."
              : "حصلت مشكلة مؤقتة — تقدر تكلمنا فورًا على واتساب 01118445625."),
          videos: Array.isArray(data.videos) ? data.videos : [],
          capturedLead: data.capturedLead || null,
          whatsappUrl: data.whatsappUrl || "https://wa.me/201118445625",
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "bot",
          text: isEn
            ? "Connection issue — message DarTech Sales on WhatsApp +20 111 844 5625."
            : "تعذّر الاتصال مؤقتًا — تقدر تكلم فريق مبيعات دار تيك مباشرة على واتساب 01118445625.",
          videos: [],
          capturedLead: null,
          whatsappUrl: "https://wa.me/201118445625",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const quickList = isEn ? QUICK_PROMPTS.en : QUICK_PROMPTS.ar;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`fixed bottom-3.5 z-40 flex items-center gap-2 rounded-full border border-white/35 bg-[#0a4fd1]/90 px-3.5 py-2.5 text-[11px] font-semibold text-white shadow-[0_14px_34px_rgba(4,20,48,0.35),inset_0_1.5px_0_rgba(255,255,255,0.45)] backdrop-blur-xl transition hover:-translate-y-0.5 hover:bg-[#0a4fd1] sm:bottom-5 sm:gap-2.5 sm:px-5 sm:py-3.5 sm:text-xs ${
            isEn ? "right-3.5 sm:right-5" : "left-3.5 sm:left-5"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-[#b4d2ff] sm:h-4 sm:w-4" />
          <span>{isEn ? "Ask PartFlow" : "اسأل PartFlow"}</span>
        </button>
      )}

      {open && (
        <div
          className={`dt-animate-in dt-liquid-modal fixed bottom-3 z-50 flex h-[min(545px,calc(100dvh-5.5rem))] w-[390px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-[26px] text-[#041430] sm:bottom-4 sm:max-w-[calc(100vw-2rem)] sm:rounded-[28px] ${
            isEn ? "right-3 sm:right-4" : "left-3 sm:left-4"
          }`}
          dir={isEn ? "ltr" : "rtl"}
        >
          {/* Seamless Light Liquid Glass Header */}
          <div className="relative z-10 flex items-center justify-between border-b border-[#041430]/10 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="grid h-9 w-9 place-items-center rounded-2xl bg-[#041430] text-white shadow-sm">
                <MessageSquare className="h-4 w-4 text-[#9bc4ff]" />
              </div>
              <div>
                <div className="text-sm font-semibold text-[#041430]">
                  {isEn ? "Ask PartFlow" : "اسأل PartFlow"}
                </div>
                <div className="text-[11px] text-[#47566c]">
                  {isEn ? "DarTech · Instant answers & walkthroughs" : "DarTech · ردود فورية وفيديوهات شرح"}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="grid h-8 w-8 place-items-center rounded-full border border-[#041430]/12 bg-white/65 text-[#041430] transition hover:bg-white"
              aria-label={isEn ? "Close chat" : "إغلاق الشات"}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Messages */}
          <div ref={listRef} className="relative z-10 flex-1 space-y-3 overflow-y-auto px-4 py-3.5 text-xs">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-start" : "items-end"}`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                    m.role === "user"
                      ? "bg-[#041430] text-white shadow-sm"
                      : "border border-[#041430]/10 bg-white/75 text-[#041430] backdrop-blur-md shadow-[0_4px_14px_rgba(4,20,48,0.05)]"
                  }`}
                >
                  {m.role === "user" ? (
                    <span className="whitespace-pre-line">{m.text}</span>
                  ) : (
                    <FormattedChatText text={m.text} />
                  )}
                </div>

                {/* Instant Trial Code Card when valid 11-digit phone captured */}
                {m.role === "bot" && m.capturedLead && (
                  <div className="mt-2 w-[88%] rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-[11px]">
                    <div className="font-bold text-emerald-800">
                      {isEn
                        ? `✓ Number registered (${m.capturedLead.phone})`
                        : `✓ تم تسجيل رقمك (${m.capturedLead.phone}) بنجاح`}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3 py-2">
                      <span className="text-[#47566c]">{isEn ? "Trial Code:" : "كود التجربة:"}</span>
                      <span className="font-mono text-sm font-extrabold text-[#063a9e]" dir="ltr">
                        {m.capturedLead.trialCode}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      <a
                        href={m.capturedLead.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        download
                        className="rounded-lg bg-[#0a4fd1] px-2 py-1.5 text-center font-bold text-white hover:bg-[#063a9e]"
                      >
                        {isEn ? "Download PC Build" : "تحميل للكمبيوتر"}
                      </a>
                      <a
                        href={m.capturedLead.directWhatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg bg-emerald-600 px-2 py-1.5 text-center font-bold text-white hover:bg-emerald-700"
                      >
                        {isEn ? "Get on WhatsApp" : "استلم واتساب الآن"}
                      </a>
                    </div>
                  </div>
                )}

                {/* Video cards */}
                {m.role === "bot" && m.videos && m.videos.length > 0 && (
                  <div className="mt-2 w-[88%] space-y-1.5">
                    {m.videos.map((v) => (
                      <div
                        key={v.id}
                        className="rounded-xl border border-[#0a4fd1]/20 bg-[#edf2fa]/70 p-2.5 text-[11px]"
                      >
                        <div className="flex items-center gap-1.5 font-bold text-[#063a9e]">
                          <PlayCircle className="h-4 w-4 shrink-0 text-[#0a4fd1]" />
                          <span>{isEn ? v.titleEn || v.titleAr : v.titleAr}</span>
                        </div>
                        <p className="mt-1 text-[#47566c]">
                          {isEn ? v.descriptionEn || v.descriptionAr : v.descriptionAr}
                        </p>
                        {v.videoUrl ? (
                          <a
                            href={v.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1.5 inline-block font-bold text-[#0a4fd1] hover:underline"
                          >
                            {isEn ? `▶ Watch Video (${v.durationSec}s)` : `▶ شاهد الفيديو (${v.durationSec} ثانية)`}
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}

                {m.role === "bot" && idx > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <a
                      href={m.whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-3 w-3" />
                      {isEn ? "Sales WhatsApp" : "واتساب المبيعات"}
                    </a>
                    {onOpenDownload && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onOpenDownload();
                        }}
                        className="rounded-lg border border-[#0a4fd1]/20 bg-[#edf2fa] px-2.5 py-1 text-[10px] font-bold text-[#063a9e] hover:bg-[#dce7f9]"
                      >
                        {isEn ? "Download Free Trial" : "حمّل التجربة المجانية"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex justify-end">
                <div className="rounded-2xl border border-[#dce0e7] bg-white px-3.5 py-2 text-[#47566c]">
                  {isEn ? "Typing..." : "جاري الكتابة..."}
                </div>
              </div>
            )}

            {messages.length === 1 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold text-[#47566c]">
                  {isEn ? "Quick questions:" : "أسئلة شائعة:"}
                </div>
                {quickList.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className={`block w-full rounded-2xl border border-[#041430]/10 bg-white/60 px-3.5 py-2 text-[11px] font-medium text-[#041430] backdrop-blur transition hover:border-[#0a4fd1]/45 hover:bg-white/95 ${
                      isEn ? "text-left" : "text-right"
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quick Lead Rescue Bar */}
          {!leadCaptured && messages.length >= 3 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!leadPhone.trim()) return;
                const num = leadPhone.trim();
                setLeadPhone("");
                void sendMessage(
                  isEn
                    ? `Here is my WhatsApp ${num}, please send my trial code and contact me`
                    : `ده رقم الواتساب بتاعي ${num} ابعتولي كود التجربة وكلموني`,
                );
              }}
              className="relative z-10 flex items-center gap-1.5 border-t border-emerald-300/60 bg-emerald-50/75 px-3 py-2 text-[11px] backdrop-blur"
            >
              <input
                value={leadPhone}
                onChange={(e) => setLeadPhone(e.target.value)}
                placeholder={isEn ? "Enter WhatsApp (010...) for trial code" : "سيب رقم الواتساب (010...) نكلمك بالعرض"}
                dir="ltr"
                className="flex-1 rounded-xl border border-emerald-300 bg-white/85 px-2.5 py-1.5 text-left text-[11px] text-[#041430] placeholder-[#6b7b94] outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={loading || leadPhone.trim().length < 10}
                className="shrink-0 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-40"
              >
                {isEn ? "Call Me" : "كلموني"}
              </button>
            </form>
          )}

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="relative z-10 flex items-center gap-2 border-t border-[#041430]/10 bg-white/45 p-3 backdrop-blur-md"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isEn ? "Type your question..." : "اكتب سؤالك هنا..."}
              className="flex-1 rounded-full border border-[#041430]/12 bg-white/70 px-4 py-2 text-xs text-[#041430] placeholder-[#6b7b94] outline-none transition focus:border-[#0a4fd1] focus:bg-white"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="grid h-9 w-9 place-items-center rounded-full bg-[#041430] text-white transition hover:bg-[#0a4fd1] disabled:opacity-40"
              aria-label={isEn ? "Send" : "إرسال"}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
