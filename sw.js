const CACHE = "sm-erp-20270101audit101";
const ASSETS = [
  "./", "./index.html", "./customer.html", "./css/app.css", "./manifest.json", "./icon.svg",
  "./img/logo-icon.png", "./img/logo-lockup.png", "./img/logo-lockup-black.png", "./img/logo-mark-black.png", "./img/icon-192.png", "./img/icon-512.png", "./img/icon-180.png", "./img/favicon.ico", "./js/config.js", "./js/core.js", "./js/login.js", "./js/entities.js", "./js/crud.js",
  "./js/items-io.js", "./js/items.js", "./js/pos.js", "./js/invoices.js", "./js/documents.js",
  "./js/lowstock.js", "./js/reports.js", "./js/money.js", "./js/ops.js", "./js/admin.js",
  "./js/prices.js", "./js/po.js", "./js/transfers.js", "./js/expiry.js", "./js/audit.js",
  "./js/labels.js", "./js/salesdocs.js", "./js/alerts.js", "./js/icons.js", "./js/print.js",
  "./js/docprint.js", "./js/dues.js", "./js/serials.js", "./js/cheques.js", "./js/hr.js",
  "./js/vendor/qrcode.js", "./js/app.js"
];
self.addEventListener("install", e => {
  // إضافة فردية متسامحة: ملف واحد ناقص مكانش بيفشل تثبيت الـSW كله
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(ASSETS.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // API: شبكة فقط
  // ملف النسخة لازم يتقرأ من الشبكة دايمًا — لو اتخزن في الكاش مش هنعرف نكتشف التحديث
  if (url.pathname.endsWith("version.json")) { e.respondWith(fetch(e.request).catch(() => new Response("{}", { headers: { "content-type": "application/json" } }))); return; }
  e.respondWith(
    fetch(e.request).then(res => {
      // نخزن بس الردود الناجحة — كانت بتخزن 404/500 فوق النسخة الشغالة
      if (res && res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match("./index.html")))
  );
});

self.addEventListener("message", e => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});
