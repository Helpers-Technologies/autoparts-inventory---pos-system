# دليل النشر على Hostinger Node.js (`try-partflow.dartecheg.com`)

## 1. إعداد التطبيق على Hostinger
1. من لوحة **Hostinger hPanel** → أنشئ Subdomain باسم `try-partflow.dartecheg.com` وفعّل SSL.
2. أنشئ قاعدة بيانات **MySQL** جديدة واحفظ: `MYSQL_HOST`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`.
3. ارفع مجلد `services/try-partflow-platform` (أو اربطه مباشرة بـ GitHub من فرع `feat/partflow-trial-and-funnel` مع Root Directory = `services/try-partflow-platform`).
4. في إعدادات Node.js على Hostinger:
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start` (أو `node server/index.js`)

## 2. متغيرات البيئة (Environment Variables)
انسخ المتغيرات من `.env.example`:
- `TRIAL_PRIVATE_KEY_B64`: ناتج تحويل ملف `.license/trial-private.pem` إلى Base64 (المفتاح العام المقابل موجود بالفعل في `electron/trial-public-key.cjs`).
- `GEMINI_API_KEY`: مفتاح Gemini API من Google AI Studio للشات بوت.
- `DOWNLOAD_EXE_URL`: رابط التحميل المباشر لملف `PartFlow-11.0.0-Setup.exe` الموقّع.
- `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_SESSION_SECRET`: بيانات دخول لوحة المبيعات على `https://try-partflow.dartecheg.com/admin`.
- `MYSQL_HOST` / `MYSQL_USER` / `MYSQL_PASSWORD` / `MYSQL_DATABASE`: بيانات MySQL (يتم إنشاء كل الجداول تلقائيًا عند أول تشغيل!).

## 3. قبل بناء `PartFlow-11.0.0-Setup.exe` (على جهازك)
1. شغّل `node scripts/fetch-support-tools.cjs` لتحميل النسخ الرسمية الموقّعة (`AnyDesk.exe`, `rustdesk.exe`, `TeamViewerQS.exe`) في `build/support/`.
2. شغّل `npm run dist:win` لإنتاج `release/PartFlow-11.0.0-Setup.exe` الموقّع بـ `sign-win.cjs`.
3. اختبر الملف على **VirusTotal** و **Windows Defender** قبل إطلاقه في الإعلانات، ثم ارفعه على رابط `DOWNLOAD_EXE_URL`.
