# مسودات طلبات دمج خطة PartFlow وسهل

كل عنوان أدناه جاهز للاستخدام مع الفرع المذكور وتقرير الإثبات المرتبط به. تُشغّل الفحوص في شجرة عمل الفرع، وتُنشئ سيناريوهات التدقيق قاعدة وملف مستخدم مؤقتين أثناء تشغيل Electron.

```powershell
npm run build
npm run typecheck:tests
npm run lint
npm test -- --maxWorkers=1 --testTimeout=60000 --pool=forks
npm run test:e2e -- tests/e2e/flows/financial-audit-remediation.spec.ts --workers=1 --grep '<اسم السيناريو المحدد أدناه>'
```

## PR-0 — تثبيت خط أساس مستقل لـPartFlow

الفرع `chore/partflow-sahl-baseline-rc17`. يثبّت حالة المصدر، ويوثّق فجوة الإصدار المثبّت ومخرجات الفحص. طابقت 563 بصمة في شجرة العمل الأصلية، ونجح البناء واسترداد عملية بيع بعد فقد رد الحفظ. [تقرير خط الأساس](PR-0-baseline.md)

سيناريو Electron هو `POS recovers a committed sale`.

## PR-1 — تسوية مرتجع البيع من المديونية القائمة

الفرع `fix/sales-return-debt-first`. يخصم المرتجع من المديونية افتراضيًا في الآجل المفتوح، ويسجل الرصيد الزائد أو يرد التحصيل بوسيلته الأصلية عند اختياره. في الحالة المرجعية أصبح المخزون 8 والذمة 100 والخزينة 100. [تقرير مرتجع المبيعات](PR-1-sales-return-debt-first.md)

سيناريو Electron هو `Sahl pilot settles returns from remaining debt`.

## PR-2 — حفظ قيمة المخزون عند مرتجع شراء مرتفع التكلفة

الفرع `fix/purchase-return-inventory-cost`. يحتفظ بالمتوسط السابق عند بقاء كمية بعد المرتجع وقيمة غير موجبة، ويسجل فرق التقييم مستقلًا. أثبتت الحالة المرجعية بقاء قطعة بقيمة 60 وسجل فرق 100. [تقرير تكلفة المرتجع](PR-2-purchase-return-cost.md)

سيناريو Electron هو `Sahl pilot keeps purchase return valuation`.

## PR-3 — قفل الحقول المالية في الفواتير المرتبطة

الفرع `fix/linked-invoice-edit-protection`. يقصر تعديل الفاتورة المرتبطة بمرتجع أو تحصيل لاحق أو حركة تكلفة تالية على الملاحظات. اختُبر القفل في الواجهة ومسار الحفظ، واجتاز الفرع 1,639 اختبارًا في التشغيل الشامل. [تقرير حماية التعديل](PR-3-linked-invoice-edit-protection.md)

سيناريو Electron هو `Sahl pilot permits only notes`.

## PR-4 — تصفية ترويسة سهل ودمج الأرصدة بموافقة صريحة

الفرع `fix/sahl-mysql-stock-migration`. يستبعد صف عنوان الحساب، ويجمع الأرصدة عند ربط مخازن المصدر بالفرع نفسه بعد الموافقة. أثبت التحقق حفظ 135 وحدة أساسية، وظهور مصدرَي الكمية 78 و57، والتراجع عند فشل حفظ الدفعة. اجتاز الفرع 1,643 اختبارًا في التشغيل الشامل. [تقرير ترحيل المخزون](PR-4-sahl-mysql-stock-migration.md)

سيناريو Electron هو `direct SAHL migration confirms`.

## PR-5 — تجهيز مثبت Windows المرشح 10.5.8-rc.20

الفرع `fix/partflow-release-license-compat` مبني على `chore/partflow-rc18-candidate`. يتحقق بناء NSIS من موصل MySQL وملفات الترحيل والفوترة الإلكترونية واعتمادات تشغيل Argon2، ومن الاحتفاظ بمفتاح التحقق الذي كان يقبله `rc.16`. طابقت حمولة مثبّت `rc.20` مخرجات البناء. نجح التثبيت النظيف والترقية من `rc.16` مع استمرار الترخيص، ونجحت استعادة النسخة المشفّرة بعد إعادة التشغيل. [تقرير المرشح](PR-5-windows-rc20-candidate.md)

أمر البناء هو `npm run dist:win -- --publish never`. يستخدم اختبار الحمولة `PARTFLOW_AUDIT_ASAR` لقراءة ملف ASAR المعبأ بدل حمولة التطوير.

## PR-6 — البيع النقدي السريع من نقطة البيع

الفرع `feat/pos-walk-in-checkout`. يختار عميل الكونتر تلقائيًا في البيع المدفوع عند الاستلام. أثبت البيع عبر F10 وصول 99.99 إلى خزنة الوردية وخفض المخزون بوحدة في متجر دون عملاء مسجلين. اجتاز الفرع 1,648 اختبارًا في التشغيل الشامل. [تقرير البيع النقدي](PR-6-pos-walk-in-checkout.md)

سيناريو Electron هو `POS F10 posts a walk-in counter sale`.

## PR-7A — فصل رسوم الشحن عن إيراد البضاعة والربح

الفرع `fix/report-shipping-separation`. يوحد حساب التقريرين ويعرض الشحن مستقلًا. تحققت القيم 100 لإيراد البضاعة و25 للشحن و50 للربح بعد المرتجع. اجتاز التشغيل العام 1,648 اختبارًا. [تقرير الشحن](PR-7A-shipping-in-reports.md)

سيناريو Electron هو `financial and parts reports show shipping separately`.

## PR-7B — ربط الإيداع والصرف بسجل التدقيق

الفرع `fix/manual-cash-audit`. يحفظ حركة الخزنة وأثرها في معاملة واحدة، ويسترد الحركة عند انقطاع الرد. نجح اختبار التراجع بعد فشل الكتابة، واجتاز الفرع 1,648 اختبارًا في التشغيل الشامل. [تقرير تدقيق الخزنة](PR-7B-manual-cash-audit.md)

سيناريو Electron هو `manual cash deposits and withdrawals`.

## PR-8A — دعم السعر الشامل وغير الشامل للضريبة

الفرع `feat/optional-invoice-vat`. يحسب الضريبة في نقطة البيع والفاتورة العادية ويوزعها على المرتجعات. أثبت التحقق تحصيل 28.50 منها 3.50 ضريبة في نقطة البيع، وحفظ فاتورة شاملة بـ50 ثم رد 25 عند إرجاع وحدة. اجتاز التشغيل العام 1,653 اختبارًا. [تقرير الضريبة](PR-8A-optional-invoice-vat.md)

سيناريو Electron هو `optional invoice VAT is recorded`.

## PR-8B — استخدام مستويات أسعار سهل الأربعة بعد الترحيل

الفرع `feat/sahl-migration-price-tiers`. يحفظ السعرين الثالث والرابع، ويستخدم قائمة الميزات الموقّعة لإتاحة وظائف الانتقال. أثبت الترحيل وإعادة التشغيل البيع بالسعر الرابع 73.75، واجتاز التشغيل العام 1,656 اختبارًا. [تقرير الأسعار والترخيص](PR-8B-sahl-price-tiers.md)

سيناريوهات Electron هي `direct SAHL migration confirms` و`POS pins checkout` و`stocktake and branch transfer`.

## PR-9A — تحسين الوصول واللغة في التهيئة والباركود

الفرع `fix/arabic-workflow-accessibility`. يربط الحقول بتسمياتها ويعرض تلميحًا عربيًا للتاريخ، ويضيف الرجوع وتوليد الباركود من المعاينة. اختُبرت التهيئة وحفظ الرقم وقراءته مجددًا بعد إعادة التشغيل. [تقرير الوصول والباركود](PR-9A-arabic-accessibility.md)

سيناريوهات Electron هي `migration first run` و`barcode preview generates` و`idle lock revokes`.

## PR-9B — إعداد حساب قراءة محلي من شاشة الدعم

الفرع `feat/sahl-read-account-setup`. ينشئ قارئًا مقيدًا بأعمدة الترحيل، ويفحص صلاحياته قبل حفظ الاتصال مشفّرًا. أثبت اختبار Electron إعداد الحساب مرة واحدة وإعادة استخدامه للسحب بعد إعادة التشغيل. [تقرير حساب القراءة](PR-9B-sahl-read-account-setup.md)

سيناريو Electron هو `SAHL support provisions a local reader`.

## PR-10 — المرشح الجامع لمثبّت Windows `10.5.8-rc.21` (الموجة 1 + الموجة 2 + إصلاحات `rc.20`)

الفرع `chore/partflow-rc21-unified-candidate` مبني على `feat/sahl-read-account-setup` مع دمج التزامات توافق ترخيص `rc.16` وفحص `argon2`/`@phc/format` من `fix/partflow-release-license-compat`. اجتاز البناء وفحص الأنواع و`1,669` اختبارًا في `162` ملفًا و`11` سيناريو Playwright E2E و`4` اختبارات على حمولة `app.asar` المعبّأة (شاملة الترقية من `rc.16` واستعادة النسخة المشفّرة) وأنتج المثبّت الموقّع `PartFlow-10.5.8-rc.21-Setup.exe` (`SHA-256: 09fed55e56151413e8428d4afb9f675ef60a4b4cc17737f05fdb93b74d53c514`). [تقرير المرشح الجامع](PR-10-windows-rc21-unified-candidate.md)

## الموجة الثالثة — مقترحات الشبكة والأقساط والوحدات والطباعة

الفرع `docs/sahl-strategic-architecture`. يقدّم قرارات مقترحة وتقديرات واختبارات قبول للشبكة المحلية، والأقساط والشيكات، والوحدات والطباعة. [القرارات وحالة الجاهزية](RELEASE-SUMMARY-VS-SAHL.md)
