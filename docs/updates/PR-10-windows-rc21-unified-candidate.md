# PR-10 — المرشح الجامع لمثبّت Windows لنسخة `10.5.8-rc.21` (الموجة 1 + الموجة 2 + إصلاحات `rc.20`)

- **الفرع:** `chore/partflow-rc21-unified-candidate` (مبني على `feat/sahl-read-account-setup` بعد توثيق `rc.20` ومضاف إليه التزامات توافق الترخيص و`Argon2` من `fix/partflow-release-license-compat`).
- **شجرة العمل المعزولة:** `E:\PartFlow-Windows-Acceptance-20261203\rc21-source` (مع مجلد `node_modules` حقيقي كامل ومفتاح التحقق المعتمد لـ `rc.16`).

## 1. ما الذي يجمعه هذا المرشح؟
1. **كامل إصلاحات الموجة الأولى (`PR-0` .. `PR-4`):**
   - تسوية مرتجع المبيعات من المديونية القائمة أولًا (`8 / 100 / 100`).
   - حفظ متوسط التكلفة عند مرتجع الشراء الحدي ومنع `avgCost = 0` (`60` + فرق `100`).
   - قفل الحقول المالية في الفواتير المرتبطة وقصر التعديل على الملاحظات.
   - تصفية ترويسة `ACC-1` ودمج كميات مخازن سهل بموافقة صريحة (`78 + 57 = 135`) وتنبيه التكلفة الصفرية.
2. **كامل ميزات الموجة الثانية (`PR-6` .. `PR-9B`):**
   - العميل النقدي الافتراضي والبيع بـ `F10` في `POSPage`.
   - فصل رسوم الشحن عن إيراد البضاعة والربح في التقريرين، وربط الإيداع والصرف اليدوي بسجل التدقيق ذريًا.
   - ضريبة القيمة المضافة الاختيارية (`VAT` شامل/غير شامل) في POS والفاتورة العادية والمرتجع.
   - نقل وحفظ واستخدام مستويات أسعار سهل الأربعة (`price1..4`).
   - تحسين الوصول RTL و`htmlFor` وتوليد الباركود والرجوع من المعاينة، وتجهيز حساب قراءة سهل من شاشة الدعم.
3. **كامل إصلاحات التغليف والتوافق من `rc.20` (`fix/partflow-release-license-compat`):**
   - الحفاظ على بصمة مفتاح التحقق المعتمد لـ `rc.16` (`d91dd95095f3e3625867e753b2d9c17e1d103b7206f025bb2527c4f14baceee5`) وفحصها في `electron-builder-after-pack.cjs` بمعزل عن متغيرات بيئة جهاز البناء.
   - التحقق الإلزامي من اعتمادات بدء تشغيل `argon2` (`argon2.cjs`, `@phc/format/index.js`, `node-gyp-build`) داخل `app.asar`.
   - دعم اختبار الترقية عبر الإصدارات (`PARTFLOW_AUDIT_PREVIOUS_ASAR` + `PARTFLOW_AUDIT_ASAR`) واستعادة النسخ المشفّرة.

## 2. هوية الحزمة الموقّعة وبصمات `SHA-256`

| الملف | الحجم (بايت) | `SHA-256` | حالة التوقيع والختم |
|---|---:|---|---|
| `release\PartFlow-10.5.8-rc.21-Setup.exe` | `135,193,224` | `09fed55e56151413e8428d4afb9f675ef60a4b4cc17737f05fdb93b74d53c514` | `Valid` (`E950B2D3C22831B0EDE52E0F69D7C0C422BCBE02` + `DigiCert SHA256 RSA4096 Timestamp Responder 2026 1`) |
| `release\win-unpacked\PartFlow.exe` | `250,425,152` | `4ec5dcc432e6510740f9e3cc2c26cd3b7d4b6009e7cab320dc41c5eeb196d3eb` | `Valid` (نفس الشهادة + ختم DigiCert) |
| `release\win-unpacked\resources\app.asar` | `73,738,221` | `3272ad29dfc3d8d114a76bc024de6422fd6db00638f8a72d39603bd87ca6cfbc` | يطابق `asar-integrity.sha256` بنسبة 100% |
| `release\win-unpacked\resources\asar-integrity.sha256` | `65` | `d0ca3c0b383ad176b1d16fbc6aec299065498be8cd8e5ab0d6f3a7758ce4359a` | — |

## 3. نتائج بوابات التحقق الشاملة
- **البناء (`npm run build`):** نجح (`0` أخطاء، `33.22s`).
- **فحص أنواع الاختبارات (`npm run typecheck:tests`):** نجح (`0` أخطاء).
- **الفحص الساكن (`npm run lint`):** `0` أخطاء و`20` تحذيرًا قائمًا مسبقًا.
- **حزمة Vitest الشاملة (`NODE_OPTIONS=--no-experimental-webstorage npm test -- --maxWorkers=1 --testTimeout=60000 --pool=forks`):** **`162 / 162` ملفًا (`1,669 / 1,669` اختبارًا) ناجحًا** (`0` فشل؛ ملحوظة بيئية: Node `v26.12.1` يتطلب `--no-experimental-webstorage` لاختبارات jsdom).
- **اختبارات Playwright E2E المعزولة للموجتين 1 و2 (`11` سيناريو في `financial-audit-remediation.spec.ts`):** **`11 / 11` ناجحة** (`2.7m`).
- **فحص محتوى `app.asar` وتوافق الترخيص:**
  - `17 / 17` ملفًا حرجًا موجودة (`sahl-mysql.cjs`, `sahl-staging.cjs`, `einvoicing/*`, `mysql2`, `argon2`, `@phc/format`, `node-gyp-build`, `pos-walk-in.cjs`, `sales-totals.cjs`, `sahl-sale-price.cjs`, `sales-return-settlement.cjs`) مع `135` ملف تعريف حزمة `node_modules`.
  - بصمة المفتاح المدمج تطابق خط أساس `rc.16` (`d91dd95095f3e3625867e753b2d9c17e1d103b7206f025bb2527c4f14baceee5`)، واجتاز التحقق قبول سيريال موقّع بأداة الترخيص المحلية (`RC21-QA-TEST`) ورفض السيريال المعدّل (`Invalid token signature`).
- **اختبار الحمولة المعبّأة عبر الإصدارات (`PARTFLOW_AUDIT_PREVIOUS_ASAR=rc.16` ← `PARTFLOW_AUDIT_ASAR=rc.21`):** **`4 / 4` اختبارات ناجحة** (`1.2m`) شملت الترقية من `rc.16` إلى `rc.21`، مرتجع `8 / 100 / 100`، استعادة النسخة المشفّرة `.hwbak`، بيع الكونتر `F10`، الضريبة الاختيارية، والترحيل المباشر من سهل مع دمج المخازن.
- **ملاحظة حول اختبار ضيف Windows في QEMU:** اجتاز `rc.20` (الذي يطابق `rc.21` في بوابة التغليف و`argon2` ومفتاح `rc.16`) قبول QEMU الكامل (`Windows 10 Enterprise LTSC 19044`)؛ ولم يُنشأ overlay جديد لـ `rc.21` داخل QEMU حفاظًا على المساحة الحرة المتبقية على القرص `E:` (`4.3 GB`) والتزامًا بعدم حذف أي ملف من أدلة `rc.20` السابقة.
