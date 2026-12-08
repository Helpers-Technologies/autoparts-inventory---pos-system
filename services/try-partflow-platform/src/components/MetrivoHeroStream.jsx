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

  return (
    <div className="relative mx-auto mt-2 w-full max-w-[1440px] select-none overflow-hidden pt-1">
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
  );
}
