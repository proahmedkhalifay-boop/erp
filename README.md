# El yaqeen ERP system

نظام إدارة سوبر ماركت (ERP) متعدد المحلات.

نظام متعدد المحلات لإدارة سوبر ماركت: أصناف وباركودات (ثابت + ميزان)، مخازن، عملاء وموردين،
ثم مبيعات ومشتريات ومرتجعات وجرد وحسابات وتقارير.

- الواجهة: HTML/CSS/JS بدون build، عربي RTL، أرقام غربية، PWA (تشتغل من المتصفح وتتثبت).
- قاعدة البيانات: Supabase (Postgres + RLS على store_id).
- أوفلاين: كاش محلي + طابور كتابة يتزامن لما النت يرجع.

## التشغيل
1. أنشئ مشروع Supabase.
2. نفّذ ملفات `db/` بالترتيب في SQL Editor: 01_schema → 02_rls → 03_functions → 04_seed → 05_operations.
3. حط `SUPABASE_URL` و`SUPABASE_ANON_KEY` في `js/config.js`.
4. افتح `index.html`.

## حسابات تجريبية
- أدمن أعلى: `admin` / `admin1234` (زر «دخول الأدمن الأعلى»)
- محل SM001: `manager` / `manager1234`، `cashier` / `cashier1234`، `stock` / `stock1234`
- محل SM002: `manager` / `manager1234`
