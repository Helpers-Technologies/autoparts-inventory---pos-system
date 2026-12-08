import React, { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ShieldAlert, ShieldCheck, Trash2, MoreHorizontal } from "lucide-react";

function Step1Visual({ isEn }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-700/80 bg-[#1e2430] p-3 text-left font-latin text-white shadow-inner" dir="ltr">
      {/* Mini Edge/Chrome Downloads Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-2 text-[11px] font-semibold text-slate-200">
        <span>Downloads</span>
        <span className="text-[10px] font-normal text-slate-400">Edge / Chrome</span>
      </div>

      {/* Download Row */}
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#272f3e] px-2.5 py-2">
        <div className="flex min-w-0 items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0">
            <div className="truncate text-[10.5px] font-medium text-slate-100">
              PartFlow-Setup.exe isn&apos;t commonly downloaded.
            </div>
            <div className="text-[9.5px] text-slate-400">Make sure you trust it before you open it.</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="grid h-6 w-6 place-items-center rounded text-slate-500">
            <Trash2 className="h-3.5 w-3.5" />
          </span>
          <span className="relative grid h-6 w-6 place-items-center rounded-md bg-[#3b82f6]/25 text-white ring-2 ring-[#60a5fa]">
            <MoreHorizontal className="h-3.5 w-3.5" />
            <span className="absolute -top-2 -right-1.5 grid h-4 w-4 place-items-center rounded-full bg-[#2563eb] text-[9px] font-bold text-white shadow">
              1
            </span>
          </span>
        </div>
      </div>

      {/* Dropdown Menu Popout */}
      <div className="mt-2 flex justify-end">
        <div className="w-44 rounded-lg border border-white/15 bg-[#161b24] p-1 shadow-xl">
          <div className="flex items-center gap-2 rounded px-2 py-1 text-[10px] text-slate-500">
            <Trash2 className="h-3 w-3" />
            <span>Delete</span>
          </div>
          <div className="relative mt-0.5 flex items-center justify-between rounded-md bg-[#2563eb] px-2.5 py-1.5 text-[10.5px] font-semibold text-white ring-2 ring-[#93c5fd]/70">
            <span>Keep</span>
            <span className="rounded bg-white/20 px-1.5 py-0.5 font-sans text-[9px] font-bold">
              {isEn ? "Click #2" : "اضغط هنا"}
            </span>
          </div>
          <div className="mt-0.5 rounded px-2 py-1 text-[9.5px] text-slate-500">Report this file as safe</div>
        </div>
      </div>
    </div>
  );
}

function Step2Visual({ isEn }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-700/80 bg-[#1e2430] p-3.5 text-left font-latin text-white shadow-inner" dir="ltr">
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
        <div>
          <div className="text-[11.5px] font-bold text-white">
            Make sure you trust PartFlow-Setup.exe
          </div>
          <p className="mt-1 text-[9.5px] leading-relaxed text-slate-400">
            Microsoft Defender SmartScreen couldn&apos;t verify if this file is safe because it isn&apos;t commonly downloaded.
          </p>
        </div>
      </div>

      {/* Action Buttons Row */}
      <div className="mt-3 flex items-center justify-end gap-2">
        <span className="rounded-md border border-white/15 bg-[#2a3242] px-3 py-1 text-[10px] text-slate-300">
          Cancel
        </span>
        <div className="relative inline-flex items-center overflow-hidden rounded-md bg-[#93c5fd] text-[#0b192c]">
          <span className="px-2.5 py-1 text-[10px] font-semibold opacity-70">Delete</span>
          <span className="relative flex items-center border-l border-[#0b192c]/20 bg-[#3b82f6] px-1.5 py-1 text-white ring-2 ring-inset ring-white">
            <ChevronDown className="h-3 w-3" />
          </span>
          <span className="absolute -top-2 -right-1.5 grid h-4 w-4 place-items-center rounded-full bg-[#2563eb] text-[9px] font-bold text-white shadow">
            1
          </span>
        </div>
      </div>

      {/* Keep Anyway Popout */}
      <div className="mt-2 flex justify-end">
        <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/50 bg-emerald-600 px-3 py-1.5 text-[10.5px] font-bold text-white shadow-lg ring-2 ring-emerald-300/60">
          <span>Keep anyway</span>
          <span className="rounded bg-black/20 px-1.5 py-0.5 font-sans text-[9px]">
            {isEn ? "Click #2" : "اختار دي"}
          </span>
        </div>
      </div>
    </div>
  );
}

function Step3Visual({ isEn }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-[#2c6cb0]/60 bg-gradient-to-br from-[#0e4a8a] to-[#083466] p-3.5 text-left font-latin text-white shadow-inner" dir="ltr">
      <div className="text-[12px] font-semibold text-white">Windows protected your PC</div>
      <p className="mt-1 text-[9.5px] leading-relaxed text-blue-100/85">
        Microsoft Defender SmartScreen prevented an unrecognized app from starting.
      </p>

      {/* More info highlighted */}
      <div className="mt-2 flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded bg-white/15 px-2 py-0.5 text-[10.5px] font-semibold text-white underline decoration-white underline-offset-2 ring-2 ring-[#93c5fd]">
          <span>More info</span>
        </span>
        <span className="rounded bg-[#2563eb] px-1.5 py-0.5 font-sans text-[9px] font-bold text-white">
          {isEn ? "1. Click here" : "1. اضغط هنا الأول"}
        </span>
      </div>

      {/* Publisher line + Run anyway */}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/15 pt-2.5">
        <div className="text-[9.5px] text-blue-100/80">App: PartFlow-Setup.exe</div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-[#041430] shadow ring-2 ring-white/80">
            <span>Run anyway</span>
            <span className="rounded bg-[#041430]/15 px-1 font-sans text-[8.5px]">
              {isEn ? "#2" : "2"}
            </span>
          </span>
          <span className="rounded border border-white/25 bg-white/10 px-2 py-1 text-[9.5px] text-blue-100/70">
            Don&apos;t run
          </span>
        </div>
      </div>
    </div>
  );
}

export default function DownloadTrustGuide({ lang = "ar", open, onToggle, alwaysOpenDesktop = false }) {
  const isEn = lang === "en";
  const [step, setStep] = useState(0);

  const steps = isEn
    ? [
        {
          title: "1. Click (•••) then Keep",
          desc: "In the Downloads bar, click the three dots next to PartFlow-Setup.exe and select Keep.",
          visual: <Step1Visual isEn={isEn} />,
        },
        {
          title: "2. Click arrow (⌄) then Keep anyway",
          desc: "In the confirmation popup, click the small arrow next to Delete, then choose Keep anyway.",
          visual: <Step2Visual isEn={isEn} />,
        },
        {
          title: "3. On Windows blue screen: More info → Run anyway",
          desc: "When opening the installer, if Windows asks for confirmation, click More info then Run anyway.",
          visual: <Step3Visual isEn={isEn} />,
        },
      ]
    : [
        {
          title: "1. اضغط التلت نقط (•••) ← اختار Keep",
          desc: "في قائمة التحميلات (Downloads) اضغط على التلت نقط جنب PartFlow-Setup.exe واختار Keep (الاحتفاظ).",
          visual: <Step1Visual isEn={isEn} />,
        },
        {
          title: "2. اضغط السهم (⌄) جنب Delete ← Keep anyway",
          desc: "في رسالة التأكيد اضغط السهم الصغير جنب زر Delete، واختار Keep anyway عشان التحميل يكمل.",
          visual: <Step2Visual isEn={isEn} />,
        },
        {
          title: "3. عند التشغيل: More info ← Run anyway",
          desc: "لما تفتح ملف التثبيت، لو ويندوز طلعلك الشاشة الزرقاء اضغط More info وبعدها Run anyway وهيتثبت عادي.",
          visual: <Step3Visual isEn={isEn} />,
        },
      ];

  const active = steps[step];

  return (
    <div className="overflow-hidden rounded-2xl border border-[#0a4fd1]/20 bg-white/85 backdrop-blur">
      {/* Header: Always expanded static header on desktop when alwaysOpenDesktop, collapsible on mobile */}
      <button
        type="button"
        onClick={onToggle}
        className={`flex w-full items-center justify-between gap-2.5 px-4 py-3 text-start transition ${
          alwaysOpenDesktop ? "md:pointer-events-none md:cursor-default hover:bg-[#eef4ff]/70 md:hover:bg-transparent" : "hover:bg-[#eef4ff]/70"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#eef4ff] text-[#0a4fd1]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#041430]">
              {isEn
                ? "Download & Install Guide (3 quick steps)"
                : "إرشادات التحميل والتثبيت (3 خطوات سريعة)"}
            </div>
            <div className="truncate text-[10.5px] text-[#526177]">
              {isEn
                ? "100% safe official installer — follow these 3 steps if Edge/Windows prompts you"
                : "الملف آمن 100% — لو المتصفح أو ويندوز طلع رسالة تأكيد، اتبع الـ 3 خطوات دول"}
            </div>
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#0a4fd1] transition-transform duration-200 ${
            alwaysOpenDesktop ? "md:hidden" : ""
          } ${open ? "rotate-180" : ""}`}
        />
      </button>

      <div className={`${open ? "block" : alwaysOpenDesktop ? "hidden md:block" : "hidden"} border-t border-[#041430]/10 bg-[#f8fbff] p-4`}>
          {/* Brief Reassurance */}
          <p className="mb-3 rounded-xl bg-[#eef4ff] px-3 py-2 text-[11px] leading-relaxed text-[#0f2a52]">
            {isEn
              ? "Why this happens: Windows and Edge show this notice for independent desktop software outside the Microsoft Store. PartFlow is 100% offline-safe and built by DarTech."
              : "ليه الرسالة دي بتظهر؟ لأن ويندوز ومتصفح Edge بيطلعوها تلقائي لأي برنامج خارج متجر مايكروسوفت. برنامج PartFlow آمن 100% ومن تطوير شركة DarTech."}
          </p>

          {/* Step Tabs */}
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {steps.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                className={`rounded-xl px-2 py-2 text-[11px] font-semibold transition ${
                  step === idx
                    ? "bg-[#0f2a52] text-white shadow-sm"
                    : "border border-[#dce3ee] bg-white text-[#526177] hover:text-[#041430]"
                }`}
              >
                {isEn ? `Step ${idx + 1}` : `الخطوة ${idx + 1}`}
              </button>
            ))}
          </div>

          {/* Crisp Illustrated Mockup */}
          {active.visual}

          {/* Step Caption + Prev/Next */}
          <div className="mt-3.5 flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#041430]">{active.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#526177]">{active.desc}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1" dir="ltr">
              <button
                type="button"
                onClick={() => setStep((prev) => (prev + (isEn ? -1 : 1) + steps.length) % steps.length)}
                aria-label={isEn ? "Previous step" : "الخطوة التالية"}
                className="grid h-7 w-7 place-items-center rounded-full border border-[#dce3ee] bg-white text-[#041430] transition hover:border-[#0a4fd1]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setStep((prev) => (prev + (isEn ? 1 : -1) + steps.length) % steps.length)}
                aria-label={isEn ? "Next step" : "الخطوة السابقة"}
                className="grid h-7 w-7 place-items-center rounded-full border border-[#dce3ee] bg-white text-[#041430] transition hover:border-[#0a4fd1]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
      </div>
    </div>
  );
}
