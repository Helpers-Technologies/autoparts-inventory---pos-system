import React from "react";

const CHAOS_PATHS_AR = [
  {
    id: "pf-chaos-1",
    label: "الحسابات",
    d: "M 700 182 C 920 182, 1100 56, 1395 50",
    text: "فاتورة ورشة الأمل فين؟ مين خد تيل الصني؟  •  فين دفتر الآجل؟",
    startPx: 230,
    endPx: 145,
    dur: "14s",
  },
  {
    id: "pf-chaos-2",
    label: "المخزون",
    d: "M 700 182 C 930 182, 1110 130, 1395 126",
    text: "الرصيد طالع بالسالب تاني — السعر القديم كام؟  •  المساعد خلص",
    startPx: 255,
    endPx: 165,
    dur: "16s",
  },
  {
    id: "pf-chaos-3",
    label: "الآجل",
    d: "M 700 182 C 940 186, 1120 206, 1395 208",
    text: "حساب ورشة الحرفيين متأخر 14 يوم ومحدش فكّرك  •  شيك المورد بكره",
    startPx: 225,
    endPx: 140,
    dur: "15s",
  },
  {
    id: "pf-chaos-4",
    label: "البدائل",
    d: "M 700 182 C 930 198, 1115 274, 1395 280",
    text: "الأصلي خلصان — إيه البديل اللي يركب لإلنترا؟  •  رقم OEM الكورولا",
    startPx: 245,
    endPx: 160,
    dur: "17s",
  },
];

const CHAOS_PATHS_EN = [
  {
    id: "pf-chaos-en-1",
    label: "Ledgers",
    d: "M 5 50 C 300 56, 480 182, 700 182",
    text: "Where is Al-Amal Garage's invoice? Who took the Sunny pads?",
    startPx: 75,
    endPx: 155,
    dur: "14s",
  },
  {
    id: "pf-chaos-en-2",
    label: "Stock",
    d: "M 5 126 C 290 130, 470 182, 700 182",
    text: "Negative stock balance again — what was the old cost?",
    startPx: 95,
    endPx: 175,
    dur: "16s",
  },
  {
    id: "pf-chaos-en-3",
    label: "Credit",
    d: "M 5 208 C 280 206, 460 186, 700 182",
    text: "Workshop statement overdue 14 days — supplier check due tomorrow",
    startPx: 70,
    endPx: 150,
    dur: "15s",
  },
  {
    id: "pf-chaos-en-4",
    label: "Alts",
    d: "M 5 280 C 285 274, 470 198, 700 182",
    text: "OEM out of stock — what fits Elantra MD? Check Corolla OEM",
    startPx: 85,
    endPx: 165,
    dur: "17s",
  },
];

export default function MetrivoHeroStream({ lang = "ar" }) {
  const isEn = lang === "en";
  const chaosPaths = isEn ? CHAOS_PATHS_EN : CHAOS_PATHS_AR;
  const mobileChaosCards = isEn
    ? [
        { label: "Ledgers", text: "Lost invoice? Where's the credit book?" },
        { label: "Stock", text: "Negative stock again — old cost?" },
        { label: "Credit", text: "Overdue 14 days — supplier check due" },
        { label: "Alts", text: "OEM out — what fits Elantra MD?" },
      ]
    : [
        { label: "الحسابات", text: "فاتورة الورشة فين؟ مين خد تيل الصني؟" },
        { label: "المخزون", text: "الرصيد بالسالب تاني — السعر القديم كام؟" },
        { label: "الآجل", text: "حساب متأخر 14 يوم وشيك المورد بكره" },
        { label: "البدائل", text: "الأصلي خلصان — إيه البديل لإلنترا؟" },
      ];

  return (
    <div className="relative mx-auto mt-6 w-full max-w-[1440px] select-none overflow-hidden md:mt-2 md:pt-1">
      {/* ── MOBILE DEDICATED VERTICAL FLOW (ZERO CLIPPING ON PHONES) ──── */}
      <div className="px-4 pb-2 md:hidden" dir={isEn ? "ltr" : "rtl"}>
        <div className="mb-2.5 flex items-center justify-center gap-2 text-[11px] font-medium text-slate-300/85">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
          <span>{isEn ? "Before PartFlow" : "قبل PartFlow"}</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {mobileChaosCards.map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-white/10 bg-white/[0.045] px-3 py-2.5 text-start backdrop-blur-sm"
            >
              <div className="text-[10px] font-semibold text-[#9bc4ff]/80">{item.label}</div>
              <p className="mt-1 text-[11px] leading-snug text-slate-200/85">{item.text}</p>
            </div>
          ))}
        </div>

        {/* Converging Vertical Connector Lines → Center Glowing Orb */}
        <div className="relative mx-auto flex flex-col items-center">
          <svg viewBox="0 0 280 56" className="h-12 w-full max-w-[280px]" aria-hidden="true">
            <path d="M 35 0 C 35 32, 140 24, 140 56" fill="none" stroke="rgba(165,194,238,0.28)" strokeWidth="1.2" />
            <path d="M 105 0 C 105 28, 140 26, 140 56" fill="none" stroke="rgba(165,194,238,0.28)" strokeWidth="1.2" />
            <path d="M 175 0 C 175 28, 140 26, 140 56" fill="none" stroke="rgba(165,194,238,0.28)" strokeWidth="1.2" />
            <path d="M 245 0 C 245 32, 140 24, 140 56" fill="none" stroke="rgba(165,194,238,0.28)" strokeWidth="1.2" />
          </svg>

          <div className="relative -my-2 grid h-14 w-14 place-items-center rounded-full bg-[#9bc4ff] shadow-[0_0_34px_rgba(155,196,255,0.45)] ring-8 ring-[#9bc4ff]/15">
            <svg viewBox="0 0 28 28" className="h-6 w-6 rotate-90" stroke="#041430" strokeWidth="2.2" strokeLinecap="round" fill="none">
              <circle cx="6" cy="7" r="2.6" />
              <circle cx="6" cy="21" r="2.6" />
              <circle cx="22" cy="14" r="2.6" />
              <path d="M 8.6 7 C 14 7, 14 14, 19.4 14" />
              <path d="M 8.6 21 C 14 21, 14 14, 19.4 14" />
            </svg>
          </div>

          <div className="h-7 w-[2px] bg-gradient-to-b from-[#9bc4ff] via-[#5a9cff] to-[#0a4fd1]/50" />
        </div>

        <div className="mb-2 flex items-center justify-center gap-2 text-[11px] font-medium text-[#9bc4ff]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#9bc4ff]" />
          <span>{isEn ? "With PartFlow" : "مع PartFlow"}</span>
        </div>

        <div className="rounded-2xl border border-[#9bc4ff]/35 bg-[#0a4fd1]/20 px-3.5 py-3 text-center text-[11.5px] font-medium leading-relaxed text-[#e6f1ff] shadow-[0_10px_28px_rgba(10,79,209,0.25)] backdrop-blur-md">
          {isEn
            ? "✓ Inv #1042 Cash · Stock & Drawer Synced · Sunny Alt Shelf B-01 ✓"
            : "✓ فاتورة 1042 كاش · المخزون والدرج اتظبطوا لوحدهم · بديل صني رف B-01 ✓"}
        </div>
      </div>

      {/* ── DESKTOP CURVED FLOWING <textPath> SVG CANVAS ──────────────── */}
      <div className="hidden md:block">
        {/* Side Status Labels */}
        <div className="mx-auto flex max-w-[1320px] items-center justify-between px-6 text-[11px] font-medium">
          <span className="inline-flex items-center gap-2 text-slate-300/80">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
            {isEn ? "Before PartFlow" : "قبل PartFlow"}
          </span>

          <span className="inline-flex items-center gap-2 text-[#9bc4ff]">
            {isEn ? "With PartFlow" : "مع PartFlow"}
            <span className="h-1.5 w-1.5 rounded-full bg-[#9bc4ff]" />
          </span>
        </div>

        {/* Curved Flowing SVG Canvas */}
        <div className="relative -mt-2 h-[285px] w-full" dir="ltr">
        <svg viewBox="0 0 1400 285" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient
              id="dtCleanBeam"
              x1={isEn ? "0%" : "100%"}
              y1="0%"
              x2={isEn ? "100%" : "0%"}
              y2="0%"
            >
              <stop offset="0%" stopColor="#9bc4ff" stopOpacity="1" />
              <stop offset="65%" stopColor="#5a9cff" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#0a4fd1" stopOpacity="0.18" />
            </linearGradient>

            <radialGradient id="dtHubHalo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#9bc4ff" stopOpacity="0.42" />
              <stop offset="55%" stopColor="#0a4fd1" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#041430" stopOpacity="0" />
            </radialGradient>

            <path
              id="pf-clean-beam"
              d={isEn ? "M 700 182 C 940 182, 1160 148, 1390 124" : "M 10 124 C 240 148, 460 182, 700 182"}
            />

            {chaosPaths.map((p) => (
              <path key={p.id} id={p.id} d={p.d} />
            ))}
          </defs>

          {/* 4 Converging Chaos Paths */}
          {chaosPaths.map((p, idx) => (
            <g key={p.id}>
              <use href={`#${p.id}`} fill="none" stroke="rgba(165, 194, 238, 0.2)" strokeWidth="1.25" />

              <text
                x={isEn ? 35 : 1365}
                y={[32, 110, 192, 264][idx]}
                textAnchor={isEn ? "start" : "end"}
                fill="rgba(176, 200, 236, 0.55)"
                fontSize="11"
                fontFamily={isEn ? "Poppins, sans-serif" : "Alexandria, sans-serif"}
                fontWeight="500"
              >
                {p.label}
              </text>

              <text
                fill="rgba(220, 234, 252, 0.68)"
                fontSize="12"
                fontFamily={isEn ? "Poppins, sans-serif" : "Alexandria, sans-serif"}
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

          {/* Single Glowing Clean Output Beam */}
          <use href="#pf-clean-beam" fill="none" stroke="url(#dtCleanBeam)" strokeWidth="2.4" />
          <use href="#pf-clean-beam" fill="none" stroke="#c6dfff" strokeWidth="6" opacity="0.12" />

          {/* Clean Stream Flowing Text */}
          <text
            fill="#e6f1ff"
            fontSize="12.5"
            fontFamily={isEn ? "Poppins, sans-serif" : "Alexandria, sans-serif"}
            fontWeight="500"
            textAnchor="start"
            dy="-10"
          >
            <textPath href="#pf-clean-beam" startOffset={isEn ? 75 : 115}>
              {isEn
                ? "✓ Inv #1042 Cash  →  Stock & Drawer Synced  ·  Sunny Alt Shelf B-01 ✓"
                : "✓ فاتورة 1042 كاش  ·  المخزون والدرج اتظبطوا لوحدهم  ·  بديل صني رف B-01 ✓"}
              <animate
                attributeName="startOffset"
                values={isEn ? "60;135;60" : "155;75;155"}
                dur="15s"
                repeatCount="indefinite"
              />
            </textPath>
          </text>

          {/* Center Glowing Hub Aura & Concentric Rings */}
          <circle cx="700" cy="182" r="76" fill="url(#dtHubHalo)" />
          <circle cx="700" cy="182" r="46" fill="none" stroke="rgba(155,196,255,0.25)" strokeWidth="1" />
          <circle cx="700" cy="182" r="32" fill="#9bc4ff" />

          {/* Clean Natural Flow Node Icon Inside Center Circle */}
          <g
            transform={isEn ? "translate(686, 168)" : "translate(714, 168) scale(-1, 1)"}
            stroke="#041430"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          >
            <circle cx="6" cy="7" r="2.6" />
            <circle cx="6" cy="21" r="2.6" />
            <circle cx="22" cy="14" r="2.6" />
            <path d="M 8.6 7 C 14 7, 14 14, 19.4 14" />
            <path d="M 8.6 21 C 14 21, 14 14, 19.4 14" />
          </g>
        </svg>
        </div>
      </div>
    </div>
  );
}
