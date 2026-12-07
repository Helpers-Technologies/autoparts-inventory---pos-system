import React, { useState, useRef, useEffect } from "react";
import { MessageSquare, Send, X, Sparkles, PlayCircle, MessageCircle } from "lucide-react";

const QUICK_PROMPTS = [
  "إيه أسعار الباقات والفرق بين السنوي ومدى الحياة؟",
  "إزاي بنقل بياناتي من برنامج سهل أو Excel؟",
  "هو فيه كتالوج سيارات وبدائل قطع غيار؟",
  "هل السيستم شغال أوفلاين من غير نت؟",
];

/** Safely renders `**bold**` segments cleanly without showing literal `*` stars. */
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
                  <strong key={pIdx} className="font-extrabold text-white">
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

export default function AiChatWidget({ onOpenDownload }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [leadPhone, setLeadPhone] = useState("");
  const [leadCaptured, setLeadCaptured] = useState(false);
  const [sessionId] = useState(() => `s-${Math.random().toString(36).slice(2, 10)}`);
  const [messages, setMessages] = useState([
    {
      role: "bot",
      text: "أهلًا بيك في PartFlow 11.0 من DarTech! 👋\nاسألني أي سؤال عن المميزات، الباقات والأسعار، نقل البيانات من سهل، أو شوف فيديوهات شرح لأي ميزة.",
      videos: [],
      whatsappUrl: "https://wa.me/201118445625",
    },
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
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
          text: data.reply || "حصلت مشكلة مؤقتة — تقدر تكلمنا فورًا على واتساب 01118445625.",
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
          text: "تعذّر الاتصال مؤقتًا — تقدر تكلم فريق مبيعات DarTech مباشرة على واتساب 01118445625.",
          videos: [],
          whatsappUrl: "https://wa.me/201118445625",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 left-5 z-50 flex items-center gap-2.5 rounded-full bg-gradient-to-l from-blue-600 to-cyan-500 px-5 py-3.5 text-sm font-black text-white shadow-[0_12px_40px_rgba(37,99,235,0.45)] transition hover:scale-105"
        >
          <Sparkles className="h-5 w-5 text-amber-300" />
          <span>اسأل مساعد PartFlow الذكي</span>
        </button>
      )}

      {open && (
        <div
          className="fixed bottom-4 left-4 z-50 flex h-[540px] w-[380px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#071326] text-white shadow-2xl"
          dir="rtl"
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-gradient-to-l from-blue-700 to-indigo-800 px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-xl bg-white/15">
                <MessageSquare className="h-5 w-5 text-cyan-300" />
              </div>
              <div>
                <div className="text-sm font-black">مساعد PartFlow الذكي (AI)</div>
                <div className="text-[11px] text-blue-200">يجاوبك بالمصري ويعرضلك فيديوهات الشرح</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-white/80 hover:bg-white/15"
              aria-label="إغلاق الشات"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-start" : "items-end"}`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                    m.role === "user"
                      ? "bg-blue-600 text-white"
                      : "border border-white/10 bg-white/[0.06] text-slate-100"
                  }`}
                >
                  <FormattedChatText text={m.text} />
                </div>

                {/* Instant Trial Code & Download Card when a valid 11-digit phone is captured */}
                {m.role === "bot" && m.capturedLead && (
                  <div className="mt-2 w-[88%] rounded-2xl border border-emerald-400/40 bg-emerald-950/40 p-3 text-[11px]">
                    <div className="font-extrabold text-emerald-300">✓ تم تسجيل رقمك ({m.capturedLead.phone}) بنجاح</div>
                    <div className="mt-1.5 flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2">
                      <span className="text-slate-400">كود التجربة:</span>
                      <span className="font-mono text-sm font-black text-cyan-300" dir="ltr">
                        {m.capturedLead.trialCode}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      <a
                        href={m.capturedLead.downloadUrl}
                        className="rounded-lg bg-blue-600 px-2 py-1.5 text-center font-black text-white hover:bg-blue-500"
                      >
                        تحميل للكمبيوتر
                      </a>
                      <a
                        href={m.capturedLead.directWhatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg bg-emerald-500 px-2 py-1.5 text-center font-black text-slate-950 hover:bg-emerald-400"
                      >
                        استلم على واتساب الآن
                      </a>
                    </div>
                  </div>
                )}

                {/* Video cards attached by the AI */}
                {m.role === "bot" && m.videos && m.videos.length > 0 && (
                  <div className="mt-2 w-[88%] space-y-1.5">
                    {m.videos.map((v) => (
                      <div
                        key={v.id}
                        className="rounded-xl border border-cyan-400/25 bg-cyan-950/30 p-2.5 text-[11px]"
                      >
                        <div className="flex items-center gap-1.5 font-extrabold text-cyan-300">
                          <PlayCircle className="h-4 w-4 shrink-0" />
                          <span>{v.titleAr}</span>
                        </div>
                        <p className="mt-1 text-slate-300">{v.descriptionAr}</p>
                        {v.videoUrl ? (
                          <a
                            href={v.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1.5 inline-block font-bold text-amber-300 hover:underline"
                          >
                            ▶ شاهد الفيديو الآن ({v.durationSec} ثانية)
                          </a>
                        ) : (
                          <span className="mt-1 inline-block text-[10px] text-slate-400">
                            (سيتم إضافة رابط الفيديو من لوحة الإدارة فور رفعه)
                          </span>
                        )}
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
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/20 px-2.5 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-600/30"
                    >
                      <MessageCircle className="h-3 w-3" />
                      كلم المبيعات واتساب
                    </a>
                    {onOpenDownload && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onOpenDownload();
                        }}
                        className="rounded-lg bg-blue-600/20 px-2.5 py-1 text-[10px] font-bold text-blue-300 hover:bg-blue-600/30"
                      >
                        حمّل التجربة المجانية
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex justify-end">
                <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2 text-slate-300">
                  جاري الكتابة...
                </div>
              </div>
            )}

            {messages.length === 1 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-bold text-slate-400">أسئلة سريعة:</div>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="block w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-right text-[11px] font-semibold text-slate-200 transition hover:border-blue-400/50 hover:bg-blue-500/15"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Quick Lead Rescue Bar — appears after 2 messages so no lead escapes! */}
          {!leadCaptured && messages.length >= 3 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!leadPhone.trim()) return;
                const num = leadPhone.trim();
                setLeadPhone("");
                void sendMessage(`ده رقم الواتساب بتاعي ${num} ابعتولي كود التجربة وكلموني`);
              }}
              className="flex items-center gap-1.5 border-t border-emerald-500/25 bg-emerald-950/35 px-3 py-2 text-[11px]"
            >
              <input
                value={leadPhone}
                onChange={(e) => setLeadPhone(e.target.value)}
                placeholder="سيب رقم الواتساب (010...) نكلمك بالعرض"
                dir="ltr"
                className="flex-1 rounded-lg border border-emerald-400/30 bg-slate-950/60 px-2.5 py-1.5 text-left text-[11px] text-white placeholder-emerald-200/60 outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={loading || leadPhone.trim().length < 10}
                className="shrink-0 rounded-lg bg-emerald-500 px-2.5 py-1.5 font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
              >
                كلموني
              </button>
            </form>
          )}

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-white/10 bg-[#050e1d] p-3"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="اكتب سؤالك هنا..."
              className="flex-1 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="grid h-9 w-9 place-items-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-500 disabled:opacity-40"
              aria-label="إرسال"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
