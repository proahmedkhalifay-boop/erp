/* update.js — إشعار التحديث: ملف نسخة على السيرفر + فحص دوري + تحديث بيتأكد إنه نجح فعلًا */
const UPD = {
  boot: (typeof CFG !== "undefined" && CFG.APP_BUILD) || "",
  remote: null, bar: null, timer: null, busy: false, notify: true, intervalMin: 7, updating: false
};

const UPD_KEYS = { target: "sm.upd.target", tries: "sm.upd.tries", dismiss: "sm.upd.dismiss" };
function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
function ssSet(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, String(v)); } catch (e) {} }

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

/* حقل بيتحسب «شغل مش محفوظ»؟ */
function isDirtyField(el) {
  if (!el || el.disabled || el.readOnly) return false;
  if (["hidden", "file", "button", "submit", "reset", "checkbox", "radio"].indexOf(el.type) !== -1) return false;
  if (el.closest && el.closest("#login-screen")) return false;      // فورم الدخول مش شغل مستخدم
  if (!el.getClientRects().length) return false;                    // مش ظاهر على الشاشة
  if (!el.dataset || el.dataset.orig === undefined) return false;
  return String(el.value) !== String(el.dataset.orig);
}

/* فيه شغل مش محفوظ على الشاشة؟ (بيتحسب من الحالة الحالية كل مرة، مش مرة واحدة) */
function hasUnsavedWork() {
  try {
    // وضع التدريب: البيانات وهمية في الذاكرة — مفيش حاجة تتفقد
    if (typeof trainOn === "function" && trainOn()) return null;
    const cartLines = (typeof CART !== "undefined" && CART && Array.isArray(CART.lines)) ? CART.lines.length : 0;
    if (cartLines > 0) return "سلة الكاشير فيها أصناف";
    const invLines = (typeof INV !== "undefined" && INV && Array.isArray(INV.lines)) ? INV.lines.length : 0;
    if (invLines > 0) return "فاتورة مفتوحة فيها أصناف";
    // أي نافذة مفتوحة (صنف/عميل/مورد/مصروف/مستخدم...) فيها بيانات متكتبة ومش متحفظة
    const modals = Array.from(document.querySelectorAll(".modal")).filter(m => m.getClientRects().length);
    for (const box of modals) {
      const dirty = Array.from(box.querySelectorAll("input, select, textarea")).filter(isDirtyField);
      if (dirty.length) {
        const head = box.querySelector("h3, h4");
        const label = head ? String(head.textContent || "").trim() : "";
        return "فيه بيانات متكتبة في نافذة مش متحفظة" + (label ? " — " + label : "");
      }
    }
    // أي حقل معلّم صراحةً إنه بيانات إدخال (مش بحث أو فلتر)
    const marked = Array.from(document.querySelectorAll("[data-dirty-track]")).filter(isDirtyField);
    if (marked.length) return "فيه بيانات متكتبة مش متحفظة";
  } catch (e) {}
  return null;
}

/* إعادة حساب حارس التحديث مع أي تغيير في الشغل — مش وقت الفحص بس */
let _updPoll = null;
function refreshUpdGuard() {
  if (!UPD.bar) return;
  const now = hasUnsavedWork();
  if (now === UPD._blocked) return;   // مفيش تغيير → منعيدش الرسم
  UPD._blocked = now;
  paintUpdateBar();
}
function startUpdGuardWatch() {
  if (_updPoll) return;
  _updPoll = setInterval(() => {
    if (!UPD.bar) { clearInterval(_updPoll); _updPoll = null; return; }
    refreshUpdGuard();
  }, 1200);
  // نسجّل القيمة الأصلية لأي حقل أول ما المستخدم يلمسه، عشان نعرف إذا اتغيّرت
  document.addEventListener("focusin", (e) => {
    const el = e.target;
    if (el && el.dataset && el.dataset.orig === undefined && "value" in el) el.dataset.orig = String(el.value);
  }, true);
  document.addEventListener("click", () => setTimeout(refreshUpdGuard, 120), true);
  document.addEventListener("input", () => setTimeout(refreshUpdGuard, 120), true);
  document.addEventListener("change", () => setTimeout(refreshUpdGuard, 120), true);
  document.addEventListener("keyup", () => setTimeout(refreshUpdGuard, 120), true);
}

function hideUpdateBar() {
  if (UPD.bar && UPD.bar.parentNode) UPD.bar.parentNode.removeChild(UPD.bar);
  UPD.bar = null;
  UPD._blocked = undefined;
  document.body.classList.remove("upd-bar-open");
  if (_updPoll) { clearInterval(_updPoll); _updPoll = null; }
}

/* شريط التحديث
   mode = "" عادي | "stale" التحديث اتحاول مرتين ولسه النسخة القديمة شغالة */
function showUpdateBar(build, force, mode) {
  UPD.remote = build || UPD.remote || "";
  if (!force && UPD.remote && ssGet(UPD_KEYS.dismiss) === UPD.remote) return; // المستخدم قال لاحقًا للنسخة دي
  UPD.mode = mode || "";
  if (UPD.bar) { paintUpdateBar(); return; }
  const bar = document.createElement("div");
  bar.id = "update-bar";
  bar.setAttribute("role", "status");
  bar.style.cssText = "position:fixed;inset-inline:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:9999;" +
    "max-width:560px;margin:0 auto;background:#0B3D2E;color:#fff;border-radius:14px;padding:11px 13px;" +
    "display:flex;gap:8px;align-items:center;flex-wrap:wrap;box-shadow:0 10px 30px rgba(0,0,0,.28);font-size:13px";
  document.body.appendChild(bar);
  document.body.classList.add("upd-bar-open");
  UPD.bar = bar;
  UPD._blocked = undefined;
  paintUpdateBar();
  startUpdGuardWatch();
}

function paintUpdateBar() {
  const bar = UPD.bar;
  if (!bar) return;
  const blocked = hasUnsavedWork();
  const stale = UPD.mode === "stale";
  const sub = stale
    ? "النسخة الجديدة لسه ما اشتغلتش — اضغط إعادة تحميل كاملة"
    : (blocked ? "احفظ الأول وبعدين حدّث — " + blocked : "نسخة جديدة جاهزة للتثبيت" + (UPD.remote ? " (" + UPD.remote + ")" : ""));
  bar.innerHTML = `
    <span style="flex:1;min-width:170px;line-height:1.45">
      <b>${stale ? "التحديث ما تمّش" : "فيه تحديث جديد للبرنامج"}</b>
      <span style="opacity:.85;display:block;font-size:11px;margin-top:2px">${esc(sub)}</span>
    </span>
    <button type="button" class="btn btn-sm" id="upd-later"
      style="background:transparent;color:#fff;border:1.5px solid rgba(255,255,255,.55);font-weight:700">لاحقًا</button>
    <button type="button" class="btn btn-primary btn-sm" id="upd-now" ${(blocked && !stale) ? "disabled" : ""}
      style="${(blocked && !stale) ? "opacity:.5;" : ""}">${stale ? "إعادة تحميل كاملة" : "حدّث دلوقتي"}</button>
    <button type="button" id="upd-close" title="إخفاء" aria-label="إخفاء"
      style="background:transparent;border:0;color:#fff;opacity:.7;font-size:16px;line-height:1;padding:4px 2px;cursor:pointer">✕</button>`;
  const now = bar.querySelector("#upd-now");
  if (now) now.onclick = () => {
    if (stale) { hardReload(UPD.remote, true); return; }
    const why = hasUnsavedWork();
    if (why) { toast("احفظ الأول وبعدين حدّث — " + why, "warn"); return; }
    doUpdate();
  };
  const later = bar.querySelector("#upd-later");
  if (later) later.onclick = () => {
    // تأجيل: الإشعار يفضل ظاهر بس مصغّر — والضغط عليه يرجّعه
    bar.innerHTML = `<span style="flex:1;cursor:pointer;font-weight:700" id="upd-mini">تحديث جاهز — اضغط للتفاصيل</span>
      <button type="button" id="upd-close" aria-label="إخفاء" style="background:transparent;border:0;color:#fff;opacity:.7;font-size:16px;cursor:pointer">✕</button>`;
    const mini = bar.querySelector("#upd-mini");
    if (mini) mini.onclick = () => paintUpdateBar();
    const x = bar.querySelector("#upd-close");
    if (x) x.onclick = () => { ssSet(UPD_KEYS.dismiss, UPD.remote || "x"); hideUpdateBar(); };
  };
  const close = bar.querySelector("#upd-close");
  if (close) close.onclick = () => { ssSet(UPD_KEYS.dismiss, UPD.remote || "x"); hideUpdateBar(); };
}

/* تحديث حقيقي: نفكّ الكاش والـSW، نحمّل برابط جديد، وبعد التحميل نتأكد إن النسخة اتغيّرت */
async function doUpdate() {
  if (UPD.updating) return;
  const target = UPD.remote || "";
  UPD.updating = true;
  const btn = UPD.bar && UPD.bar.querySelector("#upd-now");
  if (btn) { btn.disabled = true; btn.textContent = "بيحدّث…"; }
  ssSet(UPD_KEYS.target, target);
  ssSet(UPD_KEYS.tries, 0);
  ssSet(UPD_KEYS.dismiss, null);
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
        try { await reg.update(); } catch (e) {}
      }
    }
    if (window.caches && caches.keys) {
      const ks = await caches.keys();
      await Promise.all(ks.map(k => caches.delete(k)));
    }
  } catch (e) {}
  reloadTo(target, false);
}

function reloadTo(target, hard) {
  const u = new URL(location.href);
  if (target) u.searchParams.set("b", target);
  u.searchParams.set("u", String(Date.now()));
  if (hard) u.searchParams.set("fresh", "1");
  location.replace(u.toString());
}

/* إعادة تحميل كاملة: نشيل الـSW نفسه ونمسح كل الكاش */
async function hardReload(target, fromButton) {
  try {
    if (window.caches && caches.keys) {
      const ks = await caches.keys();
      await Promise.all(ks.map(k => caches.delete(k)));
    }
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister().catch(() => false)));
    }
  } catch (e) {}
  if (fromButton) ssSet(UPD_KEYS.tries, 0);
  reloadTo(target || UPD.remote || "", true);
}

/* بعد أي تحميل: لو كنا بنحاول نحدّث، نتأكد إن النسخة اللي شغالة هي الجديدة */
function verifyUpdate() {
  const target = ssGet(UPD_KEYS.target);
  if (!target) return;
  if (UPD.boot === target) {
    ssSet(UPD_KEYS.target, null);
    ssSet(UPD_KEYS.tries, null);
    UPD.remote = null;
    hideUpdateBar();
    toast("تم تحديث البرنامج للنسخة " + target + " ✅");
    return;
  }
  const tries = Number(ssGet(UPD_KEYS.tries) || 0);
  if (tries < 1) {
    ssSet(UPD_KEYS.tries, tries + 1);
    hardReload(target, false);   // محاولة تانية بمسح الكاش وفكّ الـSW
    return;
  }
  showUpdateBar(target, true, "stale");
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
    const remote = j && j.build ? String(j.build) : "";
    if (!remote) return;
    if (!UPD.boot) { UPD.boot = remote; updateBuildLabel(); return; }
    if (remote === UPD.boot) {          // إحنا على آخر نسخة → الشريط يختفي
      UPD.remote = null;
      ssSet(UPD_KEYS.target, null);
      ssSet(UPD_KEYS.tries, null);
      hideUpdateBar();
      return;
    }
    showUpdateBar(remote, !!force);
  } catch (e) { /* أوفلاين أو الملف مش موجود */ }
  finally { UPD.busy = false; }
}

function initUpdateWatch() {
  updateBuildLabel();
  verifyUpdate();
  // إعدادات الإشعار من السيرفر (المالك بيتحكم فيها)
  if (typeof token === "function" && token()) {
    rpc("api_owner_settings_get", {}).then(r => { if (r && r.ok) applyUpdateSettings(r.settings); }).catch(() => {});
  }
  setTimeout(checkUpdate, 4000);
  UPD.timer = setInterval(checkUpdate, UPD.intervalMin * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); });
  window.addEventListener("online", () => setTimeout(checkUpdate, 1500));
  // service worker: لو فيه نسخة جديدة مستنية التفعيل — نشوف نسخة السيرفر الأول
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (!reg) return;
      reg.update().catch(() => {});
      const onWaiting = () => { checkUpdate(true).then(() => { if (!UPD.bar) activateWaitingSW(); }); };
      if (reg.waiting) onWaiting();
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) onWaiting(); });
      });
    }).catch(() => {});
  }
}

/* نسخة SW جديدة مستنية من غير تغيير رقم النسخة: نفعّلها من غير ما نزعّج المستخدم */
async function activateWaitingSW() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg && reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
  } catch (e) {}
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initUpdateWatch);
else initUpdateWatch();
