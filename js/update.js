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

/* فيه شغل مش محفوظ على الشاشة؟ (بيتحسب من الحالة الحالية كل مرة، مش مرة واحدة) */
function hasUnsavedWork() {
  try {
    // وضع التدريب: البيانات وهمية في الذاكرة — مفيش حاجة تتفقد
    if (typeof trainOn === "function" && trainOn()) return null;
    const cartLines = (typeof CART !== "undefined" && CART && Array.isArray(CART.lines)) ? CART.lines.length : 0;
    if (cartLines > 0) return "سلة الكاشير فيها أصناف";
    const invLines = (typeof INV !== "undefined" && INV && Array.isArray(INV.lines)) ? INV.lines.length : 0;
    if (invLines > 0) return "فاتورة مفتوحة فيها أصناف";
    // احتياطي: صفوف جدول الفاتورة اللي عليها صنف فعلًا (مش صف العناوين)
    const rows = document.querySelectorAll("#inv-lines tr[data-row], #inv-lines tr[data-item-id]");
    if (rows.length > 0) return "فاتورة مفتوحة فيها أصناف";
    // أي فورم تاني (نافذة صنف/عميل/مورد/مصروف/مستخدم...) فيه بيانات متكتبة ومش متحفظة
    const dirty = [...document.querySelectorAll(".modal input, .modal select, .modal textarea, form input, form select, form textarea")]
      .filter(el => el && !el.disabled && !el.readOnly && el.type !== "hidden" && el.type !== "file"
        && el.dataset && el.dataset.orig !== undefined && String(el.value) !== String(el.dataset.orig));
    if (dirty.length > 0) {
      const label = dirty[0].closest(".modal") ? (dirty[0].closest(".modal").querySelector("h3") || {}).textContent : "";
      return "فيه بيانات متكتبة في فورم مش متحفظة" + (label ? " — " + label : "");
    }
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
  }, 1000);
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
  if (_updPoll) { clearInterval(_updPoll); _updPoll = null; }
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
  UPD._blocked = undefined;
  paintUpdateBar();
  startUpdGuardWatch();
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
