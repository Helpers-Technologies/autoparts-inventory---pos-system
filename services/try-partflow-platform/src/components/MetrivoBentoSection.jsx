import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CarFront, ShieldCheck, Check, X, MessageCircle, Sparkles, Clock } from "lucide-react";

const CAR_SAMPLES = [
  {
    id: "sunny",
    car: "نيسان صني N17 (2014–2024)",
    part: "طقم تيل فرامل أمامي — Hi-Q كوري",
    oem: "D1060-1KA1A",
    shelf: "رف B-01",
    stock: "22 طقم متاح",
    price: "490 ج.م",
    altName: "بديل اقتصادي متطابق (Aftermarket)",
    altPrice: "330 ج.م · متاح 18 طقم",
  },
  {
    id: "elantra",
    car: "هيونداي إلنترا MD / AD",
    part: "مساعد أمامي يمين — KYB ياباني",
    oem: "54651-3X250",
    shelf: "رف C-01",
    stock: "9 قطع متاحة",
    price: "1,250 ج.م",
    altName: "بديل Mando كوري أصلي",
    altPrice: "1,080 ج.م · متاح 14 قطعة",
  },
  {
    id: "corolla",
    car: "تويوتا كورولا (2014–2023)",
    part: "فلتر هواء موتور — أصلي",
    oem: "17801-21050",
    shelf: "رف A-03",
    stock: "32 قطعة متاحة",
    price: "165 ج.م",
    altName: "بديل Sakura ياباني",
    altPrice: "115 ج.م · متاح 25 قطعة",
  },
  {
    id: "tiggo",
    car: "شيري تيجو 3 / تيجو 7",
    part: "فلتر زيت موتور — شيري",
    oem: "S11-1012010",
    shelf: "رف A-04",
    stock: "42 قطعة متاحة",
    price: "85 ج.م",
    altName: "بديل Bosch ألماني",
    altPrice: "110 ج.م · متاح 16 قطعة",
  },
];

export default function MetrivoBentoSection({ onOpenDownload }) {
  const [selectedCar, setSelectedCar] = useState("sunny");
  const [approvalState, setApprovalState] = useState("pending"); // pending | approved | denied

  const carData = CAR_SAMPLES.find((c) => c.id === selectedCar) || CAR_SAMPLES[0];

  return (
    <section id="features" className="bg-white px-5 py-24 md:px-8">
      <div className="mx-auto max-w-[1200px]">
        {/* Metrivo Editorial Heading */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-2xl text-center"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#dce0e7] bg-[#f7f8fa] px-3.5 py-1 text-[11px] font-bold text-[#063a9e]">
            <Sparkles className="h-3.5 w-3.5 text-[#0a4fd1]" />
            ذكاء التشغيل اليومي
          </span>
          <h2 className="mt-4 text-3xl font-extrabold tracking-[-0.03em] text-[#0a0a0d] sm:text-5xl">
            سلّمنا الزحمة.
            <br />
            <span className="text-[#0a4fd1]">وخليك أنت صاحب القرار.</span>
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-[#47566c] sm:text-base">
            أدوات ذكية مبنية جوة PartFlow بتدوّر، تحسب، تراقب، وتنبّهك — عشان تركز في البيع والتوسّع.
          </p>
        </motion.div>

        {/* Asymmetric Metrivo Bento Grid */}
        <div className="mt-14 grid gap-5 lg:grid-cols-12">
          {/* CARD 1: Large Featured Interactive Car & Cross-Reference Simulator (7 cols) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col justify-between rounded-[26px] border border-[#dce0e7] bg-[#f7f8fa] p-6 shadow-[0_6px_24px_rgba(10,10,13,0.03)] lg:col-span-7 md:p-8"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0a4fd1]/10 px-3 py-1 text-[11px] font-bold text-[#063a9e]">
                  <CarFront className="h-3.5 w-3.5" />
                  جرّب البحث بالسيارة والبدائل الآن
                </span>
                <span className="font-latin text-[11px] font-semibold text-[#8b95a8]">352 Brands · 3,058 Models</span>
              </div>

              {/* Interactive Car Selector Pills */}
              <div className="mt-4 flex flex-wrap gap-1.5">
                {CAR_SAMPLES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCar(c.id)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                      selectedCar === c.id
                        ? "border-[#0a4fd1] bg-[#0a4fd1] text-white shadow-sm"
                        : "border-[#dce0e7] bg-white text-[#47566c] hover:border-[#0a4fd1]/40"
                    }`}
                  >
                    {c.car.split(" (")[0]}
                  </button>
                ))}
              </div>

              {/* Live Animated Match Card */}
              <div className="mt-5 rounded-2xl border border-[#dce0e7] bg-white p-5 shadow-sm">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={carData.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-semibold text-[#8b95a8]">{carData.car}</div>
                        <div className="text-sm font-extrabold text-[#0a0a0d]">{carData.part}</div>
                      </div>
                      <div className="text-lg font-extrabold text-[#0a4fd1]">{carData.price}</div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                      <span className="rounded-lg bg-[#f7f8fa] px-2.5 py-1 font-mono text-[#101114]" dir="ltr">
                        OEM: {carData.oem}
                      </span>
                      <span className="rounded-lg bg-[#edf2fa] px-2.5 py-1 text-[#063a9e]">{carData.shelf}</span>
                      <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700">{carData.stock}</span>
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-dashed border-[#0a4fd1]/35 bg-[#edf2fa]/50 px-3.5 py-2.5 text-xs">
                      <span className="font-bold text-[#063a9e]">بديل متطابق جاهز: {carData.altName}</span>
                      <span className="font-extrabold text-[#0a0a0d]">{carData.altPrice}</span>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            <div className="mt-6 flex items-end justify-between gap-4 border-t border-[#dce0e7] pt-5">
              <div>
                <h3 className="text-lg font-extrabold text-[#0a0a0d]">طلّع القطعة والبديل من أول ثانية</h3>
                <p className="mt-1 text-xs text-[#47566c]">
                  مفيش اعتماد على ذاكرة الصنايعي — أي كاشير جديد يشتغل بكفاءة في 30 دقيقة.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenDownload}
                className="shrink-0 rounded-full bg-[#0a0a0d] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0a4fd1]"
              >
                جرّبها
              </button>
            </div>
          </motion.div>

          {/* CARD 2: Metrivo Policy Rule Card (Zero Negative Stock & Price Guard) (5 cols) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col justify-between rounded-[26px] border border-[#dce0e7] bg-[#f7f8fa] p-6 shadow-[0_6px_24px_rgba(10,10,13,0.03)] lg:col-span-5 md:p-8"
          >
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#47566c] ring-1 ring-[#dce0e7]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0a4fd1]" />
                قواعد حماية تلقائية
              </span>

              {/* Metrivo-style Clean Rule Block */}
              <div
                className="mt-5 rounded-2xl border border-[#dce0e7] bg-white p-4 font-mono text-xs leading-7 shadow-sm"
                dir="ltr"
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b95a8]">
                  rule · partflow.stock_guard
                </div>
                <div className="mt-1.5 space-y-1 text-[#101114]">
                  <div>
                    <span className="text-[#0a4fd1]">if</span> stock_qty &lt; requested_qty
                  </div>
                  <div className="pl-4 text-rose-600">→ block_negative_stock()</div>
                  <div>
                    <span className="text-[#0a4fd1]">if</span> sale_price &lt; min_margin
                  </div>
                  <div className="pl-4 text-amber-600">→ ask_owner_approval()</div>
                  <div>
                    <span className="text-[#0a4fd1]">else</span>{" "}
                    <span className="text-emerald-600">→ deduct_unit(piece|box|carton) ✓</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-[#dce0e7] pt-5">
              <h3 className="text-lg font-extrabold text-[#0a0a0d]">قواعد تتحط مرة واحدة وتحمي فلوسك دايمًا</h3>
              <p className="mt-1 text-xs text-[#47566c]">
                صفر رصيد سالب، تحويل وحدات دقيق (قطعة / علبة / كرتونة)، وحد أدنى لهامش الربح تلقائيًا.
              </p>
            </div>
          </motion.div>

          {/* CARD 3: Metrivo Automatic Follow-ups Timeline (Installments + WhatsApp) (5 cols) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col justify-between rounded-[26px] border border-[#dce0e7] bg-[#f7f8fa] p-6 shadow-[0_6px_24px_rgba(10,10,13,0.03)] lg:col-span-5 md:p-8"
          >
            <div className="space-y-2.5">
              {[
                {
                  step: "قبل الاستحقاق بيوم · 09:00",
                  text: "تنبيه تلقائي: قسط ورشة الأمل (1,480 ج.م) يستحق غدًا",
                  badge: "تنبيه ذكي",
                  tone: "bg-amber-50 text-amber-700 border-amber-200",
                },
                {
                  step: "يوم الاستحقاق · بضغطة واحدة",
                  text: "تم إرسال كشف الحساب المفصّل على واتساب العميل باسم محلك",
                  badge: "واتساب",
                  tone: "bg-[#edf2fa] text-[#063a9e] border-[#0a4fd1]/20",
                },
                {
                  step: "التحصيل · 14:15",
                  text: "تم سداد القسط بالكامل وتحديث الخزينة ورصيد العميل ✓",
                  badge: "مكتمل",
                  tone: "bg-emerald-50 text-emerald-700 border-emerald-200",
                },
              ].map((row) => (
                <div key={row.step} className="rounded-2xl border border-[#dce0e7] bg-white p-3.5 shadow-sm">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#8b95a8]">
                      <Clock className="h-3 w-3" />
                      {row.step}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 font-bold ${row.tone}`}>{row.badge}</span>
                  </div>
                  <div className="mt-1.5 text-xs font-bold text-[#101114]">{row.text}</div>
                </div>
              ))}
            </div>

            <div className="mt-6 border-t border-[#dce0e7] pt-5">
              <h3 className="text-lg font-extrabold text-[#0a0a0d]">متابعة آجل وأقساط وشيكات من غير نسيان</h3>
              <p className="mt-1 text-xs text-[#47566c]">
                السيستم بيفكّرك بالمواعيد ويجهّزلك رسالة واتساب احترافية بكشف الحساب في ثانية.
              </p>
            </div>
          </motion.div>

          {/* CARD 4: Metrivo "Human in the Loop" Interactive Approval Card (7 cols) */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.55, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col justify-between rounded-[26px] border border-[#dce0e7] bg-[#f7f8fa] p-6 shadow-[0_6px_24px_rgba(10,10,13,0.03)] lg:col-span-7 md:p-8"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">
                  رقابة المالك وصلاحيات الموظفين (جرّب تضغط 👇)
                </span>
                <span className="text-[11px] font-semibold text-[#8b95a8]">Audit Log + 2FA</span>
              </div>

              <div className="mt-5 rounded-2xl border border-[#dce0e7] bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[#0a4fd1]">طلب موافقة المشرف · وردية كاشير #2</div>
                    <div className="mt-1 text-base font-extrabold text-[#0a0a0d]">
                      خصم 15% على فاتورة رقم INV-2026-0418 (بقيمة 3,850 ج.م)
                    </div>
                    <div className="mt-1 text-xs text-[#47566c]">
                      الخصم أعلى من الحد المسموح للكاشير (5%) · يُسجَّل تلقائيًا في سجل النشاط (Audit Log)
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setApprovalState("approved")}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                      approvalState === "approved"
                        ? "bg-emerald-600 text-white shadow-sm"
                        : "border border-[#dce0e7] bg-[#f7f8fa] text-[#101114] hover:border-emerald-400 hover:bg-emerald-50"
                    }`}
                  >
                    <Check className="h-4 w-4" />
                    اعتماد الخصم
                  </button>
                  <button
                    type="button"
                    onClick={() => setApprovalState("denied")}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                      approvalState === "denied"
                        ? "bg-rose-600 text-white shadow-sm"
                        : "border border-[#dce0e7] bg-[#f7f8fa] text-[#101114] hover:border-rose-400 hover:bg-rose-50"
                    }`}
                  >
                    <X className="h-4 w-4" />
                    رفض والالتزام بالسعر
                  </button>

                  {approvalState !== "pending" && (
                    <span className="mr-auto text-xs font-bold text-[#063a9e]">
                      {approvalState === "approved"
                        ? "✓ تم الاعتماد وتسجيل اسم المالك والوقت في Audit Log"
                        : "✓ تم الرفض وحفظ هامش ربح الفاتورة بالكامل"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-[#dce0e7] pt-5">
              <div>
                <h3 className="text-lg font-extrabold text-[#0a0a0d]">كل حركة موظف تحت عينك — حتى وأنت برّه المحل</h3>
                <p className="mt-1 text-xs text-[#47566c]">
                  صلاحيات دقيقة لكل موظف، سجل تدقيق غير قابل للتعديل، وتطبيق موبايل لمتابعة الأرباح لايف.
                </p>
              </div>
              <a
                href="https://wa.me/201118445625"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0a4fd1] hover:underline"
              >
                <MessageCircle className="h-4 w-4" />
                اسأل على صلاحيات الفروع
              </a>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
