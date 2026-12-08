import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  CarFront,
  Check,
  Maximize2,
  MessageCircle,
  Printer,
  Receipt,
  BookOpen,
  Search,
  Smartphone,
  Truck,
  Database,
  FileCheck2,
  WifiOff,
  X,
  Download,
  PlayCircle,
  Barcode,
  Layers,
  ShieldCheck,
} from "lucide-react";

const EASE = [0.22, 1, 0.36, 1];

/** Metrivo's exact numbered section pill: `[ 01 ] ليه PartFlow؟` */
export function SectionPill({ num, label, dark = false }) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border py-1 pl-3.5 pr-1.5 text-[11px] font-medium ${
        dark
          ? "border-white/15 bg-white/10 text-blue-100 backdrop-blur"
          : "border-[#e3e8f0] bg-white text-[#041430]"
      }`}
    >
      <span
        className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 font-latin text-[10px] font-semibold ${
          dark ? "bg-[#9bc4ff]/20 text-[#b4d2ff]" : "bg-[#edf2fa] text-[#063a9e]"
        }`}
      >
        {num}
      </span>
      <span>{label}</span>
    </div>
  );
}

/** Metrivo's exact mini vertical bar-chart strip above each KPI metric */
function MiniEqualizer({ highlightLast = 3, heights = [4, 6, 5, 8, 6, 9, 5, 7, 10, 6, 8, 12, 9, 7, 5] }) {
  return (
    <div className="mb-4 flex h-5 items-end gap-[3px]" dir="ltr">
      {heights.map((h, i) => {
        const isHi = i >= heights.length - highlightLast;
        return (
          <span
            key={i}
            style={{ height: `${h + 4}px` }}
            className={`w-[5px] rounded-[2px] ${isHi ? "bg-[#0a4fd1]" : "bg-[#e2e8f2]"}`}
          />
        );
      })}
    </div>
  );
}

/** Metrivo's signature section bottom divider: mini bars on right + link & dark arrow button on left */
export function MetrivoDividerFooter({ label, onClick, href }) {
  const content = (
    <>
      <span>{label}</span>
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#041430] text-white transition group-hover:bg-[#0a4fd1]">
        <ArrowLeft className="h-4 w-4" />
      </span>
    </>
  );
  return (
    <div className="mt-14 flex items-center justify-between border-t border-[#e3e8f0] pt-5">
      <div className="hidden items-end gap-[3px] sm:flex" dir="ltr">
        {[6, 10, 5, 13, 8, 15, 7, 11, 6, 14, 9, 12, 5, 8, 10, 6].map((h, i) => (
          <span key={i} style={{ height: `${h}px` }} className="w-[2px] rounded-full bg-[#cfd7e6]" />
        ))}
      </div>
      {href ? (
        <a
          href={href}
          className="group inline-flex items-center gap-3 text-xs font-medium text-[#041430] transition hover:text-[#0a4fd1]"
        >
          {content}
        </a>
      ) : (
        <button
          type="button"
          onClick={onClick}
          className="group inline-flex items-center gap-3 text-xs font-medium text-[#041430] transition hover:text-[#0a4fd1]"
        >
          {content}
        </button>
      )}
    </div>
  );
}

/** Exact Metrivo Dot-Matrix + Icon Tile Marquee directly below Hero (metrivo-2-board.png!) */
function MetrivoTileMarquee() {
  const tiles = [
    { kind: "dots" },
    { kind: "icon", Icon: Receipt, label: "POS" },
    { kind: "dots" },
    { kind: "dots" },
    { kind: "icon", Icon: CarFront, label: "352 ماركة" },
    { kind: "dots" },
    { kind: "icon", Icon: Barcode, label: "باركود" },
    { kind: "dots" },
    { kind: "dots" },
    { kind: "icon", Icon: Printer, label: "80mm" },
    { kind: "dots" },
    { kind: "icon", Icon: Truck, label: "Bosta" },
    { kind: "dots" },
    { kind: "icon", Icon: FileCheck2, label: "ETA" },
    { kind: "dots" },
    { kind: "icon", Icon: Smartphone, label: "Mobile" },
    { kind: "dots" },
    { kind: "icon", Icon: ShieldCheck, label: "SQLCipher" },
  ];

  const renderGroup = (prefix) =>
    tiles.map((t, idx) =>
      t.kind === "dots" ? (
        <div
          key={`${prefix}-${idx}`}
          className="dt-dot-tile h-[68px] w-[68px] shrink-0 rounded-2xl border border-[#e3e8f0] bg-white"
        />
      ) : (
        <div
          key={`${prefix}-${idx}`}
          title={t.label}
          className="grid h-[68px] w-[68px] shrink-0 place-items-center rounded-2xl bg-[#0a4fd1] text-white shadow-[0_10px_24px_rgba(10,79,209,0.22)]"
        >
          <t.Icon className="h-6 w-6 stroke-[1.8]" />
        </div>
      )
    );

  return (
    <div className="relative overflow-hidden border-b border-[#e3e8f0] bg-[#f8fafd] py-7" dir="ltr">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-[#f8fafd] to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-[#f8fafd] to-transparent" />
      <div className="dt-marquee-track gap-3">
        <div className="flex gap-3 pr-3">{renderGroup("a")}</div>
        <div className="flex gap-3 pr-3">{renderGroup("b")}</div>
      </div>
    </div>
  );
}

const BOARD_TABS = [
  { id: "pos", label: "نقطة البيع POS", src: "/screens/pos.png", stat: "34 فاتورة اليوم" },
  { id: "catalog", label: "كتالوج 352 ماركة", src: "/screens/catalog.png", stat: "3,058 موديل" },
  { id: "dashboard", label: "لوحة الأرباح", src: "/screens/dashboard.png", stat: "صافي الربح لايف" },
  { id: "inventory", label: "المخزون والرفوف", src: "/screens/inventory.png", stat: "0 رصيد سالب" },
  { id: "dues", label: "الأقساط والشيكات", src: "/screens/dues.png", stat: "كشوف فورية" },
  { id: "einvoicing", label: "الفاتورة الإلكترونية", src: "/screens/einvoicing.png", stat: "ETA & ZATCA" },
];

const CAR_SAMPLES = [
  { id: "sunny", label: "نيسان صني N17", part: "تيل فرامل أمامي Hi-Q", oem: "D1060-1KA1A", shelf: "رف B-01", price: "490 ج.م", alt: "بديل 330 ج.م" },
  { id: "elantra", label: "إلنترا MD", part: "مساعد أمامي KYB ياباني", oem: "54651-3X250", shelf: "رف C-01", price: "1,250 ج.م", alt: "Mando 1,080 ج.م" },
  { id: "corolla", label: "كورولا", part: "فلتر هواء موتور أصلي", oem: "17801-21050", shelf: "رف A-03", price: "165 ج.م", alt: "Sakura 115 ج.م" },
];

const GALLERY_SCREENS = [
  { title: "نقطة البيع السريعة (POS)", tag: "Starter", src: "/screens/pos.png" },
  { title: "كتالوج 352 ماركة سيارة", tag: "Pro", src: "/screens/catalog.png" },
  { title: "الأرباح والمخزون الراكد", tag: "Business", src: "/screens/dashboard.png" },
  { title: "المخزون وتعدد الوحدات", tag: "Starter", src: "/screens/inventory.png" },
  { title: "الفروع والتحويلات", tag: "Business", src: "/screens/branches.png" },
  { title: "الأقساط وحافظة الشيكات", tag: "Pro", src: "/screens/dues.png" },
  { title: "نقل البيانات من سهل", tag: "Pro", src: "/screens/migration.png" },
  { title: "الفاتورة الإلكترونية ETA", tag: "Business", src: "/screens/einvoicing.png" },
];

export default function MetrivoSections({
  onOpenDownload,
  onOpenLightbox,
  dailyInvoices,
  setDailyInvoices,
  stockThousands,
  setStockThousands,
  roi,
  videos,
}) {
  const [boardTab, setBoardTab] = useState("pos");
  const [carId, setCarId] = useState("sunny");
  const [toggles, setToggles] = useState({ noNeg: true, encrypt: true, audit: false });
  const [approval, setApproval] = useState("pending");

  const activeBoard = BOARD_TABS.find((t) => t.id === boardTab) || BOARD_TABS[0];
  const activeCar = CAR_SAMPLES.find((c) => c.id === carId) || CAR_SAMPLES[0];

  return (
    <>
      {/* SIGNATURE METRIVO DOT-MATRIX + ICON TILE MARQUEE */}
      <MetrivoTileMarquee />

      {/* SECTION 01 — METRIVO TWO-TONE EDITORIAL STATEMENT + 4 EQUALIZER KPI COLUMNS */}
      <section className="bg-white px-5 py-28 md:px-8">
        <div className="mx-auto max-w-[1120px]">
          <SectionPill num="01" label="ليه تختار PartFlow" />

          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.6, ease: EASE }}
            className="mt-8 max-w-[980px] text-[26px]/[1.85] font-medium text-[#041430] sm:text-[34px]/[1.85] md:text-[40px]/[1.9]"
          >
            الفواتير في{" "}
            <span className="mx-1.5 inline-grid h-9 w-9 -translate-y-0.5 place-items-center rounded-xl border border-[#dce3ee] bg-[#f7f9fc] align-middle text-[#0a4fd1] shadow-sm md:h-10 md:w-10">
              <Receipt className="h-[18px] w-[18px] stroke-[1.8]" />
            </span>{" "}
            دفاتر، والآجل في{" "}
            <span className="mx-1.5 inline-grid h-9 w-9 -translate-y-0.5 place-items-center rounded-xl border border-[#dce3ee] bg-[#f7f9fc] align-middle text-[#0a4fd1] shadow-sm md:h-10 md:w-10">
              <BookOpen className="h-[18px] w-[18px] stroke-[1.8]" />
            </span>{" "}
            كشاكيل، والبدائل في{" "}
            <span className="mx-1.5 inline-grid h-9 w-9 -translate-y-0.5 place-items-center rounded-xl border border-[#dce3ee] bg-[#f7f9fc] align-middle text-[#0a4fd1] shadow-sm md:h-10 md:w-10">
              <CarFront className="h-[18px] w-[18px] stroke-[1.8]" />
            </span>{" "}
            ذاكرة الصنايعي.{" "}
            <span className="text-[#8a97ad]">
              <span className="font-latin">PartFlow</span> بيلمّ كل حركة في منظومة واحدة هادئة، ويدّيك أرباحك صافية.
            </span>
          </motion.h2>

          {/* 4-Column Equalizer KPI Strip (exact Metrivo proportions) */}
          <div className="mt-16 grid grid-cols-2 border-t border-[#e3e8f0] pt-9 md:grid-cols-4">
            {[
              { big: "8 ثواني", sub: "وقت فاتورة الكاشير بالباركود", hi: 3 },
              { big: "352", sub: "ماركة و 3,058 موديل سيارة مدمجين", hi: 4 },
              { big: "100%", sub: "شغّال أوفلاين بتشفير SQLCipher", hi: 4 },
              { big: "0", sub: "رصيد مخزون سالب أو عجز درج", hi: 1 },
            ].map((kpi, idx) => (
              <div
                key={kpi.big}
                className={`py-4 md:px-7 ${idx > 0 ? "md:border-r md:border-[#e3e8f0]" : "md:pr-0"}`}
              >
                <MiniEqualizer highlightLast={kpi.hi} />
                <div className="text-3xl font-medium leading-tight tracking-[-0.02em] text-[#041430] sm:text-[38px]">
                  {kpi.big}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[#64748b]">{kpi.sub}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 02 — ONE CALM BOARD (REAL FULL-HD PARTFLOW 11.0 SCREENSHOTS) */}
      <section id="board" className="scroll-mt-20 border-t border-[#e3e8f0] bg-[#f7f9fc] px-5 py-28 md:px-8">
        <div className="mx-auto max-w-[1160px]">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <SectionPill num="02" label="لوحة التشغيل الحقيقية" />
              <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-5xl">
                شاشة واحدة هادئة لكل حركة.
              </h2>
            </div>
            <p className="max-w-xs border-r border-[#dce3ee] pr-4 text-xs leading-relaxed text-[#64748b]">
              لقطات حقيقية Full-HD من داخل PartFlow.
              <br />
              بدّل بين الشاشات واضغط لتكبير أي تفصيلة.
            </p>
          </div>

          <div className="mt-12 overflow-hidden rounded-[26px] border border-[#e3e8f0] bg-white shadow-[0_24px_64px_rgba(4,20,48,0.07)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e3e8f0] bg-[#fafbfd] px-5 py-3">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
                </div>
                <span className="hidden items-center gap-2 rounded-lg border border-[#e3e8f0] bg-white px-3 py-1 text-[11px] text-[#94a0b4] sm:inline-flex">
                  <Search className="h-3 w-3" />
                  ابحث عن قطعة، رقم OEM، عميل...
                </span>
              </div>
              <span className="rounded-full bg-[#edf2fa] px-3 py-1 text-[11px] font-medium text-[#063a9e]">
                {activeBoard.stat}
              </span>
            </div>

            <div className="grid lg:grid-cols-12">
              <div className="flex gap-1.5 overflow-x-auto border-b border-[#e3e8f0] bg-[#fafbfd] p-3 lg:col-span-3 lg:flex-col lg:border-b-0 lg:border-l">
                {BOARD_TABS.map((tab) => {
                  const active = tab.id === boardTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBoardTab(tab.id)}
                      className={`shrink-0 rounded-xl px-3.5 py-2.5 text-right text-xs font-medium transition ${
                        active
                          ? "bg-[#041430] text-white"
                          : "text-[#526177] hover:bg-white hover:text-[#041430]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative bg-[#f5f7fb] p-3 lg:col-span-9 md:p-5">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeBoard.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22 }}
                    className="group relative overflow-hidden rounded-2xl border border-[#e3e8f0] bg-white shadow-sm"
                  >
                    <img
                      src={activeBoard.src}
                      alt={activeBoard.label}
                      className="h-auto w-full cursor-zoom-in object-cover"
                      onClick={() => onOpenLightbox({ src: activeBoard.src, title: activeBoard.label })}
                    />
                    <button
                      type="button"
                      onClick={() => onOpenLightbox({ src: activeBoard.src, title: activeBoard.label })}
                      className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-xl bg-[#041430]/85 px-3 py-1.5 text-[11px] font-medium text-white backdrop-blur transition hover:bg-[#0a4fd1]"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      تكبير الشاشة
                    </button>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 03 — METRIVO ASYMMETRIC BENTO WITH REAL 3D STUDIO RENDER (metrivo-3-bento.png!) */}
      <section id="features" className="scroll-mt-20 bg-white px-5 py-28 md:px-8">
        <div className="mx-auto max-w-[1160px]">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <SectionPill num="03" label="المميزات الذكية" />
              <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-5xl">
                أدوات تشيل عنك الزحمة.
              </h2>
            </div>
            <div className="border-r border-[#e3e8f0] pr-4 text-xs leading-relaxed text-[#64748b]">
              سلّمنا تفاصيل التشغيل اليومي.
              <br />
              وخليك أنت صاحب كل قرار.
            </div>
          </div>

          <div className="mt-12 grid gap-5 lg:grid-cols-12">
            {/* Large 8-Col Featured Card with Real 3D Silver Sculpture Backdrop */}
            <div className="relative flex min-h-[440px] flex-col justify-between overflow-hidden rounded-[26px] border border-[#e3e8f0] bg-[#f4f7fc] p-6 lg:col-span-8 md:p-8">
              <img
                src="/brand/bento-3d-tangle.jpg"
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover object-bottom opacity-90"
              />

              {/* Top Row: Minimal Pill Badge + Floating Translucent Metrivo Data Card */}
              <div className="relative z-10 flex flex-col justify-between gap-6 sm:flex-row sm:items-start">
                <span className="inline-flex w-fit rounded-lg border border-[#e3e8f0] bg-white/90 px-3 py-1 text-[11px] font-medium text-[#041430] backdrop-blur">
                  محاكي الكتالوج والبدائل
                </span>

                {/* Floating Metrivo White Card perched over the 3D sculpture */}
                <div className="w-full max-w-[390px] rounded-2xl border border-white bg-white/92 p-5 shadow-[0_18px_45px_rgba(4,20,48,0.09)] backdrop-blur-md">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeCar.id}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -5 }}
                      transition={{ duration: 0.18 }}
                    >
                      <div className="flex items-center justify-between text-[11px] text-[#94a0b4]">
                        <span>#parts-finder · فوري</span>
                        <span className="font-mono text-[#063a9e]" dir="ltr">
                          {activeCar.oem}
                        </span>
                      </div>
                      <div className="mt-2 text-sm font-semibold text-[#041430]">{activeCar.part}</div>
                      <div className="mt-4 grid grid-cols-2 gap-2 text-[11px]">
                        <div className="flex items-center justify-between rounded-lg bg-[#eef4ff] px-2.5 py-1.5">
                          <span className="text-[#64748b]">السعر</span>
                          <span className="font-semibold text-[#063a9e]">{activeCar.price}</span>
                        </div>
                        <div className="flex items-center justify-between rounded-lg bg-[#eef4ff] px-2.5 py-1.5">
                          <span className="text-[#64748b]">الرف</span>
                          <span className="font-semibold text-[#063a9e]">{activeCar.shelf}</span>
                        </div>
                        <div className="col-span-2 flex items-center justify-between rounded-lg bg-emerald-50/90 px-2.5 py-1.5">
                          <span className="text-emerald-700">البديل الجاهز</span>
                          <span className="font-semibold text-emerald-900">{activeCar.alt}</span>
                        </div>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>

              {/* Bottom Clean Car Switcher Pills */}
              <div className="relative z-10 mt-10 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {CAR_SAMPLES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCarId(c.id)}
                      className={`rounded-xl px-3.5 py-1.5 text-[11px] font-medium transition ${
                        carId === c.id
                          ? "bg-[#041430] text-white shadow-sm"
                          : "border border-[#dce3ee] bg-white/90 text-[#47566c] backdrop-blur hover:text-[#041430]"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={onOpenDownload}
                  className="rounded-xl bg-[#041430] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#0a4fd1]"
                >
                  جرّب الكتالوج مجانًا
                </button>
              </div>
            </div>

            {/* Solid Deep DarTech Navy Card (Exact mirror of Metrivo's "Six agents. One straight line." card!) */}
            <div className="flex min-h-[440px] flex-col justify-between rounded-[26px] bg-[#041430] p-8 text-white shadow-[0_24px_56px_rgba(4,20,48,0.2)] lg:col-span-4">
              <div>
                <div className="flex items-center justify-between border-b border-white/15 pb-3.5 text-[11px] font-medium text-[#9bc4ff]">
                  <span>منظومة PartFlow</span>
                  <span className="font-latin text-white/70">6/6</span>
                </div>
                <h3 className="mt-9 text-3xl font-medium leading-[1.24] tracking-[-0.025em]">
                  ست أنظمة.
                  <br />
                  في خط واحد.
                </h3>
                <p className="mt-3 text-xs leading-relaxed text-slate-300/85">
                  من استلام البضاعة للكاشير والباركود والأقساط والضرائب — كله مترابط لحظيًا.
                </p>
              </div>

              {/* Clean Supervisor Approval Micro Widget */}
              <div className="mt-8 rounded-2xl border border-white/12 bg-white/[0.06] p-4 text-xs">
                <div className="text-[10px] font-medium text-[#9bc4ff]">رقابة المالك</div>
                <div className="mt-1 font-medium text-white">اعتماد خصم 15% على فاتورة #418</div>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setApproval("approved")}
                    className={`flex-1 rounded-lg py-1.5 text-[11px] font-medium transition ${
                      approval === "approved" ? "bg-[#9bc4ff] text-[#041430]" : "bg-white/10 text-white hover:bg-white/15"
                    }`}
                  >
                    <Check className="mx-auto inline h-3.5 w-3.5" /> اعتماد
                  </button>
                  <button
                    type="button"
                    onClick={() => setApproval("denied")}
                    className={`flex-1 rounded-lg py-1.5 text-[11px] font-medium transition ${
                      approval === "denied" ? "bg-rose-400 text-[#041430]" : "bg-white/10 text-white hover:bg-white/15"
                    }`}
                  >
                    <X className="mx-auto inline h-3.5 w-3.5" /> رفض
                  </button>
                </div>
              </div>
            </div>
          </div>

          <MetrivoDividerFooter label="شوف كل الباقات والمميزات" href="#pricing" />
        </div>
      </section>

      {/* SECTION 04 — METRIVO CURVED RADIAL INTEGRATIONS HUB + 3 AIRY MICRO-UI CARDS (metrivo-4-proof.png!) */}
      <section className="border-t border-[#e3e8f0] bg-[#f7f9fc] px-5 py-28 md:px-8">
        <div className="mx-auto max-w-[1160px]">
          <div className="mx-auto max-w-xl text-center">
            <SectionPill num="04" label="التكاملات والأجهزة" />
            <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-5xl">
              شغّال مع كل أدوات محلك.
            </h2>
            <p className="mt-3 text-sm text-[#64748b]">
              اربط طابعتك والباركود وشبكة المحل وبوسطه والفاتورة الإلكترونية في دقايق.
            </p>
          </div>

          {/* Exact Metrivo Curved-Wire Radial Hub */}
          <div className="relative mx-auto mt-12 max-w-[920px]" dir="ltr">
            <svg viewBox="0 0 920 190" className="hidden h-[190px] w-full md:block">
              {/* Curved radiating wires from central hub (460, 42) to 6 bottom icon nodes */}
              {[110, 250, 390, 530, 670, 810].map((tx, idx) => (
                <g key={tx}>
                  <path
                    d={`M 460 42 C 460 120, ${tx} 95, ${tx} 148`}
                    fill="none"
                    stroke="#dce3ee"
                    strokeWidth="1.4"
                  />
                  <path
                    d={`M 460 42 C 460 120, ${tx} 95, ${tx} 148`}
                    fill="none"
                    stroke="#0a4fd1"
                    strokeWidth="1.8"
                    className="dt-dash-flow"
                    style={{ animationDelay: `${idx * 0.25}s` }}
                  />
                </g>
              ))}
            </svg>

            {/* Center Glowing DarTech Hub Tile */}
            <div className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-[#041430] text-white shadow-[0_14px_34px_rgba(4,20,48,0.22)] ring-4 ring-[#edf2fa] md:absolute md:left-1/2 md:top-0 md:mb-0 md:-translate-x-1/2">
              <Layers className="h-7 w-7 text-[#9bc4ff]" />
            </div>

            {/* 6 Solid DarTech Blue Square Integration Tiles */}
            <div className="grid grid-cols-3 gap-4 sm:grid-cols-6 md:-mt-10 md:px-8">
              {[
                [Printer, "طابعة 80mm"],
                [WifiOff, "شبكة LAN"],
                [Truck, "بوسطه Bosta"],
                [MessageCircle, "واتساب"],
                [FileCheck2, "ETA & ZATCA"],
                [Smartphone, "الموبايل"],
              ].map(([Icon, name]) => (
                <div key={name} className="flex flex-col items-center gap-2">
                  <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[#0a4fd1] text-white shadow-[0_12px_28px_rgba(10,79,209,0.25)] transition hover:-translate-y-1">
                    <Icon className="h-6 w-6 stroke-[1.8]" />
                  </div>
                  <span className="text-[11px] font-medium text-[#47566c]">{name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Exact 3 Airy Metrivo Micro-UI Cards */}
          <div className="mt-14 grid gap-5 lg:grid-cols-3">
            {/* Micro-Card 1: Connected in 2 minutes */}
            <div className="rounded-[24px] border border-[#e3e8f0] bg-white p-5">
              <div className="grid h-48 place-items-center rounded-2xl bg-[#f2f4f8] p-5">
                <div className="w-full max-w-[265px] rounded-xl border border-[#e3e8f0] bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-medium text-[#041430]">
                    <span className="inline-flex items-center gap-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-[#f2f4f8] text-[#0a4fd1]">
                        <Printer className="h-3.5 w-3.5" />
                      </span>
                      كاشير + باركود
                    </span>
                    <span className="font-latin text-[10px] text-[#94a0b4]">Plug & Play</span>
                  </div>
                  <div className="mt-3.5 flex items-center justify-between rounded-lg bg-[#eef4ff] px-3 py-2 text-[11px] font-medium text-[#063a9e]">
                    <span>✓ متصل وجاهز</span>
                    <span className="font-mono">0:15</span>
                  </div>
                  <div className="mt-3.5 h-1 overflow-hidden rounded-full bg-[#e3e8f0]">
                    <div className="h-full w-4/5 rounded-full bg-[#041430]" />
                  </div>
                </div>
              </div>
              <h3 className="mt-5 text-base font-medium text-[#041430]">شغّال في دقيقتين</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
                تثبيت مباشر على Windows 10/11 بدون مهندس IT أو إعدادات معقدة.
              </p>
            </div>

            {/* Micro-Card 2: Interactive Scoped Toggle Switches */}
            <div className="rounded-[24px] border border-[#e3e8f0] bg-white p-5">
              <div className="grid h-48 place-items-center rounded-2xl bg-[#f2f4f8] p-5">
                <div className="w-full max-w-[265px] space-y-3 rounded-xl border border-[#e3e8f0] bg-white p-4 shadow-sm">
                  {[
                    ["noNeg", "منع الرصيد السالب"],
                    ["encrypt", "تشفير SQLCipher"],
                    ["audit", "سجل تدقيق الحركات"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setToggles((prev) => ({ ...prev, [key]: !prev[key] }))}
                      className="flex w-full items-center justify-between text-xs font-medium text-[#041430]"
                    >
                      <span>{label}</span>
                      <span
                        className={`relative h-5 w-9 rounded-full transition ${
                          toggles[key] ? "bg-[#041430]" : "bg-[#cbd5e1]"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${
                            toggles[key] ? "left-0.5" : "left-4"
                          }`}
                        />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <h3 className="mt-5 text-base font-medium text-[#041430]">صلاحيات تحت إيدك</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
                حدّد صلاحية كل كاشير وفرع مع سجل مراقبة كامل ونسخ مشفّر.
              </p>
            </div>

            {/* Micro-Card 3: Deep Midnight API / ETA Terminal */}
            <div className="rounded-[24px] border border-[#e3e8f0] bg-white p-5">
              <div className="grid h-48 place-items-center rounded-2xl bg-[#f2f4f8] p-5">
                <div
                  className="w-full max-w-[275px] rounded-xl bg-[#041430] p-4 font-mono text-[11px] leading-5 text-slate-200 shadow-lg"
                  dir="ltr"
                >
                  <div className="text-[#9bc4ff]">POST /eta/submit-invoice</div>
                  <div className="mt-1 text-slate-300">{`{ "shop": "Al-Nour Auto",`}</div>
                  <div className="text-slate-300">{`  "bosta_cod": 1480 }`}</div>
                  <div className="mt-1.5 text-emerald-300">→ ETA &amp; Bosta synced ✓</div>
                </div>
              </div>
              <h3 className="mt-5 text-base font-medium text-[#041430]">ربط الضرائب وبوسطه</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
                مزامنة تلقائية مع الفاتورة الإلكترونية وشحنات بوسطه حتى بعد فصل النت.
              </p>
            </div>
          </div>

          <MetrivoDividerFooter label="جرّب كل التكاملات في النسخة التجريبية" onClick={onOpenDownload} />
        </div>
      </section>

      {/* SECTION 05 — VERIFIED SAVINGS RECEIPT + INTERACTIVE ROI CALCULATOR */}
      <section id="proof" className="border-t border-[#e3e8f0] bg-white px-5 py-28 md:px-8">
        <div className="mx-auto max-w-[1160px]">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <SectionPill num="05" label="حاسبة التوفير" />
              <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-5xl">
                شوف محلك هيوفر كام
                <br />
                <span className="text-[#0a4fd1]">بالجنيه والشهر.</span>
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#64748b]">
                حرّك السلايدر على مقاس محلك وشوف PartFlow بيجيب تمنه في كام شهر.
              </p>

              <div className="mt-8 space-y-6 rounded-2xl border border-[#e3e8f0] bg-[#f7f9fc] p-6">
                <div>
                  <div className="flex justify-between text-xs font-medium text-[#041430]">
                    <span>متوسط فواتيرك اليومية</span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-[#0a4fd1] ring-1 ring-[#e3e8f0]">
                      {dailyInvoices} فاتورة / يوم
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={150}
                    step={5}
                    value={dailyInvoices}
                    onChange={(e) => setDailyInvoices(Number(e.target.value))}
                    className="mt-3 w-full accent-[#0a4fd1]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-medium text-[#041430]">
                    <span>قيمة البضاعة التقريبية في المخزن</span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-[#0a4fd1] ring-1 ring-[#e3e8f0]">
                      {stockThousands.toLocaleString("en-US")} ألف ج.م
                    </span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={3000}
                    step={50}
                    value={stockThousands}
                    onChange={(e) => setStockThousands(Number(e.target.value))}
                    className="mt-3 w-full accent-[#0a4fd1]"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-[28px] border border-[#e3e8f0] bg-[#f7f9fc] p-4 md:p-6">
              <div className="rounded-[22px] border border-[#e3e8f0] bg-white p-6 md:p-8">
                <div className="flex items-center justify-between border-b border-dashed border-[#dce3ee] pb-4">
                  <div>
                    <div className="font-latin text-[10px] font-semibold uppercase tracking-[0.14em] text-[#94a0b4]">
                      DARTECH · PARTFLOW RECEIPT
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-[#041430]">إيصال التوفير الشهري المتوقع</div>
                  </div>
                  <span className="rounded-full bg-[#eef4ff] px-3 py-1 font-latin text-[10px] font-semibold tracking-wider text-[#063a9e]">
                    VERIFIED ✓
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#f7f9fc] p-4">
                    <div className="text-[11px] text-[#64748b]">التسريب الشهري</div>
                    <div className="mt-1 font-latin text-2xl font-medium text-[#041430]">
                      {roi.monthlyLoss.toLocaleString("en-US")} <span className="text-xs">ج.م</span>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#eef4ff] p-4">
                    <div className="text-[11px] text-[#063a9e]">التوفير السنوي</div>
                    <div className="mt-1 font-latin text-2xl font-medium text-[#0a4fd1]">
                      {roi.yearlyLoss.toLocaleString("en-US")} <span className="text-xs">ج.م</span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 space-y-2.5 border-y border-dashed border-[#dce3ee] py-4 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#64748b]">استرداد ثمن Starter مدى الحياة</span>
                    <strong className="font-semibold text-[#041430]">في {roi.paybackStarter} شهور</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64748b]">استرداد ثمن Pro مدى الحياة</span>
                    <strong className="font-semibold text-[#0a4fd1]">في {roi.paybackPro} شهور</strong>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onOpenDownload}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#041430] py-3 text-xs font-medium text-white transition hover:bg-[#0a4fd1]"
                >
                  <Download className="h-4 w-4" />
                  ابدأ تجربتك المجانية
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 06 — REAL FULL-HD PRODUCT GALLERY + VIDEOS */}
      <section className="border-t border-[#e3e8f0] bg-[#f7f9fc] px-5 py-28 md:px-8">
        <div className="mx-auto max-w-[1160px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <SectionPill num="06" label="لقطات حقيقية" />
              <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-4xl">
                شوف PartFlow على الطبيعة.
              </h2>
            </div>
            <span className="text-xs text-[#94a0b4]">اضغط على أي شاشة للتكبير Full-HD</span>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {GALLERY_SCREENS.map((item) => (
              <button
                key={item.src}
                type="button"
                onClick={() => onOpenLightbox({ src: item.src, title: item.title })}
                className="group overflow-hidden rounded-[20px] border border-[#e3e8f0] bg-white text-right transition duration-300 hover:-translate-y-1 hover:shadow-[0_14px_34px_rgba(4,20,48,0.08)]"
              >
                <div className="aspect-[16/10] overflow-hidden bg-[#f7f9fc]">
                  <img
                    src={item.src}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 p-3.5">
                  <span className="text-xs font-medium text-[#041430]">{item.title}</span>
                  <span className="shrink-0 rounded-md bg-[#eef4ff] px-2 py-0.5 text-[10px] font-medium text-[#063a9e]">
                    {item.tag}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {videos && videos.some((v) => v.videoUrl) && (
            <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {videos
                .filter((v) => v.videoUrl)
                .map((v) => (
                  <a
                    key={v.id}
                    href={v.videoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#e3e8f0] bg-white p-4 text-xs font-medium text-[#041430] transition hover:border-[#0a4fd1]"
                  >
                    <span className="flex items-center gap-2">
                      <PlayCircle className="h-5 w-5 text-[#0a4fd1]" />
                      {v.titleAr}
                    </span>
                    <span className="text-[10px] text-[#94a0b4]">{v.durationSec}ث</span>
                  </a>
                ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
