# Windows Release Candidate `10.5.8-rc.24`

- **الفرع الأساسي المدمج:** `repair/production-hardening-2026-09` @ `1d56989` (يتضمن **PR #8 / PR-14** و**PR #9 / PR-15**).
- **الحزمة:** `PartFlow-10.5.8-rc.24-Setup.exe`
- **الحجم:** `135,224,040` بايت (~128.96 ميجابايت)
- **بصمة SHA-256:** `B9892AC7060BE3088E325A7D8EADA16C55700285145876D005E589706EE31B37`
- **التوقيع الرقمي (Authenticode):** `Valid` (`CN=Helpers Technologies Self-Signed Code Signing`, thumbprint `E950B2D3C22831B0EDE52E0F69D7C0C422BCBE02`)
- **الختم الزمني:** `DigiCert SHA256 RSA4096 Timestamp Responder 2026 1`
- **سلامة ASAR (`asar-integrity.sha256`):** `842c7e8b5768...` (تضم `electron/installments-cheques.cjs` و`electron/sahl-catalog-reconciliation.cjs` مع الحفاظ الكامل على مفتاح تحقق التراخيص الأساسي `rc.16`).

## أبرز التحديثات المضمّنة في `10.5.8-rc.24`
1. **PR-14 (#8):** استكمال المطابقة التراكمية مع سهل لتشمل **الموردين** + اعتماد تحديثات الفروقات المحدّدة صراحةً (`selectedUpdateKeys`) بنسخة احتياطية ذرية `before-import-*` وإيصالات غير مكرّرة.
2. **PR-15 (#9 — ADR 002):** جدولة الأقساط وحافظة الشيكات الذرية بـ `BigInt` (`decimal-money.cjs`)، تخصيص FIFO تلقائي، تخفيض الأقساط عند المرتجع من الأبعد موعدًا، إيداع/تسوية/ارتداد الشيكات وعكس الأرصدة بالكامل، وحظر الكتابة الخام من الواجهة.
