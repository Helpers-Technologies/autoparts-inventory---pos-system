# PR-15 — جدولة الأقساط وتتبع الشيكات الذرية (ADR 002)

- **الفرع:** `feat/installments-and-cheques` (مبني على `feat/sahl-reconciliation-updates` / `PR-14`).
- **المرجع المعماري:** [`docs/adr/002-installments-and-cheques.md`](../adr/002-installments-and-cheques.md).

## 1. ما الذي أُنجز؟
1. **الوحدة النقية للأقساط والشيكات (`electron/installments-cheques.cjs`):**
   - تقسيم متساوٍ دقيق بـ `BigInt` (`decimal-money.cjs`) بحيث يطابق مجموع الأقساط المتبقي من الفاتورة بالقرش (`100 / 3 = 33.33 + 33.33 + 33.34`).
   - تخصيص تلقائي للدفعات الجزئية بالأقدم استحقاقًا أولًا (**FIFO**)، مع منع التكرار على مستوى `paymentOperationId` ودعم دفعتين على قسط واحد ودفعة واحدة تغطي عدة أقساط.
   - تخفيض تلقائي للأقساط المفتوحة من الأبعد موعدًا عند تسجيل مرتجع مبيعات مع حفظ سجل `adjustments`.
   - دورة كاملة للشيكات الواردة والصادرة (`received` / `issued` → `deposited` → `cleared` → `bounced` أو `cancelled`) مع سجل `history` كامل وإغلاق الحالات النهائية، وجدول SQLite لثبات الإعادة (`installment_cheque_operations`).
2. **التكامل الذري في `electron/main.cjs` و`electron/lan-network.cjs`:**
   - ربط `payments:record` بتخصيص الأقساط في نفس معاملة `IMMEDIATE`.
   - ربط `storage:set-batch` (`salesReturns`) بتخفيض الأقساط في نفس معاملة `IMMEDIATE`.
   - حظر الكتابة الخام من الـ renderer على `installmentSchedules` و`cheques` في `electron/storage-mutation-policy.cjs`.
   - تسجيل 8 قنوات IPC ذرية وإضافتها إلى `LAN_ALLOWED_CHANNELS` و`LAN_MUTATING_CHANNELS` وتضمين `electron/installments-cheques.cjs` في بوابة تغليف Windows (`electron-builder-after-pack.cjs`).
3. **الواجهة العربية RTL (`src/features/installments/InstallmentsTab.tsx`, `ChequesTab.tsx`, `DuesPage.tsx`):**
   - تبويبان مخصّصان في صفحة «المستحقات»: **جدول الأقساط** و**حافظة الشيكات** مع مؤشرات KPI وأزرار إنشاء وتحصيل وإيداع وتسوية وارتداد مع حوارات تأكيد واضحة.

## 2. بوابات القبول المُتحقَّق منها (ADR 002)
- `npm run build` (`tsc -b && vite build`): نجاح كامل بـ `0` أخطاء.
- `npm run typecheck:tests` + `eslint` على الملفات المعدّلة: نجاح كامل بـ `0` أخطاء.
- `tests/unit/electron/installments-cheques.test.ts`: **4/4** اختبارات وحدة (تقسيم عشري دقيق، دفعتان على قسط واحد، دفعة تغطي قسطين، مرتجع بعد تحصيل جزئي، تسوية شيك ثم ارتداده وعكس التخصيص، وثبات الإعادة في SQLite).
- `tests/e2e/flows/installments-and-cheques.spec.ts`: **1/1** اختبار Electron E2E كامل على SQLCipher حقيقي (`12.8s`) لدورة الأقساط، FIFO، إيداع وتسوية الشيك وإعادة المحاولة (`replayed: true`)، ثم الارتداد وعكس الأرصدة والتخصيصات.
- الحزمة الكاملة `npm test`: **167/167** ملف اختبار (**1,692/1,692** اختبار ناجح، صفر تراجعات).
