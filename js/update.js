/* update.js — إشعار التحديث: ملف نسخة على الريبو + فحص دوري، ومفيش reload لو فيه شغل مش محفوظ */
const UPD = { boot: (typeof CFG !== "undefined" && CFG.APP_BUILD) || "", remote: null, bar: null, timer: null, busy: false,
  notify: true, intervalMin: 7 };

/* تطبيق إعدادات إشعار التحديث (بترجع من إعدادات المالك) */
function applyUpdateSettings(st) {
  if (!st) return;
  UPD.notify = st.update_notify !== false;
  UPD.intervalMin = Math.max(1, Math.min(120, Number(st.update_interval_min || 7)));
  if (UPD.timer) { clearInterval(UPD.timer); UPD.timer = null; }
  if (UPD.notify) UPD.timer = setInterval(checkUpdate, UPD.intervalMin * 60 * 1000);
  if (!UPD.notify) hideUpdateBar();
}

function updateBuildLabel() {
  const el = document.getElementById("app-build");
  if (el) el.textContent = "نسخة " + (UPD.boot || "—");
}

/* فيه شغل مش محفوظ على الشاشة؟ */
function hasUnsavedWork() {
  try {
    if (typeof CART !== "undefined" && CART && Array.isArray(CART.lines) && CART.lines.length) return "سلة الكاشير فيها أصناف";
    if (typeof INV !== "undefined" && INV && Array.isArray(INV.lines) && INV.lines.length) return "فاتورة مفتوحة فيها أصناف";
    const editForm = document.querySelector("#inv-save") && document.querySelector("#inv-lines tr");
    if (editForm) return "فاتورة مفتوحة فيها أصناف";
  } catch (e) {}
  return null;
}

function hideUpdateBar() {
  if (UPD.bar && UPD.bar.parentNode) UPD.bar.parentNode.removeChild(UPD.bar);
  UPD.bar = null;
}

function showUpdateBar(build) {
  UPD.remote = build || UPD.remote || "new";
  if (UPD.bar) { paintUpdateBar(); return; }
  const bar = document.createElement("div");
  bar.id = "update-bar";
  bar.style.cssText = "position:fixed;inset-inline:12px;bottom:12px;z-index:9999;max-width:520px;margin:auto;" +
    "background:#0B3D2E;color:#fff;border-radius:14px;padding:12px 14px;display:flex;gap:10px;align-items:center;" +
    "box-shadow:0 10px 30px rgba(0,0,0,.25);font-size:13px;flex-wrap:wrap";
  document.body.appendChild(bar);
  UPD.bar = bar;
  paintUpdateBar();
}

function paintUpdateBar() {
  const bar = UPD.bar;
  if (!bar) return;
  const blocked = hasUnsavedWork();
  bar.innerHTML = `
    <span style="flex:1;min-width:180px">
      <b>فيه تحديث جديد للبرنامج</b>
      <span style="opacity:.85;display:block;font-size:11px;margin-top:2px">
        ${blocked ? "احفظ الأول وبعدين حدّث — " + esc(blocked) : "نسخة جديدة جاهزة للتثبيت"}
      </span>
    </span>
    <button class="btn btn-ghost btn-sm" id="upd-later" style="color:#fff;border-color:rgba(255,255,255,.4)">لاحقًا</button>
    <button class="btn btn-primary btn-sm" id="upd-now" ${blocked ? "disabled style=opacity:.55" : ""}>حدّث دلوقتي</button>`;
  const now = bar.querySelector("#upd-now");
  if (now) now.onclick = () => {
    const why = hasUnsavedWork();
    if (why) { toast("احفظ الأول وبعدين حدّث — " + why, "warn"); return; }
    doUpdate();
  };
  const later = bar.querySelector("#upd-later");
  if (later) later.onclick = () => {
    // تأجيل: الإشعار يفضل ظاهر بس مصغّر
    bar.innerHTML = `<span style="flex:1;cursor:pointer">فيه تحديث جاهز — اضغط للتفاصيل</span>`;
    bar.onclick = () => { bar.onclick = null; paintUpdateBar(); };
  };
}

function doUpdate() {
  const url = location.pathname + "?v=" + encodeURIComponent(UPD.remote || Date.now());
  location.replace(url);
}

async function checkUpdate(force) {
  if (UPD.busy) return;
  if (!navigator.onLine) return;
  if (!UPD.notify && !force) return;
  UPD.busy = true;
  try {
    const res = await fetch("version.json?_=" + Date.now(), { cache: "no-store" });
    if (!res.ok) return;
    const j = await res.json();
    if (j && j.build && UPD.boot && j.build !== UPD.boot) showUpdateBar(j.build);
    else if (j && j.build && !UPD.boot) UPD.boot = j.build;
  } catch (e) { /* أوفلاين أو الملف مش موجود */ }
  finally { UPD.busy = false; }
}

function initUpdateWatch() {
  updateBuildLabel();
  // إعدادات الإشعار من السيرفر (المالك بيتحكم فيها)
  if (typeof token === "function" && token()) {
    rpc("api_owner_settings_get", {}).then(r => { if (r && r.ok) applyUpdateSettings(r.settings); }).catch(() => {});
  }
  setTimeout(checkUpdate, 4000);
  UPD.timer = setInterval(checkUpdate, UPD.intervalMin * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); });
  window.addEventListener("online", () => setTimeout(checkUpdate, 1500));
  // service worker: لو فيه نسخة جديدة مستنية التفعيل
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (!reg) return;
      reg.update().catch(() => {});
      if (reg.waiting) showUpdateBar("sw");
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) showUpdateBar("sw"); });
      });
    }).catch(() => {});
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initUpdateWatch);
else initUpdateWatch();
