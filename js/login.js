/* login.js — دخول المحل + الأدمن الأعلى */
let adminMode = false;

function setLoginError(msg) {
  const box = $("#login-error");
  if (!msg) { box.classList.add("hidden"); box.textContent = ""; return; }
  box.classList.remove("hidden"); box.textContent = msg;
}

function restoreSession() {
  if (S.session) return;
  try {
    const raw = sessionStorage.getItem("sm.session");
    if (raw) S.session = JSON.parse(raw);
  } catch (e) {}
}

function initLogin() {
  const bm = document.getElementById("brand-mark");
  if (bm) bm.innerHTML = "";
  const sm = document.getElementById("brand-mark-sm");
  if (sm) sm.innerHTML = `<img class="brand-img" src="img/icon-192.png" alt="">`;
  if (!apiReady()) {
    setLoginError("قاعدة البيانات لسه متربطتش (config.js). البيانات التجريبية هتشتغل بعد ربط مشروع Supabase.");
  }

  $("#toggle-pass").innerHTML = ic("eye");
  $("#toggle-pass").onclick = () => {
    const inp = $("#in-password");
    inp.type = inp.type === "password" ? "text" : "password";
  };

  $("#admin-mode").onclick = () => {
    adminMode = !adminMode;
    $("#admin-mode").textContent = adminMode ? "رجوع لدخول المحل" : "دخول الأدمن الأعلى";
    $("#in-store-code").closest(".field").classList.toggle("hidden", adminMode);
    $("#in-store-code").required = !adminMode;
    $("#in-warehouse").closest(".field").classList.toggle("hidden", adminMode);
    $("#store-preview").classList.add("hidden");
    $("#page-title").textContent = adminMode ? "دخول الأدمن الأعلى" : "دخول المحل";
    setLoginError("");
  };

  $("#in-store-code").addEventListener("blur", previewStore);

  $("#forgot-pass").onclick = () => openForgotPassword();

  $("#login-form").onsubmit = async (e) => {
    e.preventDefault();
    const btn = $("#login-submit");
    setLoginError("");
    btn.disabled = true; btn.textContent = "جارٍ الدخول…";
    try {
      const username = $("#in-username").value.trim();
      const password = $("#in-password").value;
      let res;
      if (adminMode) {
        res = await rpc("api_login_super", { p_username: username, p_password: password });
      } else {
        res = await rpc("api_login", {
          p_store_code: $("#in-store-code").value.trim(),
          p_username: username, p_password: password,
          p_device: (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "web",
          p_code: ($("#in-2fa") && $("#in-2fa").value.trim()) || null
        });
      }
      if (res && !res.ok && res.error === "need_2fa") {
        $("#f-2fa").classList.remove("hidden");
        setLoginError(res.message || "اكتب كود التحقق");
        $("#in-2fa").focus();
        return;
      }
      if (!res || !res.ok) { setLoginError((res && res.message) || "تعذر الدخول"); return; }
      await finishLogin(res);
    } catch (err) {
      setLoginError(err.message || "تعذر الاتصال بالسيرفر — اتأكد من النت");
    } finally {
      btn.disabled = false; btn.textContent = "دخول";
    }
  };
}

async function previewStore() {
  const code = $("#in-store-code").value.trim();
  const box = $("#store-preview");
  if (!code || !apiReady()) { box.classList.add("hidden"); return; }
  // البحث عبر دالة الدخول غير ممكن قبل كلمة السر، فنعرض الكود كما هو
  box.classList.remove("hidden");
  box.innerHTML = `هتدخل بكود المحل <b>${esc(code)}</b> — اكتب اسم المستخدم وكلمة السر اللي الإدارة بعتتهم لك.`;
  // نجيب هوية المحل لو متاحة من غير تسجيل دخول
  try {
    const info = await rpc("api_store_public", { p_code: code });
    if (info && info.ok) {
      const st = info.settings || {};
      const name = st.display_name || info.name || code;
      if (st.brand_color) document.documentElement.style.setProperty("--green-800", st.brand_color);
      box.innerHTML = `<div style="display:flex;align-items:center;gap:10px">
          ${st.logo_url ? `<img src="${esc(st.logo_url)}" alt="" style="width:42px;height:42px;object-fit:contain;border-radius:10px;background:#fff">` : ""}
          <div><b>${esc(name)}</b><div class="muted" style="font-size:12px">كود المحل ${esc(code)}${st.login_note ? " — " + esc(st.login_note) : ""}</div></div>
        </div>`;
      document.title = name + " — دخول";
    }
  } catch (e) { /* تجاهل: الكود مش موجود أو النت قطع */ }
}

async function finishLogin(res) {
  S.session = { token: res.token, user: res.user, store: res.store, warehouses: res.warehouses || [] };
  const remember = !document.getElementById("remember-me") || document.getElementById("remember-me").checked;
  LS.set("sm.remember", remember);
  if (remember) { LS.set("sm.session", S.session); try { sessionStorage.removeItem("sm.session"); } catch (e) {} }
  else { LS.del("sm.session"); try { sessionStorage.setItem("sm.session", JSON.stringify(S.session)); } catch (e) {} }

  if (!adminMode && (res.warehouses || []).length) {
    const saved = LS.get("sm.warehouse", null);
    const list = res.warehouses;
    if (list.length === 1) S.warehouseId = list[0].id;
    else if (saved && list.some(w => w.id === saved)) S.warehouseId = saved;
    else {
      S.warehouseId = await pickWarehouse(list);
    }
    LS.set("sm.warehouse", S.warehouseId);
    rpc("api_set_warehouse", { p_warehouse_id: S.warehouseId }).catch(() => {});
  }
  $("#in-password").value = "";
  await bootApp();
}

function pickWarehouse(list) {
  return new Promise((resolve) => {
    const m = modal({
      title: "اختر المخزن",
      body: `<p class="muted">الشغل هيتسجل على المخزن اللي تختاره، وتقدر تغيّره من فوق في أي وقت.</p>
        <div class="grid2">${list.map(w => `<button class="btn btn-ghost" data-wh="${esc(w.id)}" style="justify-content:flex-start">
          <b>${esc(w.name)}</b></button>`).join("")}</div>`
    });
    m.body.querySelectorAll("[data-wh]").forEach(b => b.onclick = () => { m.close(); resolve(b.dataset.wh); });
  });
}

async function logout() {
  // تنبيه لو فيه عمليات لسه ما اترحلتش — الخروج بيمسح بيانات الجهاز
  const pending = (typeof outbox === "function" ? outbox().length : 0) + (typeof failedOps === "function" ? failedOps().length : 0);
  if (pending && typeof confirmBox === "function") {
    const ok = await confirmBox("فيه " + pending + " عملية لسه ما اترحلتش. الخروج هيمسح بيانات الجهاز المحفوظة. تكمل؟", "خروج ومسح");
    if (!ok) return;
  }
  try { await rpc("api_logout", {}); } catch (e) {}
  adminMode = false;
  const codeField = $("#in-store-code");
  if (codeField) { codeField.closest(".field").classList.remove("hidden"); codeField.required = true; }
  const ab = $("#admin-mode"); if (ab) ab.textContent = "دخول الأدمن الأعلى";
  S.session = null; S.cache = {};
  // مسح كل بيانات الجلسة من الجهاز (جهاز مشترك): الكاش، الطابور، التعليق، شاشة العميل
  try {
    Object.keys(localStorage).filter(k => k.indexOf("sm.cache.") === 0 || ["sm.outbox", "sm.outbox.failed", "sm.holds", "sm.display", "sm.warehouse", "sm.store_id", "sm.prefillInvoice", "sm.prefillOrder", "sm.conflict", "sm.session"].includes(k))
      .forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem("sm.session");
  } catch (e) {}
  $("#app").classList.add("hidden");
  $("#login-screen").classList.remove("hidden");
  $("#login-form").reset();
}

/* نسيت كلمة السر: كود استعادة */
function openForgotPassword() {
  const adminModeNow = $("#in-store-code").closest(".field").classList.contains("hidden");
  const m = modal({
    title: "استعادة كلمة السر",
    body: `<p class="muted" style="margin-bottom:10px">اكتب الكود اللي طلعته من الإعدادات ← حسابي ← «توليد كود استعادة»، وكلمة سر جديدة.</p>
      ${adminModeNow ? "" : `<label class="field"><span>كود المحل</span><input id="fp-store" value="${esc($("#in-store-code").value || "")}" dir="ltr"></label>`}
      <label class="field"><span>اسم المستخدم</span><input id="fp-user" value="${esc($("#in-username").value || "")}" dir="ltr"></label>
      <label class="field"><span>كود الاستعادة</span><input id="fp-code" inputmode="numeric" maxlength="6" dir="ltr" placeholder="123456"></label>
      <label class="field"><span>كلمة السر الجديدة</span>
        <div class="pass-row"><input id="fp-new" type="password" autocomplete="new-password">
          <button type="button" class="icon-btn" id="fp-eye">${ic("eye")}</button></div></label>
      <div id="fp-msg"></div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="fp-go">تعيين كلمة السر</button>`
  });
  m.body.querySelector("#fp-eye").onclick = () => {
    const i = m.body.querySelector("#fp-new");
    i.type = i.type === "password" ? "text" : "password";
  };
  m.foot.querySelector("#fp-go").onclick = async () => {
    const msg = m.body.querySelector("#fp-msg");
    try {
      const r = await rpc("api_recovery_use", {
        p_store_code: adminModeNow ? "" : (m.body.querySelector("#fp-store") || {}).value || "",
        p_username: m.body.querySelector("#fp-user").value.trim(),
        p_code: m.body.querySelector("#fp-code").value.trim(),
        p_new_password: m.body.querySelector("#fp-new").value
      });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التعيين");
      msg.innerHTML = `<div class="alert alert-green">تم تعيين كلمة السر ✅ — ادخل بيها دلوقتي.</div>`;
      setTimeout(() => { m.close(); $("#in-password").focus(); }, 1200);
    } catch (e) { msg.innerHTML = `<div class="alert alert-red">${esc(e.message)}</div>`; }
  };
}
