# PartFlow

**Desktop Inventory, POS, Multi-Branch Accounting & E-Invoicing System for Automotive Spare-Parts Stores — By Dar Tech**

[![CI](https://github.com/Helpers-Technologies/autoparts-inventory---pos-system/actions/workflows/ci.yml/badge.svg)](https://github.com/Helpers-Technologies/autoparts-inventory---pos-system/actions/workflows/ci.yml)

**الإصدار الحالي:** `11.0.0` (Windows x64 — Electron `45.5.0` · React `19` · TypeScript `6` · SQLCipher · Argon2id)

تطبيق سطح مكتب مستقل (`Offline-First`) موجّه لمحلات وتجار ومراكز قطع غيار السيارات. يدير كتالوج السيارات وتوافق القطع والبدائل، والمخزون متعدد الوحدات (`3+` وحدات) ومتعدد الفروع، ونقطة البيع (`POS`) والورديات، والمبيعات والمشتريات والضريبة الاختيارية (`VAT`)، والمرتجعات، والأقساط وحافظة الشيكات (`ADR 002`)، والشبكة المحلية متعددة الأجهزة (`LAN Multi-Terminal` — `ADR 001`)، والفوترة الإلكترونية (`ETA` مصر و`ZATCA` السعودية)، والترحيل المباشر من نظام «سهل» (`SAHL`)، مع قاعدة بيانات محلية مشفرة بـ `SQLCipher`.

---

## نظرة عامة وهوية النظام

`PartFlow` منتج مستقل من **Dar Tech** ومخصّص بالكامل لقطاع قطع غيار السيارات:

| المعرّف | القيمة |
| --- | --- |
| **Product Brand** | `PartFlow — By Dar Tech` |
| **Technical Application ID** | `com.helperstechnologies.autoparts` / `com.helperstechnologies.partflow.desktop` |
| **Local Encrypted DB** | `autoparts-inventory.secure.sqlite` (SQLCipher) |
| **Storage Namespace** | `autoparts_inventory_v1::` |
| **Device / License / Support Codes** | `APW-…` · `APLIC.…` · `APBRN.…` · `APSUP.…` · `PFLAN.…` |

---

## أبرز المميزات في الإصدار `11.0.0`

| المجال | القدرات الأساسية |
| --- | --- |
| **كتالوج السيارات والتوافق** | `352` ماركة بشعارات أوفلاين و`3,058` موديل، تصنيف بلد المنشأ، ربط القطعة بعدة ماركات/موديلات/أجيال/محركات ومدى سنوات، مستكشف قطع حسب السيارة (`PartsFinder`)، وجراج سيارات العملاء |
| **قطع الغيار والبدائل** | `Part Number`، أرقام `OEM` متعددة، الماركة والجودة والحالة، مكان التركيب والرف، الضمان، وبدائل القطع (`Cross Reference`) |
| **المخزون متعدد الوحدات (`3+`) والفروع** | وحدة أساسية + وحدات إضافية مسمّاة (مثل كرتونة / علبة / قطعة) مع حفظ دقيق لوحدة الأساس (`Base-Unit Conservation`) وتثبيت معامل التحويل وتكلفة الوحدة (`COGS`) تاريخيًا على المستندات، مع عزل كامل للفروع وتحويلات وجرد دوري |
| **نقطة البيع (`POS`) والورديات** | بيع سريع بعميل نقدي افتراضي واختصارات (`F8` تعليق / `F9` مرتجع / `F10` اعتماد محمي ضد التكرار)، باركود/OEM، تعليق فواتير متعددة، ورديات الكاشير (`Z-Report`) وفصل نقدي الدرج عن وسائل الدفع الإلكترونية |
| **المبيعات والمشتريات والضريبة (`VAT`)** | حساب عشري دقيق بالـ `BigInt` (`decimal-money.cjs`)، ضريبة قيمة مضافة اختيارية (شاملة/غير شاملة)، أكواد خصم بحدود استخدام مفهرسة `O(1)`، مستويات أسعار متعددة (بما فيها أسعار سهل الـ 4)، ومتوسط تكلفة مرجّح (`WAC`) |
| **المرتجعات وحماية المستندات** | مرتجع مبيعات آجل بقاعدة «الخصم من الدين أولًا» ثم رد التحصيل بوسيلته الأصلية ومزامنة الأقساط، مرتجع مشتريات مع حفظ `WAC` وتسجيل فروقات التكلفة، وقفل التعديل المالي للفواتير المرتبطة بدفعة أو مرتجع أو شيك أو قسط أو فاتورة إلكترونية |
| **الأقساط وحافظة الشيكات (`ADR 002`)** | جداول أقساط ذرية ومتساوية بدقة عشرية كاملة، تخصيص دفعات `FIFO`، تتبع الشيكات الواردة والصادرة (إنشاء / إيداع / تحصيل / ارتداد / إلغاء) مع عكس كامل للخزينة والذمم والأقساط عند الارتداد |
| **شبكة المحل (`LAN Multi-Terminal` — `ADR 001`)** | ربط عدة أجهزة بيع على الشبكة المحلية عبر `HTTPS` بشهادة `ECDSA P-256` مثبتة البصمة (`TLS Pinning`)، رموز اقتران أحادية الاستخدام (`PFLAN.`)، مزامنة فورية عبر `SSE`، وإلغاء فوري للجهاز مع قفل جلسة العميل |
| **الطباعة والقوالب المخصصة (`ADR 003`)** | قوالب بإصدارات مثبتة على كل فاتورة معتمدة (`A4` / `A5` / `DotMatrix` / إيصال حراري `80mm` و`57mm`)، تصدير `PDF` مباشر مع عزل فروع كامل ودعم عربي `RTL` |
| **الفوترة الإلكترونية (`ETA` / `ZATCA`)** | تكامل ضريبي رسمي لمصلحة الضرائب المصرية (`ETA` — توقيع رقمي وتسلسل) وهيئة الزكاة والضريبة السعودية (`ZATCA` — `CSR` / `UBL` / `TLV` / `XMLDSig`) مع طابور إرسال وإعادة محاولة وقفل ضريبي |
| **الانتقال من نظام «سهل» (`SAHL Migration`)** | سحب مباشر للقراءة فقط من `MySQL` (أو استيراد `Excel/CSV`) للأصناف والعملاء والموردين ووحدات `items_units` والأسعار الأربعة والأرصدة، معاينة فروقات للقراءة فقط، تحديث بالموافقة الصريحة (`selectedUpdateKeys`)، ونسخة احتياطية ذرية `before-import-*` قبل الكتابة |
| **الشحن والتوصيل و«بوسطه»** | إدارة التوصيل بسائقي الفرع وشركات الشحن، تسوية `COD` وصرف أجر السائق ذريًا، وتكامل مباشر مع `Bosta` (أسعار، إنشاء شحنة، تتبع، `Webhook`) |
| **التقارير والتحليلات والرواتب** | تقارير مالية ومخزنية وفصل إيراد البضاعة عن الشحن والضريبة، تحليلات متقدمة (`ABC`، دوران المخزون، المخزون الراكد، ربحية العملاء)، عمولات الموردين والموظفين، رواتب، مساعد المشتريات الذكي، مركز الضمان، ومركز التسويق |
| **النسخ الاحتياطي والسحابة والموبايل** | نسخ مشفرة `.hwbak` بـ `AES-256-GCM` واستعادة ذرية آمنة، أرشيف سحابي مشفر بكلمة مرور المالك، وتطبيق موبايل مرافق (`Flutter`) لمسح وجرد المخزون عبر طابور عمليات ذري (`idempotent`) |

---

## نظام الباقات والتراخيص

تعمل بوابات الميزات بطبقتين متزامنتين (في `Main Process` والواجهة):
1. **سقف الترخيص الموقّع (`Ed25519`):** مرتبط ببصمة الجهاز (`APW-…`) مع حماية ساعة النظام (`clock_tampered` رتيبة ضد التلاعب).
2. **تفضيلات المالك:** تفعيل أو إخفاء الوحدات المسموحة من الإعدادات.

- **الباقة الأساسية (`basic`):** `pos`, `salesInvoices`, `purchaseInvoices`, `quotations`, `returns`, `products`, `inventory`, `stocktakes`, `alerts`, `customers`, `suppliers`, `drivers`, `cashbox`, `dues`, `reports`.
- **الباقة الاحترافية (`pro` — تضيف على الأساسية):** `vehicleCatalog`, `barcodeSystem`, `multiSalePrices`, `creditSales`, `partAlternatives`, `expiryTracking`, `excelExport`, `dataImport`, `employeesReport`, `pricingRules`, `supplierCommissions`, `purchasingAssistant`, `bulkProductTools`, `posMultiHold`, `employeePayroll`, `shippingManagement`.
- **الباقة الشاملة (`full` — تضيف على الاحترافية):** `warrantyCenter`, `advancedAnalytics`, `marketingHub`, `whatsappIntegration`, `advancedSecurity`, `twoFactorAuth`, `activityLog`, `advancedAlerts`, `darkMode`, `bostaIntegration`.
- **إضافات مستقلة (`standalone`):** `mobileCompanion`, `cloudBackup` (+ توسيع الفروع عبر `APBRN.…`).

المصدر المرجعي الواحد للقائمة هو [src/lib/features.ts](src/lib/features.ts).

---

## نموذج الأمان وسلامة البيانات

| الطبقة | التنفيذ الفعلي في `11.0.0` |
| --- | --- |
| **قاعدة البيانات** | `SQLCipher` عبر `better-sqlite3-multiple-ciphers` مع معاملات `BEGIN IMMEDIATE` وجداول `idempotency` دائمة |
| **كلمات المرور والمصادقة** | `Argon2id` (`m=65536, t=3, p=4`)، مصادقة ثنائية `TOTP 2FA` بأكواد استرداد أحادية الاستخدام، وقفل متصاعد لمحاولات الدخول مخزن في SQLite مع تسلسل الطلبات المتزامنة |
| **الجلسات وعزل العمليات** | `contextIsolation: true` · `nodeIntegration: false` · `sandbox: true` · `webSecurity: true` · `CSP` صارم، صلاحية جلسة زمنية وإبطال فوري للجلسات عند تغيير كلمة المرور |
| **حماية التخزين والتدقيق** | `storage-mutation-policy.cjs` يمنع التلاعب المباشر بالجداول المحمية ويفرض إشارات قيود الخزينة وسجل `auditLogs` للذيل الأقدم فقط، مع عزل صارم للفروع عبر كل قنوات الـ IPC والطباعة والفوترة |
| **حماية الأسرار والنسخ** | `safeStorage` (`Windows DPAPI`) لأسرار `MFA` و`Cloud Archive` و`LAN` و`Bosta` و`SAHL`، وتشفير `.hwbak` بـ `AES-256-GCM` مع تقييد معاملات `scrypt` |
| **سلامة الحزمة والتوقيع** | فحص `app.asar` بـ `original-fs` بوضع `Fail-Closed` مقابل `asar-integrity.sha256` + توقيع `Authenticode` وختم زمني `RFC-3161` عبر `scripts/sign-win.cjs` وبوابة `afterPack` للتحقق من مفتاح ترخيص `rc.16` |

---

## التقنية المستخدمة

| الطبقة | التقنية والإصدار |
| --- | --- |
| **Desktop Runtime** | Electron `45.5.0` |
| **UI Framework** | React `19.2` + TypeScript `6.0` + React Router `7` |
| **Styling & Charts** | Tailwind CSS `3.4` + `lucide-react` + `recharts` |
| **Database & Native Crypto** | `better-sqlite3-multiple-ciphers` (`13.2.0`) · `argon2` (`0.44.0`) · `mysql2` (`3.26.0`) |
| **Build & Packaging** | Vite `8` + `electron-builder` `26` (Windows NSIS x64 / Linux `.deb` & `AppImage`) |
| **Testing** | Vitest `4.1` (`172` ملف / `1,729` اختبار) + Playwright Electron E2E (`@playwright/test`) |

---

## التشغيل المحلي وأوامر التطوير

### المتطلبات
- **Windows 10/11 64-bit** للتطبيق النهائي والتغليف.
- **Node.js 22+** و**npm 10+**.
- وجود `electron/license-public-key.cjs` (للتطوير المحلي يمكن النسخ من المثال):
  ```powershell
  copy electron\license-public-key.example.cjs electron\license-public-key.cjs
  ```

### الأوامر الأساسية
```powershell
npm install                  # تثبيت الاعتماديات
npm run dev                  # تشغيل واجهة Vite فقط
npm run electron:dev         # تشغيل التطبيق كاملًا داخل Electron
npm run build                # فحص أنواع src وبناء dist (tsc -b && vite build)
npm run typecheck:tests      # فحص أنواع شجرة الاختبارات
npm run lint                 # فحص ESLint
npm test                     # تشغيل كامل مجموعة Vitest
npm run test:coverage        # تقارير التغطية
npm run test:e2e             # تشغيل Playwright Electron E2E
npm run test:smoke:e2e       # مجموعة الدخان E2E
npm run catalog:sync         # تحديث كتالوج السيارات
npm run dist:win             # بناء وتوقيع مثبّت Windows NSIS (PartFlow-11.0.0-Setup.exe)
```

> **ملاحظة على Node 25+:** عند تشغيل `vitest` على بيئة Node 25+، استخدم `NODE_OPTIONS=--no-experimental-webstorage` لتوافق `jsdom` مع `localStorage`.

---

## البناء النهائي والتوقيع (`Windows`)

```powershell
$env:PARTFLOW_REQUIRE_SIGNING = "1"
npm run dist:win
```

تُحفظ حزمة الإخراج في `release/` باسم `PartFlow-11.0.0-Setup.exe` (وتمر عبر `scripts/prepare-dist-win.cjs` → `electron-builder` → `scripts/electron-builder-after-pack.cjs` → `scripts/sign-win.cjs` مع التحقق من بصمة مفتاح ترخيص `rc.16` `d91dd950...` وتوقيع `SHA-256` مع ختم زمني `DigiCert`).
لإصدار التراخيص من المشروع المرافق (`../autoparts-license-studio`):
```powershell
npm run license:studio
npm run license:generate -- --help
```

---

## بنية المستودع والتوثيق

```text
PartFlow/
├── .github/workflows/       # CI / Nightly / Windows Release EXE
├── build/                   # أيقونات التطبيق وملفات Linux AppArmor
├── docs/
│   ├── SRS.md               # وثيقة مواصفات متطلبات النظام الكاملة (SRS)
│   ├── adr/                 # قرارات معمارية (ADR 001 LAN، ADR 002 أقساط/شيكات، ADR 003 وحدات/طباعة)
│   ├── updates/             # سجل المرشحات وتقارير المطابقة مع سهل (rc.17 → rc.25)
│   └── client-installation-guide-ar.md
├── electron/                # 67 وحدة Main Process (SQLCipher، IPC، LAN، فواتير إلكترونية، سهل، طباعة، ترخيص)
├── scripts/                 # سكربتات البناء والتوقيع وفحوصات الدخان الأصلية
├── src/                     # 66 صفحة React و15 وحدة features و15 سياق store
├── tests/                   # Unit + Component + Integration + Playwright Electron E2E
├── AI_SYSTEM_CONTEXT.md     # الدليل الهندسي الشامل المخصص لوكلاء الذكاء الاصطناعي
├── SYSTEM_IDENTITY.md       # بطاقة هوية النظام
└── SECURITY.md              # سياسة الأمان والملفات الحساسة
```

---

## ملفات حساسة لا تُرفع أبدًا

- `electron/license-public-key.cjs` الخاص بالتوزيع الفعلي (عند استخدام مفاتيح إنتاجية خاصة).
- مجلد `.license/` أو أي مفاتيح خاصة `.pem` / `.pfx` أو قواعد بيانات عملاء حقيقية أو ملفات `.hwbak`.
