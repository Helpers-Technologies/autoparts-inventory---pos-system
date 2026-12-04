# PR-13 — المرشح الجامع لمثبّت Windows لنسخة `10.5.8-rc.23` (الموجة 1 + الموجة 2 + الشبكة المحلية LAN + المطابقة التدريجية من سهل)

- **الفرع:** `chore/partflow-rc23-unified-candidate` (مبني على `origin/repair/production-hardening-2026-09` @ `cae71a4` بعد دمج **PR #4** و**PR #6**).
- **شجرة البناء المعزولة:** `E:\PartFlow-rc23-build` (مع مجلد `node_modules` حقيقي كامل ومفتاح التحقق المعتمد لـ `rc.16`).

## 1. ما الذي يجمعه هذا الإصدار (`10.5.8-rc.23`)؟
1. **كامل ميزات وإصلاحات `10.5.8-rc.21` (الموجة 1 + الموجة 2 + توافق `rc.16` و`Argon2`).**
2. **الشبكة المحلية وتعدد نقاط البيع (`PR #4` / `ADR 001` — مكتمل ومُقوّى):**
   - استضافة قاعدة `SQLCipher` على جهاز المضيف عبر `TLS 1.2/1.3` بشهادة `X.509 v3` مدمجة وتثبيت بصمة `SHA-256`.
   - اقتران لمرة واحدة (`PFLAN.`) مع تقييد الفرع، إلغاء فوري مع قطع SSE، بث التحديثات اللحظي، استعادة المضيف المشفّرة، وتقويات المراجعة (`94fabca`..`b2f8fce`).
3. **المطابقة التدريجية للأصناف والعملاء من سهل (`PR #6` / `PR-12`):**
   - سحب `READ ONLY` لجدولي الأصناف والحسابات ووحدات الأصناف فقط (`LIMIT 50001`) مع عرض جدول الفروقات (جديد / مطابق / مختلف / متعارض) قبل أي كتابة.
   - اعتماد الإضافات السليمة فقط في معاملة واحدة مع نسخة احتياطية مشفّرة `before-import-*` وإيصال ثابت يمنع التكرار عند إعادة المحاولة.

## 2. هوية الحزمة الموقّعة وبصمات `SHA-256`

| الملف | الحجم (بايت) | `SHA-256` | حالة التوقيع والختم |
|---|---:|---|---|
| `release\PartFlow-10.5.8-rc.23-Setup.exe` | `135,215,344` | `0052dc375c6c592dc2dfd4af30c64e347aca6377542bfad9ee399ca2a759ad2d` | `Valid` (`E950B2D3C22831B0EDE52E0F69D7C0C422BCBE02` + `DigiCert SHA256 RSA4096 Timestamp Responder 2026 1`) |
| `release\win-unpacked\PartFlow.exe` | `250,425,152` | `565ddadf54959a7b3630ed3ed2ae615014250420b69222c6cbb1e517fb2b0068` | `Valid` (نفس الشهادة + ختم DigiCert) |
| `release\win-unpacked\resources\app.asar` | `73,843,216` | `a8e4b4ff8ea50e89d0c1e4ce4b10a6011e7d672733f923c72925e511c6ca838d` | يطابق `asar-integrity.sha256` بنسبة 100% |
| `release\win-unpacked\resources\asar-integrity.sha256` | `65` | `fa9e91e3a97cd5eba247bc878687b9c8ba610608a3f58dcac408f44b84d92f8a` | — |

## 3. نتائج التحقق على الحزمة المعبّأة
- **تدقيق محتويات `app.asar`:** `13 / 13` ملفًا حرجًا موجودة ومتطابقة (`package.json` = `10.5.8-rc.23`, `electron/lan-cert.cjs`, `electron/lan-network.cjs`, `electron/sahl-catalog-reconciliation.cjs`, `electron/sahl-mysql.cjs`, `electron/sahl-staging.cjs`, `electron/einvoicing/ipc.cjs`, `argon2`, `@phc/format`, `mysql2`).
- **بصمة مفتاح الترخيص المدمج:** `d91dd95095f3e3625867e753b2d9c17e1d103b7206f025bb2527c4f14baceee5` (مطابقة لخط أساس `rc.16` بنسبة 100%).
- **اختبارات القبول على الحزمة المعبّأة (`PARTFLOW_AUDIT_ASAR=...app.asar`):** **`4 / 4` ناجحة (`1.4m`)**:
  1. `SAHL catalog reconciliation previews safely and applies the same additions only once` (`21.7s`).
  2. `direct SAHL migration confirms warehouse merging and saves the full reconciled balance` (`18.6s`).
  3. `encrypted synthetic backup restores the opening ledger after restart` (`36.6s`).
  4. `Sahl pilot prevents two concurrent sales of the last available stock` (`7.7s`).
