import React from "react";
import { Check } from "lucide-react";

/**
 * Exact Metrivo Hero Curved Stream Centerpiece in DarTech Midnight Navy & Luminous Sky Blue.
 * Uses pixel-based SVG <textPath startOffset> (guaranteed in Chromium/Safari/Firefox)
 * so the 4 chaos streams spread wide across the right curves and the 1 laser-clean
 * stream glows across the full left beam.
 */
const CHAOS_PATHS = [
  {
    id: "pf-chaos-1",
    label: "الدفاتر",
    labelX: 1365,
    labelY: 32,
    d: "M 700 182 C 920 182, 1100 56, 1395 50",
    text: "فاتورة ورشة الأمل ضاعت؟ مين خد تيل الصني؟  •  فين دفتر الآجل؟",
    startPx: 230,
    endPx: 145,
    dur: "14s",
  },
  {
    id: "pf-chaos-2",
    label: "المخزون",
    labelX: 1365,
    labelY: 110,
    d: "M 700 182 C 930 182, 1110 130, 1395 126",
    text: "الرصيد طالع بالسالب تاني — السعر القديم كام؟  •  المساعد خلص",
    startPx: 255,
    endPx: 165,
    dur: "16s",
  },
  {
    id: "pf-chaos-3",
    label: "الآجل",
    labelX: 1365,
    labelY: 192,
    d: "M 700 182 C 940 186, 1120 206, 1395 208",
    text: "كشف حساب الحرفيين متأخر 14 يوم بدون تذكير  •  شيك المورد بكره",
    startPx: 225,
    endPx: 140,
    dur: "15s",
  },
  {
    id: "pf-chaos-4",
    label: "البدائل",
    labelX: 1365,
    labelY: 264,
    d: "M 700 182 C 930 198, 1115 274, 1395 280",
    text: "الأصلي خلصان — إيه البديل اللي يركب لإلنترا؟  •  رقم OEM الكورولا",
    startPx: 245,
    endPx: 160,
    dur: "17s",
  },
];

export default function MetrivoHeroStream() {
  return (
    <div className="relative mx-auto mt-8 w-full max-w-[1440px] select-none overflow-hidden pt-2">
      {/* Side Status Labels — RTL natural: Before (Right) -> Center Hub -> After (Left) */}
      <div className="mx-auto flex max-w-[1320px] items-center justify-between px-6 text-[11px] font-medium">
        <span className="inline-flex items-center gap-2 text-slate-300/80">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
          قبل PartFlow
        </span>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#9bc4ff] px-3.5 py-1 text-[11px] font-semibold text-[#041430] shadow-[0_0_32px_rgba(155,196,255,0.4)]">
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
          منظّم تلقائيًا
        </span>

        <span className="inline-flex items-center gap-2 text-[#9bc4ff]">
          مع PartFlow
          <span className="h-1.5 w-1.5 rounded-full bg-[#9bc4ff]" />
        </span>
      </div>

      {/* Curved Flowing SVG Canvas */}
      <div className="relative h-[300px] w-full" dir="ltr">
        <svg viewBox="0 0 1400 300" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="dtCleanBeamLeft" x1="100%" y1="0%" x2="0%" y2="0%">
              <stop offset="0%" stopColor="#9bc4ff" stopOpacity="1" />
              <stop offset="65%" stopColor="#5a9cff" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#0a4fd1" stopOpacity="0.18" />
            </linearGradient>

            <radialGradient id="dtHubHalo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#9bc4ff" stopOpacity="0.42" />
              <stop offset="55%" stopColor="#0a4fd1" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#041430" stopOpacity="0" />
            </radialGradient>

            {/* Clean single output path (left-to-right so text stays upright) */}
            <path id="pf-clean-beam" d="M 10 124 C 240 148, 460 182, 700 182" />

            {CHAOS_PATHS.map((p) => (
              <path key={p.id} id={p.id} d={p.d} />
            ))}
          </defs>

          {/* 4 Converging Chaos Paths on the RIGHT with Real Curved Flowing <textPath> */}
          {CHAOS_PATHS.map((p) => (
            <g key={p.id}>
              <use href={`#${p.id}`} fill="none" stroke="rgba(165, 194, 238, 0.2)" strokeWidth="1.25" />

              <text
                x={p.labelX}
                y={p.labelY}
                textAnchor="end"
                fill="rgba(176, 200, 236, 0.55)"
                fontSize="11"
                fontFamily="Alexandria, sans-serif"
                fontWeight="500"
              >
                {p.label}
              </text>

              <text
                fill="rgba(220, 234, 252, 0.68)"
                fontSize="12"
                fontFamily="Alexandria, sans-serif"
                fontWeight="400"
                textAnchor="start"
                dy="-7"
              >
                <textPath href={`#${p.id}`} startOffset={p.startPx}>
                  {p.text}
                  <animate
                    attributeName="startOffset"
                    values={`${p.startPx};${p.endPx};${p.startPx}`}
                    dur={p.dur}
                    repeatCount="indefinite"
                  />
                </textPath>
              </text>
            </g>
          ))}

          {/* Single Glowing Clean Output Beam on the LEFT */}
          <use href="#pf-clean-beam" fill="none" stroke="url(#dtCleanBeamLeft)" strokeWidth="2.4" />
          <use href="#pf-clean-beam" fill="none" stroke="#c6dfff" strokeWidth="6" opacity="0.12" />

          {/* Clean Stream Flowing Text Curving Directly Along the Output Beam */}
          <text
            fill="#e6f1ff"
            fontSize="12.5"
            fontFamily="Alexandria, sans-serif"
            fontWeight="500"
            textAnchor="start"
            dy="-10"
          >
            <textPath href="#pf-clean-beam" startOffset={115}>
              ✓ فاتورة 1042 نقدي · 490 ج.م  ·  تحديث المخزون والخزينة  ·  بديل صني رف B-01 معتمد ✓
              <animate
                attributeName="startOffset"
                values="155;75;155"
                dur="15s"
                repeatCount="indefinite"
              />
            </textPath>
          </text>

          {/* Center Glowing Hub Aura & Concentric Rings */}
          <circle cx="700" cy="182" r="76" fill="url(#dtHubHalo)" />
          <circle cx="700" cy="182" r="46" fill="none" stroke="rgba(155,196,255,0.25)" strokeWidth="1" />
          <circle cx="700" cy="182" r="32" fill="#9bc4ff" />

          {/* Clean Geometric Flow Node Icon Inside Center Circle */}
          <g transform="translate(686, 168)" stroke="#041430" strokeWidth="2.2" strokeLinecap="round" fill="none">
            <circle cx="6" cy="7" r="2.6" />
            <circle cx="6" cy="21" r="2.6" />
            <circle cx="22" cy="14" r="2.6" />
            <path d="M 8.6 7 C 14 7, 14 14, 19.4 14" />
            <path d="M 8.6 21 C 14 21, 14 14, 19.4 14" />
          </g>
        </svg>
      </div>
    </div>
  );
}
