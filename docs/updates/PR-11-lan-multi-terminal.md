# PR-11 — تشغيل عدة نقاط بيع على شبكة المحل المحلية (ADR 001: LAN Multi-Terminal — المرحلة 1 و2)

- **الفرع:** `feat/lan-multi-terminal-milestone-1` (مبني على `origin/repair/production-hardening-2026-09` @ `ab537f1`).
- **الهدف:** تنفيذ البنية الأساسية الكاملة لـ [`docs/adr/001-lan-multi-terminal.md`](../adr/001-lan-multi-terminal.md) بحيث يستطيع صاحب محل قطع الغيار تشغيل جهاز واحد كسيرفر رئيسي (`LAN Host`) يستضيف قاعدة بيانات `SQLCipher`، وربط أجهزة الكاشير والمخازن داخل المحل عليه عبر اتصال محلي مشفّر `TLS 1.2/1.3` بدون الحاجة لإنترنت أو سيرفر خارجي.

## 1. ما الذي أُنجز في هذا التحديث؟

### أ. التشفير وتثبيت الشهادة (`electron/lan-cert.cjs`)
- توليد شهادة **X.509 v3 ذاتية التوقيع (ECDSA P-256)** بالكامل بـ Node.js (ASN.1 DER) بدون أي اعتماد خارجي على `openssl` على Windows.
- حفظ المفتاح الخاص مشفّرًا عبر `safeStorage` على جهاز المضيف وإعادة تحميله عبر عمليات التشغيل للحفاظ على ثبات البصمة (`SHA-256`).
- فرض **TLS Fingerprint Pinning** صرامةً في كل اتصال HTTPS وSSE بحيث يُرفض أي خادم غير مطابق فورًا بخطأ `lan_tls_fingerprint_mismatch`.

### ب. بروتوكول المضيف ونقاط البيع والاقتران (`electron/lan-network.cjs` + `electron/main.cjs`)
- **اقتران آمن لمرة واحدة:** يولّد المدير كود اقتران بصيغة `PFLAN.<base64url>` صالح لمدة `10` دقائق ولمرة واحدة فقط (مع `rate limit` ضد التخمين).
- **تخزين آمن للأسرار:** يحتفظ المضيف ببصمة `SHA-256` فقط لسر الجهاز في `__lan_paired_terminals` (مُضاف إلى `PROTECTED_KEYS` في `electron/storage-security.cjs`) مع مقارنة زمنية ثابتة `timingSafeEqual`، بينما يحفظ الجهاز الفرعي سره مشفّرًا في `lan-config.json`.
- **إلغاء فوري للصلاحية (`Revoke`):** عند إلغاء أي جهاز من المضيف يُغلق بث `SSE` فورًا (`event: revoked`) وتُمسح جلساته النشطة وتُرفض أي طلبات لاحقة برمز `terminal_revoked`.
- **إعادة استخدام الأوامر الذرية (`IMMEDIATE` + `operationId`):** تمرّر النقاط الفرعية عمليات البيع والشراء والتحصيل والتحويل والجرد إلى نفس معالجات SQLite الذرية على المضيف (`sales:create`, `purchases:create`, `payments:record`, `stock:transfer`, `stock:apply-take`, `inventory:adjust`, ...) مع الحفاظ الكامل على منع البيع بالسالب ومنع التكرار عند انقطاع الرد.
- **قائمة بيضاء صارمة للقنوات (`LAN_ALLOWED_CHANNELS`):** تُمنع القنوات الإدارية الحساسة عن الشبكة (`backup:*`, `storage:export`, `storage:import`, `storage:clear-prefix`, `data-import:*`, `lan:*`, `license:activate`) وترجع `403 lan_channel_forbidden`.
- **تقييد الفرع على مستوى الجهاز (`electron/branch-scope.cjs` + `electron/storage-mutation-policy.cjs`):** عند ربط نقطة بيع بفرع محدد، يُفرض هذا الفرع على القراءة والكتابة حتى لو سجّل المدير دخوله من تلك النقطة، ويُمنع موظفو الفروع الأخرى من الدخول عليها (`terminal_branch_mismatch` / `branch_access_denied`).
- **بث التحديثات الحية (`GET /api/lan/events` عبر SSE):** أي عملية بيع أو تحصيل أو تعديل مخزون على المضيف أو أي نقطة بيع تُبث لحظيًا لكل الأجهزة المتصلة.
- **بوابة تغليف Windows (`scripts/electron-builder-after-pack.cjs`):** أُضيف `electron/lan-cert.cjs` و`electron/lan-network.cjs` إلى قائمة الملفات الإلزامية داخل `app.asar`.

### ج. الواجهة العربية RTL والمزامنة التلقائية
- **بطاقة الشبكة المحلية (`src/features/lan/LanNetworkCard.tsx` + `src/features/lan/lanErrors.ts`):** مدمجة في «مركز الربط والتكاملات» (`IntegrationsPage.tsx`) لإدارة تشغيل/إيقاف المضيف، عرض عناوين IP وبصمة TLS، توليد كود الربط مع خيار تقييد الفرع، متابعة الأجهزة المتصلة لحظيًا، وإلغاء الربط بتأكيد صريح.
- **ربط سلس للجهاز الثاني من البداية (`LoginPage.tsx` + `ActivationPage.tsx`):** يمكن ربط جهاز كاشير جديد مباشرة من شاشة التفعيل أو شاشة تسجيل الدخول بلصق كود `PFLAN.`.
- **مؤشر حالة حي في الشريط العلوي (`Topbar.tsx`):** يعرض `سيرفر محلي • N متصل` على المضيف، و`نقطة بيع • متصل` أو تحذير `غير متصل بالرئيسي` أو `تم إلغاء الربط` على الأجهزة الفرعية.
- **تحديث تلقائي بدون مسح السلة (`AppContext.tsx`):** عند وصول إشعار `lan:remote-revision` عبر SSE، يُعاد تحميل المخزون والأرصدة تلقائيًا (`refreshFinancialState`) بدون التأثير على سلة الكاشير المفتوحة.

[مراجعة PR #4 ونتائج المرشح الموقّع rc.22](PR-11-lan-review-rc22.md)

## 2. نتائج التحقق وبوابات القبول (ADR 001 Acceptance Gates)

| البوابة / الفحص | النتيجة | الدليل |
|---|---|---|
| البناء (`npm run build`) | ناجح (`0` أخطاء) | `tsc -b && vite build` |
| فحص أنواع الاختبارات (`npm run typecheck:tests`) | ناجح (`0` أخطاء) | `tsc -p tsconfig.test.json --noEmit` |
| الفحص الساكن (`npm run lint`) | ناجح (`0` أخطاء، `20` تحذيرًا قائمًا مسبقًا) | `eslint .` |
| شهادات TLS ومصافحة HTTPS (`lan-cert.test.ts`) | **`3 / 3` ناجح** | توليد X.509 v3، تخزين مشفّر، مصافحة TLS 1.2/1.3 حقيقية |
| بوابات ADR 001 على SQLite حقيقي (`lan-network.test.ts`) | **`6 / 6` ناجح** | تثبيت TLS، اقتران لمرة واحدة، إلغاء فوري، حظر القنوات الإدارية، **سباق بيع آخر قطعة من جهازين (`1` نجح / `1` `insufficient_stock` / المخزون النهائي `0`)**، **إسقاط الرد بعد الحفظ وإعادة المحاولة (`replayed: true` بفاتورة واحدة وحركة خزنة واحدة)**، تقييد الفرع، بث SSE |
| اختبارات واجهة الشبكة والتكاملات (`LanNetworkCard.test.tsx` + `IntegrationsPageSetup.test.tsx`) | **`6 / 6` ناجح** | تشغيل المضيف، توليد الكود، تأكيد الإلغاء، تحذير انقطاع الاتصال، وتوافق صفحة التكاملات |
| بوابة تغليف Windows (`windows-package.test.ts`) | **`15 / 15` ناجح** | التأكد من رفض الحزمة عند غياب `lan-cert.cjs` أو `lan-network.cjs` |
| حزمة Vitest الكاملة (`NODE_OPTIONS=--no-experimental-webstorage`) | **`165 / 165` ملف (`1,682 / 1,682` اختبار)** | `0` تراجع في أي وحدة قائمة |
| اختبار Electron E2E ثنائي الأجهزة (`lan-multi-terminal.spec.ts`) | **`1 / 1` ناجح (`21.6s`)** | تشغيل نسختين مستقلتين من Electron (`--user-data-dir` وقاعدتا SQLCipher معزولتان)، اقتران `PFLAN.` عبر TLS، تسجيل دخول عبر المضيف، شارة `نقطة بيع • متصل`، ثم إلغاء فوري يقطع الاتصال (`تم إلغاء الربط` + `terminal_revoked`) |
