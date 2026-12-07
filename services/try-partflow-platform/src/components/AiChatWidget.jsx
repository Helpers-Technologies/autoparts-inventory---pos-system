import React, { useState, useRef, useEffect } from "react";
import { MessageSquare, Send, X, Sparkles, PlayCircle, MessageCircle } from "lucide-react";

const QUICK_PROMPTS = [
  "إيه أسعار الباقات والفرق بين السنوي ومدى الحياة؟",
  "إزاي بنقل بياناتي من برنامج سهل أو Excel؟",
  "هو فيه كتالوج سيارات وبدائل قطع غيار؟",
  "هل السيستم شغال أوفلاين من غير نت؟",
];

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
      text: "أهلًا بيك في PartFlow 11.0 من دار تيك! 👋\nاسألني أي سؤال عن المميزات، الباقات والأسعار، أو نقل بياناتك من برنامج قديم.",
      videos: [],
      capturedLead: null,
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
          text: "تعذّر الاتصال مؤقتًا — تقدر تكلم فريق مبيعات دار تيك مباشرة على واتساب 01118445625.",
          videos: [],
          capturedLead: null,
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
          className="fixed bottom-5 left-5 z-40 flex items-center gap-2.5 rounded-full border border-white/25 bg-gradient-to-l from-[#0a4fd1] to-[#063a9e] px-5 py-3.5 text-xs font-bold text-white shadow-[0_14px_38px_rgba(6,58,158,0.34)] transition hover:-translate-y-0.5 hover:brightness-110"
        >
          <Sparkles className="h-4 w-4 text-blue-200" />
          <span>اسأل مستشار PartFlow الذكي</span>
        </button>
      )}

      {open && (
        <div
          className="dt-animate-in fixed bottom-4 left-4 z-50 flex h-[540px] w-[385px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[24px] border border-[#dce0e7] bg-white text-[#0a0a0d] shadow-[0_24px_70px_rgba(10,10,13,0.18)]"
          dir="rtl"
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-gradient-to-l from-[#0a4fd1] to-[#063a9e] px-4 py-3.5 text-white">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-xl border border-white/20 bg-white/10">
                <MessageSquare className="h-4 w-4 text-white" />
              </div>
              <div>
                <div className="text-sm font-extrabold">مستشار PartFlow الذكي</div>
                <div className="text-[11px] text-blue-100">DarTech · ردود فورية وفيديوهات شرح</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-white/80 transition hover:bg-white/15 hover:text-white"
              aria-label="إغلاق الشات"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-[#f7f8fa] p-3.5 text-xs">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-start" : "items-end"}`}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                    m.role === "user"
                      ? "bg-[#0a4fd1] text-white shadow-sm"
                      : "border border-[#dce0e7] bg-white text-[#101114] shadow-[0_2px_8px_rgba(10,10,13,0.03)]"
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
                    <div className="font-bold text-emerald-800">✓ تم تسجيل رقمك ({m.capturedLead.phone}) بنجاح</div>
                    <div className="mt-1.5 flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3 py-2">
                      <span className="text-[#47566c]">كود التجربة:</span>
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
                        تحميل للكمبيوتر
                      </a>
                      <a
                        href={m.capturedLead.directWhatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg bg-emerald-600 px-2 py-1.5 text-center font-bold text-white hover:bg-emerald-700"
                      >
                        استلم واتساب الآن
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
                          <span>{v.titleAr}</span>
                        </div>
                        <p className="mt-1 text-[#47566c]">{v.descriptionAr}</p>
                        {v.videoUrl ? (
                          <a
                            href={v.videoUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1.5 inline-block font-bold text-[#0a4fd1] hover:underline"
                          >
                            ▶ شاهد الفيديو ({v.durationSec} ثانية)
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
                      واتساب المبيعات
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
                        حمّل التجربة المجانية
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex justify-end">
                <div className="rounded-2xl border border-[#dce0e7] bg-white px-3.5 py-2 text-[#47566c]">
                  جاري الكتابة...
                </div>
              </div>
            )}

            {messages.length === 1 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-semibold text-[#47566c]">أسئلة شائعة:</div>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="block w-full rounded-xl border border-[#dce0e7] bg-white px-3 py-2 text-right text-[11px] font-medium text-[#101114] transition hover:border-[#0a4fd1]/50 hover:bg-[#edf2fa]/60"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Quick Lead Rescue Bar */}
          {!leadCaptured && messages.length >= 3 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!leadPhone.trim()) return;
                const num = leadPhone.trim();
                setLeadPhone("");
                void sendMessage(`ده رقم الواتساب بتاعي ${num} ابعتولي كود التجربة وكلموني`);
              }}
              className="flex items-center gap-1.5 border-t border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px]"
            >
              <input
                value={leadPhone}
                onChange={(e) => setLeadPhone(e.target.value)}
                placeholder="سيب رقم الواتساب (010...) نكلمك بالعرض"
                dir="ltr"
                className="flex-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-left text-[11px] text-[#0a0a0d] placeholder-[#8b95a8] outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={loading || leadPhone.trim().length < 10}
                className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white transition hover:bg-emerald-700 disabled:opacity-40"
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
            className="flex items-center gap-2 border-t border-[#dce0e7] bg-white p-3"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="اكتب سؤالك هنا..."
              className="flex-1 rounded-xl border border-[#dce0e7] bg-[#f7f8fa] px-3.5 py-2 text-xs text-[#0a0a0d] placeholder-[#8b95a8] outline-none transition focus:border-[#0a4fd1] focus:bg-white"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="grid h-9 w-9 place-items-center rounded-xl bg-[#0a4fd1] text-white transition hover:bg-[#063a9e] disabled:opacity-40"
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
