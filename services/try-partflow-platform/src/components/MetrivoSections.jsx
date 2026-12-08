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
  ShieldCheck,
  Smartphone,
  Truck,
  Database,
  FileCheck2,
  WifiOff,
  X,
  Calculator,
  Download,
  PlayCircle,
} from "lucide-react";

const EASE = [0.22, 1, 0.36, 1];

/** Metrivo's exact numbered section pill: `[ 01 ] ليه PartFlow؟` */
export function SectionPill({ num, label, dark = false }) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border py-1 pl-3.5 pr-1.5 text-xs font-semibold ${
        dark
          ? "border-white/15 bg-white/10 text-blue-100"
          : "border-[#dce0e7] bg-white text-[#101114]"
      }`}
    >
      <span
        className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 font-latin text-[10px] font-bold ${
          dark ? "bg-[#7cb2ff]/20 text-[#9cc4ff]" : "bg-[#edf2fa] text-[#063a9e]"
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
    <div className="mb-3 flex h-5 items-end gap-[3px]" dir="ltr">
      {heights.map((h, i) => {
        const isHi = i >= heights.length - highlightLast;
        return (
          <span
            key={i}
            style={{ height: `${h + 4}px` }}
            className={`w-[5px] rounded-[2px] ${isHi ? "bg-[#0a4fd1]" : "bg-[#dce3ee]"}`}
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
    <div className="mt-12 flex items-center justify-between border-t border-[#dce0e7] pt-5">
      <div className="hidden items-end gap-[3px] sm:flex" dir="ltr">
        {[6, 10, 5, 13, 8, 15, 7, 11, 6, 14, 9, 12, 5, 8, 10, 6].map((h, i) => (
          <span key={i} style={{ height: `${h}px` }} className="w-[2px] rounded-full bg-[#c9d3e3]" />
        ))}
      </div>
      {href ? (
        <a
          href={href}
          className="group inline-flex items-center gap-3 text-xs font-bold text-[#041430] transition hover:text-[#0a4fd1]"
        >
          {content}
        </a>
      ) : (
        <button
          type="button"
          onClick={onClick}
          className="group inline-flex items-center gap-3 text-xs font-bold text-[#041430] transition hover:text-[#0a4fd1]"
        >
          {content}
        </button>
      )}
    </div>
  );
}

const BOARD_TABS = [
  { id: "pos", label: "نقطة البيع POS", src: "/screens/pos.png", stat: "34 فاتورة اليوم" },
  { id: "catalog", label: "كتالوج 352 ماركة", src: "/screens/catalog.png", stat: "3,058 موديل" },
  { id: "dashboard", label: "لوحة الأرباح", src: "/screens/dashboard.png", stat: "صافي الربح لايف" },
  { id: "inventory", label: "المخزون والرفوف", src: "/screens/inventory.png", stat: "0 رصيد سالب" },
  { id: "dues", label: "الأقساط والشيكات", src: "/screens/dues.png", stat: "كشوف حساب فورية" },
  { id: "einvoicing", label: "الفاتورة الإلكترونية", src: "/screens/einvoicing.png", stat: "ETA & ZATCA" },
];

const CAR_SAMPLES = [
  { id: "sunny", label: "نيسان صني N17", part: "تيل فرامل أمامي Hi-Q", oem: "D1060-1KA1A", shelf: "رف B-01", price: "490 ج.م", alt: "بديل اقتصادي 330 ج.م" },
  { id: "elantra", label: "هيونداي إلنترا MD", part: "مساعد أمامي KYB ياباني", oem: "54651-3X250", shelf: "رف C-01", price: "1,250 ج.م", alt: "بديل Mando 1,080 ج.م" },
  { id: "corolla", label: "تويوتا كورولا", part: "فلتر هواء موتور أصلي", oem: "17801-21050", shelf: "رف A-03", price: "165 ج.م", alt: "بديل Sakura 115 ج.م" },
];

const GALLERY_SCREENS = [
  { title: "نقطة البيع والكاشير السريع (POS)", tag: "Starter", src: "/screens/pos.png" },
  { title: "دليل ومستكشف قطع الغيار (352 ماركة)", tag: "Pro ⭐", src: "/screens/catalog.png" },
  { title: "لوحة التحكم والأرباح والمخزون الراكد", tag: "Business", src: "/screens/dashboard.png" },
  { title: "المخزون والرفوف وتعدد الوحدات", tag: "Starter", src: "/screens/inventory.png" },
  { title: "الفروع والتحويلات المخزنية", tag: "Business", src: "/screens/branches.png" },
  { title: "المستحقات والأقساط وحافظة الشيكات", tag: "Pro ⭐", src: "/screens/dues.png" },
  { title: "نقل البيانات من سهل و Excel", tag: "Pro ⭐", src: "/screens/migration.png" },
  { title: "الفاتورة الإلكترونية (ETA / ZATCA)", tag: "Business", src: "/screens/einvoicing.png" },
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
  const [toggles, setToggles] = useState({ noNeg: true, encrypt: true, audit: true });
  const [approval, setApproval] = useState("pending");

  const activeBoard = BOARD_TABS.find((t) => t.id === boardTab) || BOARD_TABS[0];
  const activeCar = CAR_SAMPLES.find((c) => c.id === carId) || CAR_SAMPLES[0];

  return (
    <>
      {/* SECTION 01 — METRIVO TWO-TONE EDITORIAL STATEMENT + 4 EQUALIZER KPI COLUMNS */}
      <section className="bg-white px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1160px]">
          <SectionPill num="01" label="ليه PartFlow؟" />

          {/* Exact Metrivo Two-Tone Statement with inline bordered icon chips */}
          <motion.h2
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.6, ease: EASE }}
            className="mt-8 max-w-5xl text-3xl font-semibold leading-[1.45] tracking-[-0.025em] text-[#041430] sm:text-4xl md:text-[46px]"
          >
            الفواتير في{" "}
            <span className="mx-1 inline-grid h-10 w-10 -translate-y-0.5 place-items-center rounded-xl border border-[#dce0e7] bg-[#f7f8fa] align-middle text-[#0a4fd1] shadow-sm">
              <Receipt className="h-5 w-5" />
            </span>{" "}
            دفاتر، الآجل في{" "}
            <span className="mx-1 inline-grid h-10 w-10 -translate-y-0.5 place-items-center rounded-xl border border-[#dce0e7] bg-[#f7f8fa] align-middle text-[#0a4fd1] shadow-sm">
              <BookOpen className="h-5 w-5" />
            </span>{" "}
            كشاكيل، والبدائل في{" "}
            <span className="mx-1 inline-grid h-10 w-10 -translate-y-0.5 place-items-center rounded-xl border border-[#dce0e7] bg-[#f7f8fa] align-middle text-[#0a4fd1] shadow-sm">
              <CarFront className="h-5 w-5" />
            </span>{" "}
            ذاكرة الصنايعي.{" "}
            <span className="text-[#8b95a8]">
              محلك بيضيع وقته في التدوير — PartFlow يلمّ كل حركة في شاشة واحدة هادئة ويدّيك الأرباح صافية.
            </span>
          </motion.h2>

          {/* 4-Column Equalizer KPI Strip (exact Metrivo layout) */}
          <div className="mt-14 grid grid-cols-2 border-t border-[#dce0e7] pt-8 md:grid-cols-4">
            {[
              { big: "8 ثواني", sub: "متوسط وقت فاتورة الكاشير مع الباركود والطباعة الحرارية", hi: 3 },
              { big: "352 ماركة", sub: "و 3,058 موديل سيارة مدمجين مع بدائل القطع والرفوف", hi: 4 },
              { big: "100%", sub: "شغّال أوفلاين بالكامل بقاعدة بيانات SQLCipher مشفّرة", hi: 4 },
              { big: "0", sub: "رصيد مخزون بالسالب أو فروقات درج غير مبررة", hi: 2 },
            ].map((kpi, idx) => (
              <div
                key={kpi.big}
                className={`py-4 md:px-6 ${idx > 0 ? "md:border-r md:border-[#dce0e7]" : "md:pr-0"}`}
              >
                <MiniEqualizer highlightLast={kpi.hi} />
                <div className="text-3xl font-extrabold tracking-tight text-[#041430] sm:text-4xl">{kpi.big}</div>
                <p className="mt-2 text-xs leading-relaxed text-[#47566c]">{kpi.sub}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 02 — ONE CALM BOARD (REAL FULL-HD PARTFLOW 11.0 SCREENSHOTS) */}
      <section id="board" className="border-t border-[#dce0e7] bg-[#f5f7fb] px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <SectionPill num="02" label="لوحة التشغيل الحقيقية" />
              <h2 className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[#041430] sm:text-5xl">
                شاشة واحدة هادئة لكل حركة.
              </h2>
            </div>
            <p className="max-w-sm border-r-2 border-[#dce0e7] pr-4 text-xs leading-relaxed text-[#47566c]">
              دي لقطات حقيقية Full-HD من داخل PartFlow 11.0 — بدّل بين الأقسام واضغط على أي شاشة لتكبيرها.
            </p>
          </div>

          <div className="mt-10 overflow-hidden rounded-[26px] border border-[#dce0e7] bg-white shadow-[0_24px_70px_rgba(4,20,48,0.09)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce0e7] bg-[#f7f8fa] px-5 py-3">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                </div>
                <span className="hidden items-center gap-2 rounded-lg border border-[#dce0e7] bg-white px-3 py-1 text-[11px] text-[#8b95a8] sm:inline-flex">
                  <Search className="h-3 w-3" />
                  ابحث عن قطعة، رقم OEM، عميل، فاتورة...
                </span>
              </div>
              <span className="rounded-full bg-[#edf2fa] px-3 py-1 text-[11px] font-bold text-[#063a9e]">
                {activeBoard.stat}
              </span>
            </div>

            <div className="grid lg:grid-cols-[225px_1fr]">
              <div className="flex gap-1.5 overflow-x-auto border-b border-[#dce0e7] bg-[#fbfcfe] p-3 lg:flex-col lg:border-b-0 lg:border-l">
                {BOARD_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBoardTab(t.id)}
                    className={`shrink-0 rounded-xl px-3.5 py-2.5 text-right text-xs font-bold transition ${
                      boardTab === t.id
                        ? "bg-[#041430] text-white shadow-sm"
                        : "text-[#47566c] hover:bg-[#edf2fa] hover:text-[#041430]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="bg-[#f2f4f8] p-3 md:p-5">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeBoard.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.22 }}
                    className="group relative overflow-hidden rounded-2xl border border-[#dce0e7] bg-white"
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
                      className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-xl bg-[#041430]/85 px-3.5 py-1.5 text-[11px] font-bold text-white backdrop-blur transition hover:bg-[#0a4fd1]"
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

      {/* SECTION 03 — METRIVO ASYMMETRIC FEATURE BENTO + SOLID DEEP-NAVY SUITE CARD (metrivo-3-bento.png) */}
      <section id="features" className="bg-white px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          {/* Exact Metrivo Split Section Header */}
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <SectionPill num="03" label="المميزات الذكية" />
              <h2 className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[#041430] sm:text-5xl">
                أدوات تشيل عنك الزحمة.
              </h2>
            </div>
            <div className="border-r border-[#dce0e7] pr-4 text-xs leading-relaxed text-[#47566c]">
              سلّمنا تفاصيل التشغيل اليومي.
              <br />
              وخليك أنت صاحب كل قرار.
            </div>
          </div>

          {/* Row 1: Large Featured Interactive Card (8 cols) + Solid Deep DarTech Navy Card (4 cols) */}
          <div className="mt-10 grid gap-5 lg:grid-cols-12">
            {/* Large White Visual Card with Floating Interactive Car/OEM Overlay */}
            <div className="relative overflow-hidden rounded-[24px] border border-[#dce0e7] bg-[#f5f7fb] p-6 lg:col-span-8 md:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-lg border border-[#dce0e7] bg-white px-3 py-1 text-[11px] font-bold text-[#041430]">
                  محاكي كتالوج السيارات والبدائل
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {CAR_SAMPLES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCarId(c.id)}
                      className={`rounded-lg px-3 py-1 text-[11px] font-bold transition ${
                        carId === c.id
                          ? "bg-[#041430] text-white"
                          : "border border-[#dce0e7] bg-white text-[#47566c] hover:text-[#041430]"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Floating Metrivo-style White Data Card */}
              <div className="mt-6 rounded-2xl border border-[#dce0e7] bg-white p-5 shadow-[0_12px_36px_rgba(4,20,48,0.06)]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeCar.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2 }}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#8b95a8]">
                      <span>#parts-finder · مطابقة فورية</span>
                      <span className="font-mono font-bold text-[#063a9e]" dir="ltr">{activeCar.oem}</span>
                    </div>
                    <div className="mt-2 text-base font-extrabold text-[#041430]">{activeCar.part}</div>
                    <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div className="rounded-lg bg-[#edf2fa] px-3 py-2">
                        <div className="text-[10px] text-[#47566c]">السعر</div>
                        <div className="font-extrabold text-[#063a9e]">{activeCar.price}</div>
                      </div>
                      <div className="rounded-lg bg-[#edf2fa] px-3 py-2">
                        <div className="text-[10px] text-[#47566c]">المكان</div>
                        <div className="font-extrabold text-[#063a9e]">{activeCar.shelf}</div>
                      </div>
                      <div className="col-span-2 rounded-lg bg-emerald-50 px-3 py-2">
                        <div className="text-[10px] text-emerald-700">البديل الجاهز (Cross-Reference)</div>
                        <div className="font-extrabold text-emerald-900">{activeCar.alt}</div>
                      </div>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold text-[#041430]">مطابقة ذكية للقطع والبدائل</h3>
                  <p className="text-xs text-[#47566c]">يقرأ رقم القطعة أو موديل العربية ويطلعلك البديل ومكان الرف فورًا.</p>
                </div>
                <button
                  type="button"
                  onClick={onOpenDownload}
                  className="rounded-xl bg-[#041430] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0a4fd1]"
                >
                  جرّبها الآن
                </button>
              </div>
            </div>

            {/* Solid Deep DarTech Navy Card (Exact mirror of Metrivo's dark green "Six agents. One straight line." card!) */}
            <div className="flex flex-col justify-between rounded-[24px] bg-[#041430] p-7 text-white shadow-[0_20px_50px_rgba(4,20,48,0.22)] lg:col-span-4">
              <div>
                <div className="flex items-center justify-between border-b border-white/15 pb-3 text-[11px] font-semibold text-[#9cc4ff]">
                  <span>منظومة PartFlow المتكاملة</span>
                  <span className="font-latin">6/6</span>
                </div>
                <h3 className="mt-7 text-3xl font-extrabold leading-[1.2] tracking-[-0.025em]">
                  ست أنظمة.
                  <br />
                  في خط واحد.
                </h3>
                <p className="mt-3 text-xs leading-relaxed text-slate-300">
                  من لحظة استلام البضاعة من المورد، للكاشير والباركود، لحد الأقساط والمرتبات والفاتورة الإلكترونية — كله مترابط لحظيًا.
                </p>
              </div>

              {/* Interactive Supervisor Approval Mini Widget inside the dark card */}
              <div className="mt-6 rounded-2xl border border-white/15 bg-white/[0.06] p-4 text-xs">
                <div className="text-[10px] font-bold text-[#7cb2ff]">رقابة المالك المباشرة</div>
                <div className="mt-1 font-bold text-white">طلب خصم 15% على فاتورة #418</div>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setApproval("approved")}
                    className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                      approval === "approved" ? "bg-[#7cb2ff] text-[#041430]" : "bg-white/10 text-white hover:bg-white/20"
                    }`}
                  >
                    <Check className="mx-auto inline h-3.5 w-3.5" /> اعتماد
                  </button>
                  <button
                    type="button"
                    onClick={() => setApproval("denied")}
                    className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                      approval === "denied" ? "bg-rose-400 text-[#041430]" : "bg-white/10 text-white hover:bg-white/20"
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

      {/* SECTION 04 — METRIVO RADIAL INTEGRATIONS HUB + 3 TACTILE MICRO-CARDS (metrivo-4-proof.png) */}
      <section className="border-t border-[#dce0e7] bg-[#f5f7fb] px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          <div className="mx-auto max-w-2xl text-center">
            <SectionPill num="04" label="التكاملات والأجهزة" />
            <h2 className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[#041430] sm:text-5xl">
              شغّال مع كل أدوات محلك.
            </h2>
            <p className="mt-3 text-sm text-[#47566c]">
              اربط طابعتك الحرارية والباركود وشبكة الـ LAN وبوسطه وواتساب والفاتورة الإلكترونية في دقايق.
            </p>
          </div>

          {/* Floating Radial Ecosystem Tiles (matching metrivo-4-proof.png top hub!) */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
            {[
              [Printer, "طابعة 80mm / A4"],
              [WifiOff, "شبكة LAN أوفلاين"],
              [Truck, "بوسطه Bosta"],
              [MessageCircle, "واتساب فوري"],
              [FileCheck2, "ETA & ZATCA"],
              [Smartphone, "تطبيق الموبايل"],
              [Database, "نقل من سهل / Excel"],
            ].map(([Icon, name]) => (
              <div
                key={name}
                className="flex items-center gap-2.5 rounded-2xl border border-[#dce0e7] bg-white px-4 py-3 text-xs font-bold text-[#041430] shadow-sm transition hover:-translate-y-0.5 hover:border-[#0a4fd1]/40"
              >
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#0a4fd1] text-white">
                  <Icon className="h-4 w-4" />
                </span>
                <span>{name}</span>
              </div>
            ))}
          </div>

          {/* Exact 3 Metrivo Micro-UI Cards (metrivo-4-proof.png!) */}
          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            {/* Micro-Card 1: Connected in 2 minutes */}
            <div className="rounded-[24px] border border-[#dce0e7] bg-white p-5 shadow-sm">
              <div className="grid h-44 place-items-center rounded-2xl bg-[#f1f4f9] p-5">
                <div className="w-full max-w-[260px] rounded-xl border border-[#dce0e7] bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-bold text-[#041430]">
                    <span className="inline-flex items-center gap-1.5">
                      <Printer className="h-4 w-4 text-[#0a4fd1]" />
                      كاشير + باركود USB
                    </span>
                    <span className="font-latin text-[10px] text-[#8b95a8]">Plug & Play</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-[#edf2fa] px-3 py-2 text-[11px] font-bold text-[#063a9e]">
                    <span>✓ متصل وجاهز للطباعة</span>
                    <span className="font-mono">0:15</span>
                  </div>
                  <div className="mt-3 h-1 overflow-hidden rounded-full bg-[#dce0e7]">
                    <div className="h-full w-4/5 rounded-full bg-[#041430]" />
                  </div>
                </div>
              </div>
              <h3 className="mt-5 text-base font-extrabold text-[#041430]">شغّال في دقيقتين بدون تعقيد</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#47566c]">
                تثبيت مباشر على Windows 10/11 مع أدوات الدعم الفني تلقائيًا بدون احتياج مهندس IT.
              </p>
            </div>

            {/* Micro-Card 2: Interactive Scoped Controls (Exact Metrivo Toggle Card!) */}
            <div className="rounded-[24px] border border-[#dce0e7] bg-white p-5 shadow-sm">
              <div className="grid h-44 place-items-center rounded-2xl bg-[#f1f4f9] p-5">
                <div className="w-full max-w-[270px] space-y-2.5 rounded-xl border border-[#dce0e7] bg-white p-4 shadow-sm">
                  {[
                    ["noNeg", "منع البيع برصيد سالب"],
                    ["encrypt", "تشفير قاعدة البيانات (SQLCipher)"],
                    ["audit", "سجل تدقيق حركات الموظفين"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setToggles((prev) => ({ ...prev, [key]: !prev[key] }))}
                      className="flex w-full items-center justify-between text-xs font-semibold text-[#101114]"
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
              <h3 className="mt-5 text-base font-extrabold text-[#041430]">حماية كاملة وصلاحيات تحت إيدك</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#47566c]">
                تحكّم في صلاحيات كل كاشير وفرع مع مصادقة ثنائية (2FA) ونسخ احتياطي مشفّر.
              </p>
            </div>

            {/* Micro-Card 3: Deep Midnight API / ETA / Bosta Code Snippet (Exact Metrivo Card 3!) */}
            <div className="rounded-[24px] border border-[#dce0e7] bg-white p-5 shadow-sm">
              <div className="grid h-44 place-items-center rounded-2xl bg-[#f1f4f9] p-5">
                <div
                  className="w-full max-w-[280px] rounded-xl bg-[#041430] p-4 font-mono text-[11px] leading-5 text-slate-200 shadow-lg"
                  dir="ltr"
                >
                  <div className="text-[#7cb2ff]">POST /eta/submit-invoice</div>
                  <div className="mt-1 text-slate-300">{`{ "shop": "Al-Nour Auto",`}</div>
                  <div className="text-slate-300">{`  "bosta_cod": 1480 }`}</div>
                  <div className="mt-1.5 text-emerald-300">→ ETA &amp; Bosta synced ✓</div>
                </div>
              </div>
              <h3 className="mt-5 text-base font-extrabold text-[#041430]">ربط مباشر مع الضرائب وبوسطه</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#47566c]">
                فواتير ETA مصر و ZATCA السعودية وشحنات بوسطه بتتبعت أوتوماتيك حتى لو النت رجع بعد فصل.
              </p>
            </div>
          </div>

          <MetrivoDividerFooter label="جرّب كل التكاملات في النسخة التجريبية" onClick={onOpenDownload} />
        </div>
      </section>

      {/* SECTION 05 — VERIFIED SAVINGS RECEIPT + INTERACTIVE ROI CALCULATOR */}
      <section id="proof" className="border-t border-[#dce0e7] bg-white px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <SectionPill num="05" label="حاسبة التوفير والإثبات" />
              <h2 className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[#041430] sm:text-5xl">
                شوف محلك هيوفر كام
                <br />
                <span className="text-[#0a4fd1]">بالجنيه والشهر.</span>
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#47566c]">
                حرّك السلايدر على مقاس محلك الحقيقي — وشوف إيصال التوفير المتوقع وPartFlow بيجيب تمنه في كام شهر.
              </p>

              <div className="mt-8 space-y-6 rounded-2xl border border-[#dce0e7] bg-[#f7f8fa] p-6">
                <div>
                  <div className="flex justify-between text-xs font-bold text-[#041430]">
                    <span>متوسط فواتيرك اليومية</span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-[#0a4fd1] ring-1 ring-[#dce0e7]">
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
                  <div className="flex justify-between text-xs font-bold text-[#041430]">
                    <span>قيمة البضاعة التقريبية في المخزن</span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-[#0a4fd1] ring-1 ring-[#dce0e7]">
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

            {/* Iconic Metrivo VERIFIED Receipt Card */}
            <div className="rounded-[28px] border border-[#dce0e7] bg-[#f5f7fb] p-4 shadow-[0_20px_60px_rgba(4,20,48,0.08)] md:p-6">
              <div className="rounded-[22px] border border-[#dce0e7] bg-white p-6 md:p-8">
                <div className="flex items-center justify-between border-b border-dashed border-[#dce0e7] pb-4">
                  <div>
                    <div className="font-latin text-[10px] font-bold uppercase tracking-[0.14em] text-[#8b95a8]">
                      DARTECH · PARTFLOW RECEIPT
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold text-[#041430]">إيصال التوفير الشهري المتوقع</div>
                  </div>
                  <span className="rounded-full bg-[#edf2fa] px-3 py-1 font-latin text-[10px] font-extrabold tracking-wider text-[#063a9e]">
                    VERIFIED ✓
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#f7f8fa] p-4">
                    <div className="text-[11px] font-semibold text-[#47566c]">التسريب الشهري بدون سيستم</div>
                    <div className="mt-1 font-latin text-2xl font-extrabold text-[#041430]">
                      {roi.monthlyLoss.toLocaleString("en-US")} <span className="text-xs">ج.م</span>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#edf2fa] p-4">
                    <div className="text-[11px] font-semibold text-[#063a9e]">التوفير السنوي المتوقع</div>
                    <div className="mt-1 font-latin text-2xl font-extrabold text-[#0a4fd1]">
                      {roi.yearlyLoss.toLocaleString("en-US")} <span className="text-xs">ج.م</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2.5 border-y border-dashed border-[#dce0e7] py-4 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#47566c]">استرداد ثمن Starter مدى الحياة</span>
                    <strong className="text-[#041430]">في {roi.paybackStarter} شهور فقط</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#47566c]">استرداد ثمن Pro مدى الحياة</span>
                    <strong className="text-[#0a4fd1]">في {roi.paybackPro} شهور فقط</strong>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onOpenDownload}
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#041430] py-3.5 text-xs font-bold text-white transition hover:bg-[#0a4fd1]"
                >
                  <Download className="h-4 w-4" />
                  ابدأ تجربتك المجانية الآن
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 06 — REAL FULL-HD PRODUCT GALLERY + VIDEOS */}
      <section className="border-t border-[#dce0e7] bg-[#f5f7fb] px-5 py-24 md:px-8">
        <div className="mx-auto max-w-[1200px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <SectionPill num="06" label="لقطات حقيقية من السيستم" />
              <h2 className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[#041430] sm:text-4xl">
                شوف PartFlow 11.0 على الطبيعة.
              </h2>
            </div>
            <span className="text-xs font-semibold text-[#8b95a8]">اضغط على أي صورة للتكبير Full-HD</span>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {GALLERY_SCREENS.map((item) => (
              <button
                key={item.src}
                type="button"
                onClick={() => onOpenLightbox({ src: item.src, title: item.title })}
                className="group overflow-hidden rounded-[20px] border border-[#dce0e7] bg-white text-right transition duration-300 hover:-translate-y-1 hover:border-[#0a4fd1]/45 hover:shadow-[0_14px_34px_rgba(4,20,48,0.09)]"
              >
                <div className="aspect-[16/10] overflow-hidden bg-[#f7f8fa]">
                  <img
                    src={item.src}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 p-3.5">
                  <span className="text-xs font-bold text-[#041430]">{item.title}</span>
                  <span className="shrink-0 rounded-md bg-[#edf2fa] px-2 py-0.5 text-[10px] font-bold text-[#063a9e]">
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
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#dce0e7] bg-white p-4 text-xs font-bold text-[#041430] transition hover:border-[#0a4fd1]"
                  >
                    <span className="flex items-center gap-2">
                      <PlayCircle className="h-5 w-5 text-[#0a4fd1]" />
                      {v.titleAr}
                    </span>
                    <span className="text-[10px] text-[#8b95a8]">{v.durationSec}ث</span>
                  </a>
                ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
