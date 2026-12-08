import React from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";

const CHAOS_LINES = [
  { label: "الدفاتر", text: "فاتورة ورشة الأمل ضاعت؟ مين خد تيل الصني؟", y: 48 },
  { label: "المخزون", text: "الرصيد طالع بالسالب تاني — السعر القديم كام؟", y: 112 },
  { label: "الآجل", text: "كشف حساب الحرفيين متأخر 14 يوم بدون تذكير", y: 176 },
  { label: "البدائل", text: "الأصلي خلصان — إيه البديل اللي يركب لإلنترا؟", y: 240 },
];

export default function MetrivoHeroStream() {
  return (
    <div className="relative mx-auto mt-10 max-w-[1260px] select-none overflow-hidden pt-4">
      {/* Top left / right labels matching Metrivo Hero (dir="ltr" aligns labels with SVG chaos-left -> clean-right) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-4 text-[11px] font-semibold" dir="ltr">
        <span className="inline-flex items-center gap-2 text-slate-300">
          <span className="h-2 w-2 rounded-full bg-rose-400" />
          قبل PartFlow
        </span>
        <span
          className="inline-flex items-center gap-1.5 rounded-full bg-[#7cb2ff] px-3.5 py-1 text-[11px] font-extrabold text-[#041430] shadow-[0_0_24px_rgba(124,178,255,0.45)]"
          dir="rtl"
        >
          <Check className="h-3.5 w-3.5 stroke-[3]" />
          منظّم تلقائيًا داخل PartFlow 11.0
        </span>
        <span className="inline-flex items-center gap-2 text-[#9cc4ff]">
          مع PartFlow
          <span className="h-2 w-2 rounded-full bg-[#7cb2ff]" />
        </span>
      </div>

      {/* SVG Chaos -> Hub -> Clean Single Line Visualization */}
      <div className="relative h-[280px] w-full" dir="ltr">
        <svg viewBox="0 0 1200 280" className="h-full w-full" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="dtCleanBeam" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#7cb2ff" stopOpacity="1" />
              <stop offset="100%" stopColor="#0a4fd1" stopOpacity="0.25" />
            </linearGradient>
            <radialGradient id="dtHubGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#7cb2ff" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#7cb2ff" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* 4 Converging Chaos Paths */}
          {CHAOS_LINES.map((line, i) => {
            const pathD = `M 30 ${line.y} C 240 ${line.y}, 360 ${145 + (i - 1.5) * 14}, 600 145`;
            return (
              <g key={line.label}>
                <path d={pathD} fill="none" stroke="rgba(148,176,220,0.22)" strokeWidth="1.5" />
                <motion.circle
                  r="3"
                  fill="#9cc4ff"
                  animate={{ opacity: [0.2, 0.9, 0.2] }}
                  transition={{ duration: 2.6 + i * 0.4, repeat: Infinity }}
                  cx={190 + i * 35}
                  cy={line.y + (145 - line.y) * 0.28}
                />
                <foreignObject x="28" y={line.y - 24} width="410" height="30">
                  <div
                    xmlns="http://www.w3.org/1999/xhtml"
                    dir="rtl"
                    className="flex items-center justify-end gap-2 text-right font-sans text-[12px] text-slate-200/75"
                  >
                    <span className="truncate">{line.text}</span>
                    <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                      {line.label}
                    </span>
                  </div>
                </foreignObject>
              </g>
            );
          })}

          {/* Single Laser-Clean Output Beam (Center Hub -> Right Edge) */}
          <motion.path
            d="M 600 145 C 780 145, 960 128, 1185 110"
            fill="none"
            stroke="url(#dtCleanBeam)"
            strokeWidth="2.5"
            initial={{ pathLength: 0.4, opacity: 0.7 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 1.4, ease: "easeOut" }}
          />

          {/* Glowing Clean Stream Telemetry Pill (pure RTL foreignObject so Arabic + numbers never flip!) */}
          <foreignObject x="655" y="96" width="525" height="36">
            <div
              xmlns="http://www.w3.org/1999/xhtml"
              dir="rtl"
              className="inline-flex items-center gap-2 rounded-full border border-[#7cb2ff]/30 bg-[#071f4a]/80 px-3.5 py-1 text-[12px] font-semibold text-[#dcebff] shadow-[0_0_20px_rgba(124,178,255,0.18)]"
            >
              <span className="text-[#7cb2ff]">✓</span>
              <span>فاتورة #1042 نقدي · 490 ج.م ← تحديث المخزون والخزينة · بديل صني رف B-01</span>
            </div>
          </foreignObject>

          {/* Center Glowing Hub Aura */}
          <circle cx="600" cy="145" r="62" fill="url(#dtHubGlow)" />
          <circle cx="600" cy="145" r="34" fill="#7cb2ff" />
          <circle cx="600" cy="145" r="44" fill="none" stroke="rgba(124,178,255,0.35)" strokeWidth="1" />
        </svg>

        {/* Center DarTech / PartFlow Icon Overlay */}
        <div className="pointer-events-none absolute left-1/2 top-[145px] grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#7cb2ff] text-[#041430] shadow-[0_0_40px_rgba(124,178,255,0.55)]">
          <span className="font-latin text-xl font-black">P</span>
        </div>
      </div>
    </div>
  );
}
