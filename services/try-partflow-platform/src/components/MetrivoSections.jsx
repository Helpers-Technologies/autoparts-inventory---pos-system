import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Maximize2,
  MessageCircle,
  Printer,
  Search,
  Smartphone,
  Truck,
  FileCheck2,
  WifiOff,
  X,
  Download,
  Layers,
} from "lucide-react";
import VideoShowcaseSection from "./VideoShowcaseSection.jsx";

const EASE = [0.22, 1, 0.36, 1];

/** Metrivo's exact numbered section pill: `[ 01 ] ...` */
export function SectionPill({ num, label, dark = false }) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border py-1 px-2 text-[11px] font-medium ${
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
      <span className="px-1.5">{label}</span>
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

/** Metrivo's signature section bottom divider: mini bars + link & dark arrow button */
export function MetrivoDividerFooter({ label, onClick, href, lang = "ar" }) {
  const isEn = lang === "en";
  const content = (
    <>
      <span>{label}</span>
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#041430] text-white transition group-hover:bg-[#0a4fd1]">
        {isEn ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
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

const CAR_BRANDS_MARQUEE = [
  { slug: "toyota", name: "Toyota" },
  { slug: "hyundai", name: "Hyundai" },
  { slug: "kia", name: "Kia" },
  { slug: "nissan", name: "Nissan" },
  { slug: "mercedes", name: "Mercedes-Benz" },
  { slug: "bmw", name: "BMW" },
  { slug: "chevrolet", name: "Chevrolet" },
  { slug: "mg", name: "MG" },
  { slug: "mitsubishi", name: "Mitsubishi" },
  { slug: "peugeot", name: "Peugeot" },
  { slug: "skoda", name: "Škoda" },
  { slug: "suzuki", name: "Suzuki" },
  { slug: "renault", name: "Renault" },
  { slug: "volkswagen", name: "Volkswagen" },
  { slug: "honda", name: "Honda" },
  { slug: "opel", name: "Opel" },
  { slug: "fiat", name: "Fiat" },
  { slug: "ford", name: "Ford" },
  { slug: "audi", name: "Audi" },
  { slug: "mazda", name: "Mazda" },
];

function MetrivoTileMarquee({ lang }) {
  const isEn = lang === "en";
  const renderGroup = (prefix) =>
    CAR_BRANDS_MARQUEE.map((brand) => (
      <div
        key={`${prefix}-${brand.slug}`}
        title={brand.name}
        className="flex h-10 shrink-0 items-center justify-center px-1"
      >
        <img
          src={`/brands/${brand.slug}.svg`}
          alt={brand.name}
          loading="lazy"
          decoding="async"
          width={78}
          height={36}
          className="h-8 w-auto max-w-[78px] object-contain opacity-35 transition duration-300 hover:scale-110 hover:opacity-85 md:h-9"
        />
      </div>
    ));

  return (
    <div className="bg-white py-12 md:py-14">
      <div className="mb-9 flex items-center justify-center gap-3 px-5">
        <span className="hidden h-px w-10 bg-gradient-to-l from-[#cbd5e1] to-transparent sm:block" />
        <p className="text-center text-xs font-medium tracking-wide text-[#64748b]">
          {isEn ? (
            <>
              Built-in catalog covering <span className="font-semibold text-[#041430]">352+ continuously updated car brands</span> across Egypt &amp; the Gulf
            </>
          ) : (
            <>
              فيه كتالوج جاهز لأكتر من <span className="font-semibold text-[#041430]">352 ماركة عربية</span> شغالين في مصر والخليج
            </>
          )}
        </p>
        <span className="hidden h-px w-10 bg-gradient-to-r from-[#cbd5e1] to-transparent sm:block" />
      </div>

      <div className="relative overflow-hidden" dir="ltr">
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-32 bg-gradient-to-r from-white via-white/80 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-32 bg-gradient-to-l from-white via-white/80 to-transparent" />
        <div className="dt-marquee-track items-center gap-14 md:gap-16">
          <div className="flex items-center gap-14 pr-14 md:gap-16 md:pr-16">{renderGroup("a")}</div>
          <div className="flex items-center gap-14 pr-14 md:gap-16 md:pr-16">{renderGroup("b")}</div>
        </div>
      </div>
    </div>
  );
}

const BOARD_TABS = [
  { id: "pos", labelAr: "نقطة البيع (الكاشير)", labelEn: "Fast POS", src: "/screens/pos.webp", statAr: "34 فاتورة النهارده", statEn: "34 invoices today" },
  { id: "catalog", labelAr: "كتالوج +352 ماركة", labelEn: "352+ Brand Catalog", src: "/screens/catalog.webp", statAr: "+3,058 موديل", statEn: "3,058+ models" },
  { id: "dashboard", labelAr: "لوحة الأرباح", labelEn: "Profit Dashboard", src: "/screens/dashboard.webp", statAr: "مكسبك الصافي لحظة بلحظة", statEn: "Live net profit" },
  { id: "inventory", labelAr: "المخزون والرفوف", labelEn: "Stock & Shelves", src: "/screens/inventory.webp", statAr: "مفيش رصيد بالسالب", statEn: "Zero negative stock" },
  { id: "branches", labelAr: "الفروع والتحويلات", labelEn: "Multi-Branch", src: "/screens/branches.webp", statAr: "تحويل بضاعة بين الفروع", statEn: "Instant branch transfers" },
  { id: "sales", labelAr: "فواتير المبيعات", labelEn: "Sales Invoices", src: "/screens/sales.webp", statAr: "كاش · إنستاباي · آجل", statEn: "Cash · InstaPay · Credit" },
  { id: "cashbox", labelAr: "الخزينة وتقفيل الدرج", labelEn: "Cashbox & Ledger", src: "/screens/cashbox.webp", statAr: "رصيد الدرج قدامك", statEn: "Live drawer balance" },
  { id: "dues", labelAr: "الأقساط والشيكات", labelEn: "Credit & Checks", src: "/screens/dues.webp", statAr: "كشف حساب بضغطة", statEn: "Instant statements" },
  { id: "customers", labelAr: "عملاء المحل والورش", labelEn: "Customers & Garages", src: "/screens/customers.webp", statAr: "حسابات وحدود آجل", statEn: "Accounts & credit limits" },
  { id: "reports", labelAr: "التقارير المالية", labelEn: "Financial Reports", src: "/screens/financial-reports.webp", statAr: "مبيعات ومشتريات ومكسب", statEn: "Profit, sales & supply" },
  { id: "migration", labelAr: "نقل البيانات وExcel", labelEn: "Data Migration", src: "/screens/migration.webp", statAr: "نقل من السيستم القديم أو Excel", statEn: "Excel & legacy import" },
  { id: "einvoicing", labelAr: "الفاتورة الإلكترونية", labelEn: "E-Invoicing", src: "/screens/einvoicing.webp", statAr: "مصلحة الضرائب", statEn: "Tax Authority" },
];

const GALLERY_SCREENS = [
  { titleAr: "نقطة البيع السريعة (POS)", titleEn: "Fast Cashier & POS", tag: "Starter", thumb: "/screens/thumbs/pos.webp", src: "/screens/pos.webp" },
  { titleAr: "كتالوج +352 ماركة سيارة", titleEn: "352+ Car Brand Catalog", tag: "Pro", thumb: "/screens/thumbs/catalog.webp", src: "/screens/catalog.webp" },
  { titleAr: "الأرباح والمخزون الراكد", titleEn: "Net Profit & Dead Stock", tag: "Business", thumb: "/screens/thumbs/dashboard.webp", src: "/screens/dashboard.webp" },
  { titleAr: "المخزون وتعدد الوحدات", titleEn: "Multi-Unit Inventory", tag: "Starter", thumb: "/screens/thumbs/inventory.webp", src: "/screens/inventory.webp" },
  { titleAr: "الفروع والتحويلات", titleEn: "Multi-Branch Transfers", tag: "Business", thumb: "/screens/thumbs/branches.webp", src: "/screens/branches.webp" },
  { titleAr: "فواتير المبيعات والتحصيل", titleEn: "Sales & Collections", tag: "Starter", thumb: "/screens/thumbs/sales.webp", src: "/screens/sales.webp" },
  { titleAr: "الخزينة وحركة النقدية", titleEn: "Cashbox & Cashflow", tag: "Starter", thumb: "/screens/thumbs/cashbox.webp", src: "/screens/cashbox.webp" },
  { titleAr: "الأقساط وحافظة الشيكات", titleEn: "Installments & Checkbook", tag: "Pro", thumb: "/screens/thumbs/dues.webp", src: "/screens/dues.webp" },
  { titleAr: "عملاء المحل والورش", titleEn: "Customers & Workshops", tag: "Starter", thumb: "/screens/thumbs/customers.webp", src: "/screens/customers.webp" },
  { titleAr: "التقارير المالية والربحية", titleEn: "Financial & Profit Reports", tag: "Pro", thumb: "/screens/thumbs/financial-reports.webp", src: "/screens/financial-reports.webp" },
  { titleAr: "نقل البيانات من الأنظمة القديمة", titleEn: "Legacy & Excel Migration", tag: "Pro", thumb: "/screens/thumbs/migration.webp", src: "/screens/migration.webp" },
  { titleAr: "الفاتورة الإلكترونية ETA", titleEn: "ETA / ZATCA E-Invoicing", tag: "Business", thumb: "/screens/thumbs/einvoicing.webp", src: "/screens/einvoicing.webp" },
];

export default function MetrivoSections({
  lang = "ar",
  onOpenDownload,
  onOpenLightbox,
  dailyInvoices,
  setDailyInvoices,
  stockThousands,
  setStockThousands,
  roi,
  videos,
}) {
  const isEn = lang === "en";
  const [boardTab, setBoardTab] = useState("pos");
  const [toggles, setToggles] = useState({ noNeg: true, encrypt: true, audit: false });

  const activeBoard = BOARD_TABS.find((t) => t.id === boardTab) || BOARD_TABS[0];

  return (
    <>
      <MetrivoTileMarquee lang={lang} />

      {/* SECTION 01 — PURE EDITORIAL TWO-TONE STATEMENT + 4 EQUALIZER KPI COLUMNS */}
      <section className="bg-gradient-to-b from-white via-white to-[#f7f9fc] px-4 py-16 sm:px-5 md:px-8 md:py-28">
        <div className="mx-auto max-w-[1120px]">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-[#dce3ee] bg-[#f8fafd] py-1.5 px-2.5 text-xs font-medium text-[#041430] shadow-[0_2px_10px_rgba(4,20,48,0.04)]">
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#041430] px-1.5 font-latin text-[10px] font-semibold text-white">
              01
            </span>
            <span>{isEn ? "The Difference with" : "الفرق مع"}</span>
            <span className="font-latin font-semibold text-[#0a4fd1]">PartFlow</span>
          </div>

          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.6, ease: EASE }}
            className="mt-6 max-w-[980px] text-[23px]/[1.7] font-medium text-[#041430] sm:mt-8 sm:text-[34px]/[1.75] md:text-[42px]/[1.72]"
          >
            {isEn ? (
              <>
                Invoices in notebooks, credit in paper ledgers, and cross-references in one mechanic&apos;s memory.{" "}
                <span className="text-[#8a97ad]">
                  <span className="font-latin font-semibold text-[#0a4fd1]">PartFlow</span> brings every movement into one calm system — and shows your real net profit.
                </span>
              </>
            ) : (
              <>
                الفواتير في دفاتر، والآجل في كشاكيل، والبدائل في دماغ الصنايعي.{" "}
                <span className="text-[#8a97ad]">
                  <span className="font-latin font-semibold text-[#0a4fd1]">PartFlow</span>{" "}
                  بيلمّ شغل محلك كله في برنامج واحد، ويطلعلك مكسبك الصافي.
                </span>
              </>
            )}
          </motion.h2>

          {/* 4-Column Equalizer KPI Strip */}
          <div className="mt-10 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-[#e3e8f0] pt-7 md:mt-16 md:grid-cols-4 md:gap-0 md:pt-9">
            {[
              {
                big: isEn ? "8 sec" : "8 ثواني",
                sub: isEn ? "Average checkout speed with barcode" : "الفاتورة تطلع بالباركود",
                hi: 3,
              },
              {
                big: "352+",
                sub: isEn ? "Car brands & 3,058+ models (always expanding)" : "ماركة و +3,058 موديل عربية وبتزيد على طول",
                hi: 4,
              },
              {
                big: "100%",
                sub: isEn ? "Offline-first with bank-grade encryption" : "شغّال من غير نت وحساباتك مقفولة ومأمّنة",
                hi: 4,
              },
              {
                big: "0",
                sub: isEn ? "Negative stock balances or cash leaks" : "مفيش رصيد بالسالب ولا عجز في الدرج",
                hi: 1,
              },
            ].map((kpi, idx) => (
              <div
                key={kpi.big}
                className={`py-4 md:px-7 ${
                  idx > 0
                    ? isEn
                      ? "md:border-l md:border-[#e3e8f0]"
                      : "md:border-r md:border-[#e3e8f0]"
                    : isEn
                      ? "md:pl-0"
                      : "md:pr-0"
                }`}
              >
                <MiniEqualizer highlightLast={kpi.hi} />
                <div className="text-2xl font-medium leading-tight tracking-[-0.02em] text-[#041430] sm:text-[34px] md:text-[38px]">
                  {kpi.big}
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-[#64748b] sm:mt-3 sm:text-xs">{kpi.sub}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 02 — ONE CALM BOARD (REAL PRODUCT SCREENSHOTS) */}
      <section id="board" className="dt-cv-section scroll-mt-20 bg-gradient-to-b from-[#f7f9fc] via-[#f7f9fc] to-white px-4 py-16 sm:px-5 md:px-8 md:py-28">
        <div className="mx-auto max-w-[1160px]">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <SectionPill num="02" label={isEn ? "Live Operating Board" : "شاشات البرنامج"} />
              <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-5xl">
                {isEn ? "One calm screen for every move." : "كل شغل محلك قدامك في شاشة واحدة."}
              </h2>
            </div>
            <p
              className={`max-w-xs border-[#dce3ee] text-xs leading-relaxed text-[#64748b] ${
                isEn ? "border-l pl-4" : "border-r pr-4"
              }`}
            >
              {isEn ? (
                <>
                  Real screens straight from inside PartFlow.
                  <br />
                  Switch between 12 modules or click to zoom.
                </>
              ) : (
                <>
                  صور حقيقية من جوه البرنامج.
                  <br />
                  قلّب بين 12 شاشة واضغط على أي واحدة تكبّرها.
                </>
              )}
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
                  {isEn ? "Search part name, OEM number, customer..." : "دوّر على قطعة، رقم OEM، أو عميل..."}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span dir="ltr" className="font-latin rounded-full border border-[#e3e8f0] bg-white px-2.5 py-1 text-[10px] font-medium text-[#64748b]">
                  {String(BOARD_TABS.findIndex((t) => t.id === activeBoard.id) + 1).padStart(2, "0")} / {BOARD_TABS.length}
                </span>
                <span className="rounded-full bg-[#edf2fa] px-3 py-1 text-[11px] font-medium text-[#063a9e]">
                  {isEn ? activeBoard.statEn : activeBoard.statAr}
                </span>
              </div>
            </div>

            <div className="grid lg:grid-cols-12">
              <div
                className={`flex gap-1.5 overflow-x-auto border-b border-[#e3e8f0] bg-[#fafbfd] p-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:col-span-3 lg:flex-col lg:gap-1 lg:border-b-0 ${
                  isEn ? "lg:border-r" : "lg:border-l"
                }`}
              >
                {BOARD_TABS.map((tab, idx) => {
                  const active = tab.id === boardTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBoardTab(tab.id)}
                      className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12px] font-medium transition ${
                        isEn ? "text-left" : "text-right"
                      } ${
                        active
                          ? "bg-[#041430] text-white shadow-sm"
                          : "border border-[#e3e8f0] bg-white text-[#526177] hover:text-[#041430] lg:border-0 lg:bg-transparent lg:hover:bg-white"
                      }`}
                    >
                      <span className="truncate">{isEn ? tab.labelEn : tab.labelAr}</span>
                      <span
                        className={`font-latin text-[10px] ${
                          active ? "text-[#9bc4ff]" : "text-[#94a0b4]"
                        }`}
                      >
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative flex items-center bg-[#f5f7fb] p-3 lg:col-span-9 md:p-5">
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
                      alt={isEn ? activeBoard.labelEn : activeBoard.labelAr}
                      loading="lazy"
                      decoding="async"
                      width={1440}
                      height={813}
                      className="h-auto w-full cursor-zoom-in object-cover"
                      onClick={() =>
                        onOpenLightbox({ src: activeBoard.src, title: isEn ? activeBoard.labelEn : activeBoard.labelAr })
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onOpenLightbox({ src: activeBoard.src, title: isEn ? activeBoard.labelEn : activeBoard.labelAr })
                      }
                      className={`absolute bottom-3 inline-flex items-center gap-1.5 rounded-xl bg-[#041430]/85 px-3 py-1.5 text-[11px] font-medium text-white backdrop-blur transition hover:bg-[#0a4fd1] ${
                        isEn ? "right-3" : "left-3"
                      }`}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      {isEn ? "Zoom Screen" : "كبّر الشاشة"}
                    </button>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 03 — METRIVO CURVED RADIAL INTEGRATIONS HUB + 3 AIRY MICRO-UI CARDS */}
      <section id="features" className="dt-cv-section scroll-mt-20 bg-gradient-to-b from-[#f7f9fc] via-[#f7f9fc] to-white px-4 py-16 sm:px-5 md:px-8 md:py-28">
        <div className="mx-auto max-w-[1160px]">
          <div className="mx-auto max-w-3xl text-center">
            <SectionPill num="03" label={isEn ? "Integrations & Gear" : "أجهزة محلك والربط"} />
            <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-5xl md:whitespace-nowrap">
              {isEn ? "Works with all your shop gear." : "شغّال مع كل أجهزة محلك."}
            </h2>
            <p className="mx-auto mt-3 max-w-3xl text-sm text-[#64748b]">
              {isEn
                ? "Connect printers, barcode scanners, offline LAN, Bosta, WhatsApp, Tax Authority, and 15+ more tools & services in minutes."
                : "اربط طابعتك والباركود وشبكة المحل وبوسطه وواتساب ومصلحة الضرائب وأكتر من 15 خدمة وأداة تانية في دقايق."}
            </p>
          </div>

          <div className="relative mx-auto mt-12 max-w-[920px]" dir="ltr">
            <svg viewBox="0 0 920 190" className="hidden h-[190px] w-full md:block">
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

            <div className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-2xl bg-[#041430] text-white shadow-[0_14px_34px_rgba(4,20,48,0.22)] ring-4 ring-[#edf2fa] md:absolute md:left-1/2 md:top-0 md:mb-0 md:-translate-x-1/2">
              <svg viewBox="536 248 358 278" className="h-9 w-9" aria-label="DarTech PartFlow">
                <path
                  d="M0 0 C29.59712081 -0.11437335 59.19423109 -0.20270776 88.79152693 -0.25532665 C92.29575139 -0.26157924 95.79997541 -0.26805094 99.30419922 -0.2746582 C100.35052161 -0.27662553 100.35052161 -0.27662553 101.41798183 -0.2786326 C112.67246146 -0.30031461 123.92681174 -0.33969575 135.18121496 -0.38576398 C146.75263319 -0.43273038 158.32397658 -0.45996414 169.89548564 -0.47044247 C176.38523817 -0.47693148 182.87469857 -0.49206285 189.36435699 -0.52865028 C195.48751456 -0.56288789 201.61026295 -0.57299737 207.73350716 -0.56553841 C209.96658371 -0.56690063 212.19967565 -0.57666573 214.43266869 -0.59602737 C243.46834916 -0.8351856 272.87734514 7.39296475 295 27 C295.85335938 27.74507813 296.70671875 28.49015625 297.5859375 29.2578125 C300.08784501 31.47421705 302.55102901 33.72536254 305 36 C305.61617187 36.56203125 306.23234375 37.1240625 306.8671875 37.703125 C322.41580801 52.46356659 333.06096734 72.74018618 339.3125 93.0625 C339.55500488 93.84052979 339.79750977 94.61855957 340.04736328 95.42016602 C343.50054548 107.24029885 344.34816569 119.17660536 344.25 131.4375 C344.24033203 132.71592773 344.23066406 133.99435547 344.22070312 135.31152344 C343.79300212 168.81761992 331.45012126 198.39550743 310 224 C309.40960937 224.73734375 308.81921875 225.4746875 308.2109375 226.234375 C295.56015721 241.41531135 277.72221843 251.20224529 259.93676758 259.1340332 C258.07986893 259.96428904 256.23679151 260.82525034 254.39453125 261.6875 C250.96476814 263.01362245 248.21744141 263.48216621 244.5625 263.6875 C243.51191406 263.75324219 242.46132813 263.81898438 241.37890625 263.88671875 C240.59386719 263.92410156 239.80882812 263.96148438 239 264 C239 264.66 239 265.32 239 266 C233.674684 266.74842367 228.49696258 267.14190048 223.11523438 267.11352539 C222.00157501 267.11374443 222.00157501 267.11374443 220.86541748 267.1139679 C218.4414973 267.11327809 216.01765655 267.10552992 213.59375 267.09765625 C211.90124554 267.09578875 210.20874054 267.09436642 208.51623535 267.09336853 C204.08413168 267.08956948 199.65206131 267.07976177 195.2199707 267.06866455 C190.68831838 267.058394 186.15666063 267.05385887 181.625 267.04882812 C172.74998545 267.03813692 163.87499551 267.02109222 155 267 C155 266.34 155 265.68 155 265 C156.80859375 263.328125 156.80859375 263.328125 159.4375 261.25 C160.44039062 260.44820312 161.44328125 259.64640625 162.4765625 258.8203125 C163.03762695 258.37333008 163.59869141 257.92634766 164.17675781 257.46582031 C166.85523783 255.31241993 169.49782222 253.11662944 172.140625 250.91967773 C173.60190892 249.7121802 175.07084959 248.51389552 176.546875 247.32446289 C179.95511173 244.57358234 183.23355232 241.83300047 186.2890625 238.69140625 C193.683282 231.42943173 199.83333708 230.11555643 210.1875 229.9375 C212.36859351 229.95856016 214.5496233 229.98828531 216.73046875 230.02734375 C221.89992111 230.11585358 226.60706031 229.53363508 231.65356445 228.43969727 C234 228 234 228 238 228 C238 227.34 238 226.68 238 226 C238.90878906 225.67128906 239.81757812 225.34257812 240.75390625 225.00390625 C254.87636675 219.72861241 267.34881619 212.83450883 278 202 C278.77988281 201.20722656 279.55976562 200.41445313 280.36328125 199.59765625 C299.05900069 179.70792448 307.79209903 154.0339398 307.30859375 127.04296875 C305.7553835 101.28288011 294.02450108 78.04403708 275.3125 60.375 C255.09995332 42.88457648 232.5123959 36.29818971 206.22070312 36.61279297 C204.3017949 36.62045124 202.38287815 36.62617687 200.46395874 36.63014221 C196.36892626 36.64180675 192.27419588 36.66517591 188.17927551 36.69753647 C181.69806091 36.74693759 175.21709929 36.75878139 168.73571777 36.76394653 C150.31866951 36.78368244 131.90203572 36.84336108 113.48535156 36.96191406 C103.28541452 37.02725245 93.08600861 37.05679917 82.88585997 37.04723656 C76.44718948 37.04322262 70.01079148 37.08315849 63.57255459 37.15592647 C59.5686538 37.19061255 55.56563648 37.18335274 51.56166458 37.16430473 C49.71091072 37.16382488 47.86005883 37.18039357 46.00963974 37.21559715 C32.04522426 37.46752297 32.04522426 37.46752297 26.93200684 33.79860306 C24.65869278 31.30595865 22.80698309 28.84168759 21 26 C20.19949219 25.03449219 19.39898438 24.06898438 18.57421875 23.07421875 C17.95160156 22.28660156 17.32898438 21.49898438 16.6875 20.6875 C12.62380915 15.64391206 8.28892542 10.9120639 3.80932617 6.23901367 C0 2.21155137 0 2.21155137 0 0 Z"
                  fill="#ffffff"
                  transform="translate(542,253)"
                />
                <path
                  d="M0 0 C3.631253 1.8156265 4.79963811 2.62844676 7.23828125 5.578125 C11.07706795 10.11217341 15.10588572 14.43460311 19.1875 18.75 C19.88552734 19.49121094 20.58355469 20.23242188 21.30273438 20.99609375 C25.02536708 25.02066408 25.02536708 25.02066408 29.08317184 28.68929672 C31.69410383 31.83673019 31.49313572 33.79953484 31.48101807 37.85894775 C31.48443577 38.54840225 31.48785347 39.23785675 31.49137473 39.9482038 C31.49796218 42.25788471 31.47596507 44.56640279 31.45410156 46.87597656 C31.45297326 48.53171766 31.4536066 50.18746075 31.45587158 51.84320068 C31.45702035 56.33886323 31.43348484 60.83409982 31.40557575 65.32966328 C31.38058915 70.02751322 31.37822226 74.72537267 31.37347412 79.42327881 C31.36103628 88.31973087 31.32820373 97.21598658 31.28807616 106.11235213 C31.24338361 116.24039859 31.22137774 126.36845438 31.20129442 136.49657488 C31.15947176 157.3311839 31.0861093 178.1655237 31 199 C20.77 199 10.54 199 0 199 C0 133.33 0 67.66 0 0 Z"
                  fill="#4f95ff"
                  transform="translate(596,321)"
                />
              </svg>
            </div>

            <div className="grid grid-cols-3 gap-4 sm:grid-cols-6 md:-mt-10 md:px-8">
              {[
                [Printer, isEn ? "Printing" : "طباعة"],
                [WifiOff, isEn ? "Offline LAN" : "شبكة المحل LAN"],
                [Truck, isEn ? "Bosta Shipping" : "شحن بوسطه"],
                [MessageCircle, isEn ? "WhatsApp" : "واتساب"],
                [FileCheck2, isEn ? "Tax Authority" : "مصلحة الضرائب"],
                [Smartphone, isEn ? "Mobile App" : "تطبيق موبايل"],
              ].map(([Icon, name]) => (
                <div key={name} className="flex flex-col items-center gap-2">
                  <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[#0a4fd1] text-white shadow-[0_12px_28px_rgba(10,79,209,0.25)] transition hover:-translate-y-1">
                    <Icon className="h-6 w-6 stroke-[1.8]" />
                  </div>
                  <span
                    dir={isEn ? "ltr" : "rtl"}
                    className="text-center text-[11px] font-medium text-[#47566c]"
                  >
                    {name}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-14 grid gap-5 lg:grid-cols-3">
            {/* Micro-Card 1 */}
            <div className="rounded-[24px] border border-[#e3e8f0] bg-white p-5">
              <div className="grid h-48 place-items-center rounded-2xl bg-[#f2f4f8] p-5">
                <div className="w-full max-w-[265px] rounded-xl border border-[#e3e8f0] bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between text-xs font-medium text-[#041430]">
                    <span className="inline-flex items-center gap-2">
                      <span className="grid h-6 w-6 place-items-center rounded-md bg-[#f2f4f8] text-[#0a4fd1]">
                        <Printer className="h-3.5 w-3.5" />
                      </span>
                      {isEn ? "POS + Barcode" : "كاشير + باركود"}
                    </span>
                    <span className="font-latin text-[10px] text-[#94a0b4]">Plug &amp; Play</span>
                  </div>
                  <div className="mt-3.5 flex items-center justify-between rounded-lg bg-[#eef4ff] px-3 py-2 text-[11px] font-medium text-[#063a9e]">
                    <span>{isEn ? "✓ Connected & Ready" : "✓ متصل وجاهز"}</span>
                    <span className="font-mono">0:15</span>
                  </div>
                  <div className="mt-3.5 h-1 overflow-hidden rounded-full bg-[#e3e8f0]">
                    <div className="h-full w-4/5 rounded-full bg-[#041430]" />
                  </div>
                </div>
              </div>
              <h3 className="mt-5 text-base font-medium text-[#041430]">
                {isEn ? "Live in two minutes" : "شغّال في دقيقتين"}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
                {isEn
                  ? "Direct install on Windows 10/11 with zero IT headaches or manual setup."
                  : "بينزل على ويندوز 10 و11 على طول من غير مهندس ولا وجع دماغ."}
              </p>
            </div>

            {/* Micro-Card 2 */}
            <div className="rounded-[24px] border border-[#e3e8f0] bg-white p-5">
              <div className="grid h-48 place-items-center rounded-2xl bg-[#f2f4f8] p-5">
                <div className="w-full max-w-[265px] space-y-3 rounded-xl border border-[#e3e8f0] bg-white p-4 shadow-sm">
                  {[
                    ["noNeg", isEn ? "Block negative stock sales" : "منع البيع بالسالب"],
                    ["encrypt", isEn ? "Bank-grade DB encryption" : "تأمين وحفظ حسابات المحل"],
                    ["audit", isEn ? "Staff action audit log" : "تسجيل كل حركة وتعديل"],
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
              <h3 className="mt-5 text-base font-medium text-[#041430]">
                {isEn ? "Scoped access you control" : "صلاحيات تحت إيدك"}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
                {isEn
                  ? "Control cashier and branch permissions with full audit logs and encrypted backups."
                  : "حدّد كل موظف يشوف إيه ويعمل إيه، وكل حركة متسجلة بالوقت والاسم."}
              </p>
            </div>

            {/* Micro-Card 3 */}
            <div className="rounded-[24px] border border-[#e3e8f0] bg-white p-5">
              <div className="grid h-48 place-items-center rounded-2xl bg-[#f2f4f8] p-5">
                <div
                  className="w-full max-w-[275px] rounded-xl bg-[#041430] p-4 font-mono text-[11px] leading-5 text-slate-200 shadow-lg"
                  dir="ltr"
                >
                  <div className="text-[#9bc4ff]">POST /eta/submit-invoice</div>
                  <div className="mt-1 text-slate-300">{`{ "shop": "Al-Nour Auto",`}</div>
                  <div className="text-slate-300">{`  "bosta_cod": 1480 }`}</div>
                  <div className="mt-1.5 text-emerald-300">→ Tax &amp; Bosta synced ✓</div>
                </div>
              </div>
              <h3 className="mt-5 text-base font-medium text-[#041430]">
                {isEn ? "Direct Tax & Bosta sync" : "ربط الضرائب وبوسطه"}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
                {isEn
                  ? "Automatic queueing for ETA/ZATCA e-invoices and Bosta shipments even after outages."
                  : "بيبعت الفاتورة الإلكترونية وشحنات بوسطه لوحده، ولو النت قطع بيبعتهم أول ما يرجع."}
              </p>
            </div>
          </div>

          <MetrivoDividerFooter
            lang={lang}
            label={isEn ? "Test every integration in your free trial" : "جرّب كل ده بنفسك في النسخة المجانية"}
            onClick={onOpenDownload}
          />
        </div>
      </section>

      {/* SECTION 05 — VERIFIED SAVINGS RECEIPT + INTERACTIVE ROI CALCULATOR */}
      <section id="proof" className="dt-cv-section bg-gradient-to-b from-white via-white to-[#f7f9fc] px-4 py-16 sm:px-5 md:px-8 md:py-28">
        <div className="mx-auto max-w-[1160px]">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <SectionPill num="04" label={isEn ? "Savings Calculator" : "حاسبة التوفير"} />
              <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-5xl">
                {isEn ? (
                  <>
                    See what your shop saves
                    <br />
                    <span className="text-[#0a4fd1]">every single month.</span>
                  </>
                ) : (
                  <>
                    شوف محلك هيوفّر كام
                    <br />
                    <span className="text-[#0a4fd1]">كل شهر.</span>
                  </>
                )}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[#64748b]">
                {isEn
                  ? "Adjust the sliders to your shop volume and see how fast PartFlow pays for itself."
                  : "حرّك المؤشر على مقاس شغلك وشوف PartFlow بيجيب تمنه في كام شهر (على حسب الباقة)."}
              </p>

              <div className="mt-8 space-y-6 rounded-2xl border border-[#e3e8f0] bg-[#f7f9fc] p-6">
                <div>
                  <div className="flex justify-between text-xs font-medium text-[#041430]">
                    <span>{isEn ? "Average daily invoices" : "بتطلع كام فاتورة في اليوم تقريبًا؟"}</span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-[#0a4fd1] ring-1 ring-[#e3e8f0]">
                      {dailyInvoices} {isEn ? "invoices / day" : "فاتورة / يوم"}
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
                    <span>{isEn ? "Estimated inventory value" : "قيمة البضاعة اللي في المحل والمخزن تقريبًا"}</span>
                    <span className="rounded-lg bg-white px-2.5 py-1 text-[#0a4fd1] ring-1 ring-[#e3e8f0]">
                      {stockThousands.toLocaleString("en-US")} {isEn ? "K EGP" : "ألف ج.م"}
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
                    <div className="mt-0.5 text-sm font-semibold text-[#041430]">
                      {isEn ? "Estimated Monthly Savings" : "حسبة التوفير لمحلك"}
                    </div>
                  </div>
                  <span className="rounded-full bg-[#eef4ff] px-3 py-1 font-latin text-[10px] font-semibold tracking-wider text-[#063a9e]">
                    VERIFIED ✓
                  </span>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#f7f9fc] p-4">
                    <div className="text-[11px] text-[#64748b]">{isEn ? "Monthly Leakage" : "فلوس بتضيع كل شهر"}</div>
                    <div className="mt-1 font-latin text-2xl font-medium text-[#041430]">
                      {roi.monthlyLoss.toLocaleString("en-US")} <span className="text-xs">{isEn ? "EGP" : "ج.م"}</span>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#eef4ff] p-4">
                    <div className="text-[11px] text-[#063a9e]">{isEn ? "Yearly Savings" : "اللي هتوفره في السنة"}</div>
                    <div className="mt-1 font-latin text-2xl font-medium text-[#0a4fd1]">
                      {roi.yearlyLoss.toLocaleString("en-US")} <span className="text-xs">{isEn ? "EGP" : "ج.م"}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 space-y-3 border-y border-dashed border-[#dce3ee] py-4 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#64748b]">
                      {isEn ? "Starter Lifetime payback (by plan)" : "بيجيب تمن Starter مدى الحياة (على حسب الباقة)"}
                    </span>
                    <strong className="shrink-0 whitespace-nowrap font-semibold text-[#041430]">
                      {isEn
                        ? `In ${roi.paybackStarter} ${roi.paybackStarter === 1 ? "month" : "months"}`
                        : roi.paybackStarter === 1
                          ? "في شهر واحد"
                          : roi.paybackStarter === 2
                            ? "في شهرين"
                            : `في ${roi.paybackStarter} شهور`}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#64748b]">
                      {isEn ? "Pro Lifetime payback (by plan)" : "بيجيب تمن Pro مدى الحياة (على حسب الباقة)"}
                    </span>
                    <strong className="shrink-0 whitespace-nowrap font-semibold text-[#0a4fd1]">
                      {isEn
                        ? `In ${roi.paybackPro} ${roi.paybackPro === 1 ? "month" : "months"}`
                        : roi.paybackPro === 1
                          ? "في شهر واحد"
                          : roi.paybackPro === 2
                            ? "في شهرين"
                            : `في ${roi.paybackPro} شهور`}
                    </strong>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onOpenDownload}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#041430] py-3 text-xs font-medium text-white transition hover:bg-[#0a4fd1]"
                >
                  <Download className="h-4 w-4" />
                  {isEn ? "Start Your Free Trial" : "ابدأ تجربتك المجانية"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 05 — REAL PRODUCT GALLERY + VIDEOS */}
      <section className="dt-cv-section bg-[#f7f9fc] px-4 py-16 sm:px-5 md:px-8 md:py-28">
        <div className="mx-auto max-w-[1160px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <SectionPill num="05" label={isEn ? "Real Screenshots" : "من جوه البرنامج"} />
              <h2 className="mt-4 text-3xl font-medium tracking-[-0.03em] text-[#041430] sm:text-4xl">
                {isEn ? "See PartFlow in action." : "شوف PartFlow على الطبيعة."}
              </h2>
            </div>
            <span className="text-xs text-[#94a0b4]">
              {isEn ? "Click any screen to zoom" : "اضغط على أي صورة تكبّرها"}
            </span>
          </div>

          <div className="mt-8 grid grid-cols-2 gap-3 sm:mt-10 sm:gap-5 lg:grid-cols-4">
            {GALLERY_SCREENS.map((item) => {
              const title = isEn ? item.titleEn : item.titleAr;
              return (
                <button
                  key={item.src}
                  type="button"
                  onClick={() => onOpenLightbox({ src: item.src, title })}
                  className={`group overflow-hidden rounded-[16px] border border-[#e3e8f0] bg-white transition duration-300 hover:-translate-y-1 hover:shadow-[0_14px_34px_rgba(4,20,48,0.08)] sm:rounded-[20px] ${
                    isEn ? "text-left" : "text-right"
                  }`}
                >
                  <div className="aspect-[16/10] overflow-hidden bg-[#f7f9fc]">
                    <img
                      src={item.thumb}
                      alt={title}
                      loading="lazy"
                      decoding="async"
                      width={640}
                      height={361}
                      className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-105"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1.5 p-2.5 sm:gap-2 sm:p-3.5">
                    <span className="truncate text-[11px] font-medium text-[#041430] sm:text-xs">{title}</span>
                    <span className="hidden shrink-0 rounded-md bg-[#eef4ff] px-2 py-0.5 text-[10px] font-medium text-[#063a9e] sm:inline-block">
                      {item.tag}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <VideoShowcaseSection videos={videos} lang={lang} onOpenDownload={onOpenDownload} />
        </div>
      </section>
    </>
  );
}
