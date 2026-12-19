# النشر على Cloudflare Pages

المشروع static بالكامل (HTML/CSS/JS) والبيانات على Supabase — مفيش كود سيرفر، ومفيش خطوة build.

## الخطوات (مرة واحدة)
1. حساب Cloudflare مجاني → Workers & Pages → Create → Pages → **Upload assets** (أو Direct Upload).
2. اسم المشروع: `erp` → هيبقى اللينك `https://erp.pages.dev` (أو الدومين اللي يختاره).
3. الرفع من الجهاز:
   ```bash
   npx wrangler pages deploy . --project-name erp
   ```
   أول مرة هيفتح المتصفح لتسجيل الدخول وياخد توكن تلقائيًا.
4. كل تحديث بعد كده: نفس الأمر، أو ربط الريبو (Git integration) وخليه ينشر تلقائي على كل push.

## ملاحظات مهمة
- الاستخدام التجاري مسموح على Cloudflare Pages (بخلاف GitHub Pages).
- التطبيق بيستخدم hash routing (`#/pos`, `#/reports`)، فمش محتاج redirects ولا `_redirects`.
- `_headers` مرفق: بيمنع كاش الـ HTML عشان أي تحديث يظهر فورًا، وبيحط هيدرات أمان أساسية.
- لو اتغيّر دومين Supabase أو المفتاح: عدّل `js/config.js` بس.
- Supabase (Frankfurt) بعيد عن مصر بحوالي 60–80ms للطلب؛ لو بقى في بطء مع الوقت، أنسب حل هو Supabase في نفس المنطقة أو ترقية الخطة.
