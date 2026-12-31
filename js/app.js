/* app.js — التشغيل، التنقل، لوحة التحكم، الإعدادات */
const NAV = [
  { group: "الرئيسية" },
  { id: "dashboard", label: "لوحة التحكم", icon: "home" },
  { group: "البيع والشراء" },
  { id: "pos", label: "الكاشير", icon: "cart", roles: ["super_admin","store_manager","cashier"] },
  { id: "pricecheck", label: "فحص سعر", icon: "search", roles: ["super_admin","store_manager","cashier","warehouse"] },
  { id: "purchases", label: "فاتورة مشتريات", icon: "truck", roles: ["super_admin","store_manager","warehouse"] },
  { id: "sales-invoice", label: "فاتورة مبيعات", icon: "receipt", roles: ["super_admin","store_manager","cashier"] },
  { id: "purchase-orders", label: "أوامر الشراء", icon: "truck", roles: ["super_admin","store_manager","warehouse"] },
  { id: "salesdocs", label: "عروض وأوامر بيع", icon: "receipt", roles: ["super_admin","store_manager","cashier"] },
  { id: "return-sale", label: "مرتجع بيع", icon: "receipt", roles: ["super_admin","store_manager","cashier"] },
  { id: "return-purchase", label: "مرتجع شراء", icon: "receipt", roles: ["super_admin","store_manager","warehouse"] },
  { group: "المخزون" },
  { id: "items", label: "الأصناف", icon: "box" },
  { id: "stocktake", label: "الجرد", icon: "chart", roles: ["super_admin","store_manager","warehouse"] },
  { id: "availability", label: "المتاح والمحجوز", icon: "box", roles: ["super_admin","store_manager","warehouse","cashier"] },
  { id: "documents", label: "المستندات", icon: "folder", roles: ["super_admin","store_manager","accountant","cashier"] },
  { id: "lowstock", label: "النواقص وطلب الشراء", icon: "alert", roles: ["super_admin","store_manager","warehouse","cashier"] },
  { id: "expiry", label: "الصلاحيات والباتشات", icon: "alert", roles: ["super_admin","store_manager","warehouse"] },
  { id: "reorder", label: "اقتراح إعادة طلب", icon: "truck", roles: ["super_admin","store_manager","warehouse"] },
  { id: "transfers", label: "التحويلات والتسويات", icon: "chart", roles: ["super_admin","store_manager","warehouse"] },
  { id: "labels", label: "طباعة ملصقات", icon: "box", roles: ["super_admin","store_manager","warehouse"] },
  { id: "promotions", label: "العروض", icon: "card", roles: ["super_admin","store_manager"] },
  { id: "prices", label: "قوائم الأسعار", icon: "card", roles: ["super_admin","store_manager"] },
  { id: "warehouses", label: "المخازن", icon: "store", roles: ["super_admin","store_manager"] },
  { id: "categories", label: "الأقسام", icon: "folder", roles: ["super_admin","store_manager","warehouse"] },
  { id: "units", label: "الوحدات", icon: "scale", roles: ["super_admin","store_manager"] },
  { group: "الحسابات والتقارير" },
  { id: "accounts", label: "الحسابات والسندات", icon: "wallet", roles: ["super_admin","store_manager","cashier","accountant"] },
  { id: "bank", label: "تسوية بنكية", icon: "card", roles: ["super_admin","store_manager","accountant"] },
  { id: "recurring", label: "مصروفات متكررة", icon: "wallet", roles: ["super_admin","store_manager","accountant"] },
  { id: "cost-centers", label: "مراكز التكلفة", icon: "wallet", roles: ["super_admin","store_manager","accountant"] },
  { id: "cash", label: "الخزينة والمصروفات", icon: "wallet", roles: ["super_admin","store_manager","accountant"] },
  { id: "expenses", label: "سجل المصروفات", icon: "wallet", roles: ["super_admin","store_manager","accountant","cashier"] },
  { id: "ledger", label: "المحاسبة (قيود مزدوجة)", icon: "wallet", roles: ["super_admin","store_manager","accountant"] },
  { id: "dues", label: "المستحقات والمتأخرات", icon: "card", roles: ["super_admin","store_manager","accountant","cashier"] },
  { id: "cheques", label: "الشيكات", icon: "card", roles: ["super_admin","store_manager","accountant"] },
  { id: "serials", label: "الأرقام التسلسلية", icon: "box", roles: ["super_admin","store_manager","warehouse"] },
  { id: "assets", label: "الأصول والإهلاك", icon: "buildings", roles: ["super_admin","store_manager","accountant"] },
  { id: "hr", label: "الموظفين والمرتبات", icon: "users", roles: ["super_admin","store_manager","accountant"] },
  { id: "reports", label: "التقارير", icon: "chart", roles: ["super_admin","store_manager","accountant"] },
  { id: "alerts", label: "إشعارات الاستحقاقات", icon: "alert", roles: ["super_admin","store_manager","accountant","cashier"] },
  { id: "periods", label: "الفترات المالية", icon: "card", roles: ["super_admin","store_manager","accountant"] },
  { group: "البيانات" },
  { id: "customers", label: "العملاء", icon: "users", roles: ["super_admin","store_manager","cashier","accountant"] },
  { id: "suppliers", label: "الموردين", icon: "truck", roles: ["super_admin","store_manager","warehouse"] },
  { group: "الإدارة" },
  { id: "users", label: "المستخدمين", icon: "user", roles: ["super_admin", "store_manager"] },
  { id: "audit", label: "سجل التعديلات", icon: "folder", roles: ["super_admin","store_manager"] },
  { id: "settings", label: "الإعدادات", icon: "settings", roles: ["super_admin", "store_manager"] },
  { id: "admin-stores", label: "المحلات", icon: "buildings", roles: ["super_admin"] },
  { id: "admin-overview", label: "تقرير مجمّع", icon: "chart", roles: ["super_admin"] },
  { id: "admin-plans", label: "الباقات", icon: "card", roles: ["super_admin"] },
  { id: "owner-settings", label: "إعدادات المالك", icon: "settings", roles: ["super_admin"] }
];


/* ---------- سياق المحل للأدمن الأعلى ---------- */
function isSuperAdmin() {
  return !!(S.session && S.session.user && S.session.user.role === "super_admin");
}

/* ===== إعدادات المالك (أدمن أعلى فقط) ===== */
async function renderOwnerSettings(page) {
  if (!isSuperAdmin()) {
    page.innerHTML = `<div class="panel"><div class="panel-body" style="padding:40px;text-align:center">
      <h3>غير مسموح</h3><p class="muted">الشاشة دي للمالك الأعلى بس.</p></div></div>`;
    return;
  }
  let st = {};
  try { const r = await rpc("api_owner_settings_get", {}); if (r && r.ok) st = r.settings || {}; } catch (e) { toast(errMsg(e, "تعذر تحميل الإعدادات"), "err"); }
  const notifyOn = st.update_notify !== false;
  const mins = Number(st.update_interval_min || 7);
  page.innerHTML = `<div class="panel">
    <div class="panel-head"><h3>${ic("settings")} إعدادات المالك</h3><div class="spacer"></div>
      <span class="badge badge-gray">نسخة ${esc((typeof CFG !== "undefined" && CFG.APP_BUILD) || "—")}</span></div>
    <div class="panel-body" style="display:flex;flex-direction:column;gap:16px">
      <div class="panel" style="margin:0"><div class="panel-body">
        <h4 style="margin:0 0 6px">وضع التدريب</h4>
        <p class="muted" style="margin:0 0 10px">بيانات وهمية في الذاكرة بس للشرح — مش بتتكتب في قاعدة البيانات.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ${trainOn() ? "btn-primary" : "btn-ghost"}" id="os-train">${trainOn() ? "وضع التدريب: مفعّل — اقفله" : "تشغيل وضع التدريب"}</button>
          <button class="btn btn-ghost" id="os-train-reset" ${trainOn() ? "" : "disabled style=opacity:.5"}>تصفير بيانات التدريب</button>
        </div>
        <p class="muted" style="margin:8px 0 0;font-size:12px;line-height:1.7">التصفير بيرجّع <b>البيانات الوهمية</b> لأصلها: الأصناف والمخزون، المبيعات، المشتريات، المرتجعات، الحركات المالية، العملاء والموردين، والوردية — ويفضّي السلة والفاتورة المفتوحة. <b>مفيش أي حاجة بتتكتب أو بتتمسح في قاعدة البيانات</b>.</p>
      </div></div>
      <div class="panel" style="margin:0"><div class="panel-body">
        <h4 style="margin:0 0 6px">نسخة البرنامج</h4>
        <p class="muted" style="margin:0 0 10px">النسخة الحالية: <b id="os-build">${esc((typeof CFG !== "undefined" && CFG.APP_BUILD) || "—")}</b></p>
        <button class="btn btn-ghost" id="os-check">تحقق من وجود تحديث</button>
        <span class="muted" id="os-check-out" style="margin-inline-start:8px"></span>
      </div></div>
      <div class="panel" style="margin:0"><div class="panel-body">
        <h4 style="margin:0 0 6px">إشعار التحديث</h4>
        <label class="field" style="max-width:320px"><span>إشعار التحديث</span>
          <select id="os-notify">
            <option value="1" ${notifyOn ? "selected" : ""}>مفعّل</option>
            <option value="0" ${notifyOn ? "" : "selected"}>موقوف</option>
          </select></label>
        <label class="field" style="max-width:320px;margin-top:8px"><span>مدة الفحص (بالدقايق)</span>
          <input id="os-mins" type="number" min="1" max="120" value="${mins}"></label>
        <div style="margin-top:10px"><button class="btn btn-primary" id="os-save">حفظ إعدادات الإشعار</button></div>
      </div></div>
    </div></div>`;

  page.querySelector("#os-train").onclick = async () => {
    const on = !trainOn();
    trainSet(on);
    toast(on ? "وضع التدريب اتفعّل" : "وضع التدريب اتقفل", on ? "warn" : "");
    await refreshAll().catch(() => {});
    renderOwnerSettings(page);
  };
  page.querySelector("#os-train-reset").onclick = async () => {
    if (!trainOn()) { toast("وضع التدريب مش مفعّل", "warn"); return; }
    const resetMsg = [
      "هيتمسح كل اللي عملته في وضع التدريب، والبيانات الوهمية ترجع لأصلها:",
      "• السلة والفاتورة المفتوحة (الأصناف، الخصم، الإضافة، العميل)",
      "• فاتورة المشتريات أو المرتجع المفتوحة",
      "• الأصناف والوحدات والباركودات والمخزون (٤ أصناف تجريبية)",
      "• المبيعات والمشتريات والمرتجعات والحركات المالية والوردية",
      "• العملاء والموردين والحسابات والموظفين",
      "• إعدادات المحل وإعدادات الطباعة داخل وضع التدريب",
      "",
      "مش بيتأثر: قاعدة البيانات الحقيقية، إعدادات المحل الحقيقية، اللوجو، إعدادات المالك، وجلسة الدخول.",
      "",
      "تأكيد؟"
    ].join("\n");
    if (!(await confirmBox(resetMsg, "تصفير التدريب"))) return;
    try { if (typeof CART !== "undefined" && CART) { CART.lines = []; CART.discount = 0; CART.addition = 0; CART.customerId = null; } } catch (e) {}
    try { if (typeof INV !== "undefined" && INV) { INV.lines = []; INV.discountValue = 0; INV.additionValue = 0; INV.saleId = null; INV.refDocId = null; INV.refNo = null; INV.maxByItem = null; INV.customerId = null; INV.supplierId = null; } } catch (e) {}
    Object.keys(S.cache || {}).forEach(k => { try { cacheSet(k, trainRows(k)); } catch (e) {} });
    await refreshAll().catch(() => {});
    toast("تم تصفير وضع التدريب ✅");
    renderOwnerSettings(page);
  };
  page.querySelector("#os-check").onclick = async () => {
    const out = page.querySelector("#os-check-out");
    if (out) out.textContent = "بيفحص…";
    await checkUpdate(true);
    if (out) out.textContent = UPD.bar ? ("فيه تحديث جديد" + (UPD.remote ? " (" + UPD.remote + ")" : "") + " — ظهرلك الإشعار تحت") : ("أنت على آخر نسخة ✅ (" + (UPD.boot || "—") + ")");
  };
  page.querySelector("#os-save").onclick = async () => {
    const payload = {
      update_notify: page.querySelector("#os-notify").value === "1",
      update_interval_min: Math.max(1, Math.min(120, Number(page.querySelector("#os-mins").value || 7)))
    };
    try {
      const r = await rpc("api_owner_settings_save", { p: payload });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      applyUpdateSettings(payload);
      toast("تم حفظ إعدادات الإشعار ✅");
    } catch (e) { toast(errMsg(e, "تعذر الحفظ"), "err"); }
  };
}

function renderAdminStoreBar() {
  const bar = document.getElementById("admin-store-bar");
  const sel = document.getElementById("admin-store-picker");
  const addBtn = document.getElementById("admin-store-new");
  if (!bar || !sel) return;
  if (!isSuperAdmin()) { bar.style.display = "none"; bar.classList.add("hidden"); return; }
  bar.classList.remove("hidden");
  bar.style.display = "inline-flex";
  const stores = cacheGet("stores") || [];
  const cur = storeId();
  if (!stores.length) {
    sel.innerHTML = `<option value="">مفيش محلات</option>`;
    sel.disabled = true;
    if (addBtn) { addBtn.classList.remove("hidden"); addBtn.style.display = ""; }
  } else {
    sel.disabled = false;
    sel.innerHTML = `<option value="">— بدون محل —</option>` +
      stores.map(st => `<option value="${esc(st.id)}" ${st.id === cur ? "selected" : ""}>${esc(st.name)} (${esc(st.code)})</option>`).join("");
    if (addBtn) { addBtn.classList.add("hidden"); addBtn.style.display = "none"; }
  }
  if (addBtn && !addBtn._wired) {
    addBtn._wired = true;
    addBtn.onclick = () => { location.hash = "#/admin-stores"; };
  }
  if (!sel._wired) {
    sel._wired = true;
    sel.onchange = async () => {
      const id = sel.value || null;
      const r = await adminSwitchStore(id);
      if (!r) { renderAdminStoreBar(); return; }
      toast(id ? "المحل الحالي: " + (r.store ? r.store.name : "—") : "بدون محل");
      await refreshAll().catch(() => {});
      renderAdminStoreBar();
      route();
    };
  }
}

async function adminSwitchStore(storeId) {
  try {
    const r = await rpc("api_admin_switch_store", { p_store: storeId || null });
    if (!r || !r.ok) { toast((r && r.message) || "تعذر تحديد المحل", "err"); return null; }
    S.session.store = r.store || null;
    S.session.warehouses = r.warehouses || [];
    LS.set("sm.admin_store", storeId || null);
    S.warehouseId = (r.warehouses && r.warehouses[0]) ? r.warehouses[0].id : null;
    try { cacheSet("warehouses", r.warehouses || []); } catch (e) {}
    LS.set("sm.session", S.session);
    applyStoreHeader();
    const wp = document.getElementById("wh-pill");
    if (wp) wp.textContent = "المخزن: " + (warehouseName() || "—");
    return r;
  } catch (e) { toast(errMsg(e, "تعذر تحديد المحل"), "err"); return null; }
}

function applyStoreHeader() {
  const st = S.session && S.session.store;
  const nameEl = document.getElementById("side-store-name");
  const codeEl = document.getElementById("side-store-code");
  if (nameEl) nameEl.textContent = st ? st.name : (isSuperAdmin() ? "لوحة الأدمن" : "—");
  if (codeEl) codeEl.textContent = st ? "كود: " + st.code : (isSuperAdmin() ? "أحمد — الأدمن الأعلى" : "");
  const whPill = document.getElementById("wh-pill");
  if (whPill) whPill.style.display = st ? "" : "none";
}

/* صفحة اختيار محل — بدل الرسالة الفاضية */
function renderStorePicker(page, key) {
  const stores = cacheGet("stores") || [];
  if (!stores.length) {
    page.innerHTML = `<div class="panel"><div class="panel-body" style="padding:40px;text-align:center">
      <h3 style="margin-bottom:8px">مفيش أي محل على النظام لسه</h3>
      <p class="muted">الشاشة دي بتقرأ بيانات محل. اعمل محل جديد الأول وبعدها اختاره من شريط «المحل» فوق.</p>
      <button class="btn btn-primary" id="pick-new-store" style="margin-top:12px">إنشاء محل جديد</button></div></div>`;
    const b = page.querySelector("#pick-new-store");
    if (b) b.onclick = () => { location.hash = "#/admin-stores"; };
    return;
  }
  page.innerHTML = `<div class="panel"><div class="panel-body" style="padding:32px;text-align:center">
    <h3 style="margin-bottom:8px">اختار المحل اللي تشتغل عليه</h3>
    <p class="muted" style="margin-bottom:16px">الشاشة دي بتفتح على بيانات محل واحد. اختار من القائمة، والاختيار بيتحفظ وكل الشاشات تتبعه.</p>
    <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center">
      ${stores.map(st => `<button class="btn btn-primary" data-pick="${esc(st.id)}">${esc(st.name)} — ${esc(st.code)}</button>`).join("")}
    </div></div></div>`;
  page.querySelectorAll("[data-pick]").forEach(b => b.onclick = async () => {
    const r = await adminSwitchStore(b.dataset.pick);
    if (!r) return;
    await refreshAll().catch(() => {});
    renderAdminStoreBar();
    route();
  });
}

async function bootApp() {
  if (!S.session) return;
  const me = S.session.user;
  $("#login-screen").classList.add("hidden");
  $("#app").classList.remove("hidden");
  applyStoreHeader();
  $("#user-name").textContent = me.full_name;
  $("#user-role").textContent = ROLE_LABELS[me.role] || me.role;
  $("#user-avatar").textContent = (me.full_name || "أ").trim().charAt(0);
  $("#wh-pill").textContent = "المخزن: " + (warehouseName() || "—");
  $("#wh-pill").style.display = S.session.store ? "" : "none";
  setNet(S.online);

  const bm = document.getElementById("brand-mark");
  if (bm) bm.innerHTML = "";
  const sm = document.getElementById("brand-mark-sm");
  if (sm) sm.innerHTML = `<img class="brand-img" src="img/icon-192.png" alt="">`;
  renderNav();
  $("#logout").onclick = logout;
  const pinBtn = $("#pin-switch");
  if (pinBtn) pinBtn.onclick = openPinSwitch;
  // زرار وضع التدريب في الهيدر — للمالك الأعلى بس، وبيتفعّل/يتقفل من هنا ومن إعدادات المالك
  const trBtn = document.getElementById("train-toggle");
  if (trBtn) {
    trBtn.classList.toggle("hidden", !isSuperAdmin());
    trBtn.style.display = isSuperAdmin() ? "" : "none";
    trainSet(trainOn());
    trBtn.onclick = async () => {
      const on = !trainOn();
      trainSet(on);
      toast(on ? "وضع التدريب اتفعّل — بيانات وهمية في الذاكرة بس" : "وضع التدريب اتقفل", on ? "warn" : "");
      await refreshAll().catch(() => {});
      route();
    };
  } else {
    trainSet(trainOn());
  }
  $("#menu-toggle").innerHTML = ic("menu", 20);
  $("#menu-toggle").onclick = () => $("#sidebar").classList.toggle("open");
  $("#wh-pill").onclick = chooseWarehouse;
  renderLowBell();
  initGlobalSearch();
  try { printApply(); } catch (e) {}
  try { applyBranding(); } catch (e) {}
  // نسخة احتياطية تلقائية يومية: أول ما المالك/المدير يفتح البرنامج في اليوم
  if ((me.role === "store_manager" || me.role === "super_admin") && storeId()) {
    setTimeout(() => {
      rpc("api_backup_daily", { p_force: false }).then(r => {
        if (r && r.ok && r.created) toast("اتعملت نسخة احتياطية تلقائية لليوم ✅");
      }).catch(() => {});
    }, 5000);
  }

  // ارسم فورًا من الكاش (أوفلاين أولًا) وبعدين حدّث في الخلفية
  // إعدادات الطباعة والمحل بنجيبها بدري عشان أول طباعة بعد الدخول تطلع صح
  // الأدمن الأعلى: نرجّع آخر محل اختاره (على الجلسة في السيرفر كمان) قبل تحميل أي بيانات
  if (isSuperAdmin()) {
    const savedStore = LS.get("sm.admin_store", null);
    if (savedStore) { adminSwitchStore(savedStore).catch(() => {}); }
  }
  refreshAll(["screen_settings", "store_settings"]).then(() => { try { printApply(); } catch (e) {} }).catch(() => {});
  // لو التحميل جرى قبل ما جلسة الدخول تبقى جاهزة، بنعيد المحاولة لحد ما بيانات المحل وإعدادات الطباعة توصل
  const ensureStoreData = (tries) => {
    const ready = (cacheGet("screen_settings") || []).some(x => x.screen === "print") && (cacheGet("store_settings") || []).length > 0;
    if (ready || tries > 10) return;
    setTimeout(() => {
      refreshAll(["screen_settings", "store_settings"]).then(() => {
        try { printApply(); } catch (e) {}
        const ok = (cacheGet("screen_settings") || []).some(x => x.screen === "print") && (cacheGet("store_settings") || []).length > 0;
        if (!ok) ensureStoreData(tries + 1);
        else route();
      }).catch(() => ensureStoreData(tries + 1));
    }, 600 + tries * 300);
  };
  ensureStoreData(0);
  // الأدمن الأعلى من غير محل: يبدأ من شاشة المحلات مش لوحة تحكم فاضية
  const adminNoStore = me.role === "super_admin" && !S.session.store;
  if (location.hash && !(adminNoStore && location.hash === "#/dashboard")) route();
  else location.hash = adminNoStore ? "#/admin-stores" : "#/dashboard";
  refreshAll().then(() => {
    renderAdminStoreBar();
    $("#wh-pill").textContent = "المخزن: " + (warehouseName() || "—");
    applyTheme();
    route();
  }).catch(() => {});
  setTimeout(renderOutboxBadge, 100);
}

function warehouseName() {
  const w = cacheGet("warehouses").find(x => x.id === S.warehouseId);
  return w ? w.name : "";
}

const NAV_PERM = {
  pos: "pos.sell", "sales-invoice": "pos.sell", salesdocs: "pos.sell", availability: "pos.sell", "return-sale": "returns.sale", "return-purchase": "returns.purchase",
  purchases: "purchases.create", "purchase-orders": "purchases.create", reports: "reports.view", stocktake: "stocktake.do",
  cash: "cash.vouchers", expenses: "cash.vouchers", accounts: "cash.vouchers", settings: "settings.manage",
  ledger: "reports.view", dues: "reports.view", cheques: "cash.vouchers", serials: "stocktake.do", assets: "reports.view", hr: "reports.view", periods: "reports.view", documents: "docs.edit", prices: "items.price", promotions: "items.price", transfers: "stocktake.do", audit: "reports.view", recurring: "cash.vouchers", bank: "cash.vouchers"
};

const NAV_FEATURE = {
  salesdocs: "salesdocs", availability: "availability", alerts: "alerts", "cost-centers": "cost_centers",
  ledger: "ledger", cheques: "cheques", serials: "serials", assets: "assets", hr: "hr", promotions: "promotions", labels: "labels", prices: "prices", pricecheck: "pricecheck",
  expiry: "expiry", transfers: "transfers", reorder: "reorder", recurring: "recurring", bank: "bank"
};

function can(perm) {
  if (!perm) return true;
  const u = (S.session && S.session.user) || {};
  if (u.role === "super_admin" || u.role === "store_manager") return true;
  return !!(u.permissions && u.permissions[perm]);
}

function renderNav() {
  const role = S.session.user.role;
  const CTXNAV = { pos: "ctx-sale", purchases: "ctx-sale", "return-sale": "ctx-return", "return-purchase": "ctx-return" };
  const feat = screenCfg("features");
  const shown = NAV.filter(n => !n.roles || n.roles.includes(role))
    .filter(n => !NAV_PERM[n.id] || can(NAV_PERM[n.id]))
    .filter(n => !NAV_FEATURE[n.id] || feat[NAV_FEATURE[n.id]] !== false);
  const out = [];
  shown.forEach((n, i) => {
    if (n.group) {
      const rest = shown.slice(i + 1);
      const firstItem = rest.findIndex(x => !x.group);
      const firstGroup = rest.findIndex(x => x.group);
      if (firstItem < 0) return;
      if (firstGroup >= 0 && firstGroup < firstItem) return;
    }
    out.push(n);
  });
  $("#nav").innerHTML = out.map(n => {
    if (n.group) return `<div class="nav-group">${esc(n.group)}</div>`;
    if (n.soon) return `<a class="soon" data-soon="${esc(n.label)}" href="javascript:void(0)">${ic(n.icon)} <span>${esc(n.label)}</span>
      <span class="badge badge-amber" style="margin-inline-start:auto">قريب</span></a>`;
    return `<a href="#/${n.id}" data-id="${n.id}" class="${CTXNAV[n.id] || ""}">${ic(n.icon)} <span>${esc(n.label)}</span></a>`;
  }).join("");
  $("#nav").querySelectorAll("[data-soon]").forEach(a => a.onclick = () =>
    toast(a.dataset.soon + " — المرحلة الجاية", "warn"));
}

async function chooseWarehouse() {
  const list = cacheGet("warehouses");
  if (!list.length) return;
  const m = modal({
    title: "تغيير المخزن",
    body: `<div class="grid2">${list.map(w => `<button class="btn ${w.id === S.warehouseId ? "btn-primary" : "btn-ghost"}"
      data-wh="${esc(w.id)}" style="justify-content:flex-start">${esc(w.name)}</button>`).join("")}</div>`
  });
  m.body.querySelectorAll("[data-wh]").forEach(b => b.onclick = async () => {
    S.warehouseId = b.dataset.wh;
    LS.set("sm.warehouse", S.warehouseId);
    $("#wh-pill").textContent = "المخزن: " + warehouseName();
    m.close();
    try { await rpc("api_set_warehouse", { p_warehouse_id: S.warehouseId }); } catch (e) {}
    toast("تم تغيير المخزن");
  });
}

function applyTheme() {
  try {
    const t = (screenCfg("pos") || {}).theme || "light";
    document.documentElement.setAttribute("data-theme", t === "dark" ? "dark" : "light");
  } catch (e) { document.documentElement.setAttribute("data-theme", "light"); }
}

function route() {
  if (!S.session) return;
  const raw = (location.hash || "#/dashboard").replace("#/", "");
  const key = raw.split("/")[0];
  const param = raw.split("/")[1] || null;
  const role = S.session.user.role;
  // الشاشة دي مش من شاشات الدور ده؟ نرجّعه للوحة التحكم بدل رسالة خطأ
  const navEntry = NAV.find(n => n.id === key);
  if (navEntry && navEntry.roles && !navEntry.roles.includes(role)) { location.replace("#/dashboard"); return; }
  $("#sidebar").classList.remove("open");
  $("#nav").querySelectorAll("a[data-id]").forEach(a => a.classList.toggle("active", a.dataset.id === key));
  const page = $("#page");
  page.innerHTML = "";
  if (NAV_FEATURE[key] && screenCfg("features")[NAV_FEATURE[key]] === false) {
    page.innerHTML = `<div class="panel"><div class="panel-body" style="padding:40px;text-align:center">
      <h3 style="margin-bottom:8px">الشاشة متوقفة</h3>
      <p class="muted">الموديول ده متوقف من إعدادات المحل — المدير يقدر يشغّله من الإعدادات ← إعدادات الشاشات ← الموديولات.</p></div></div>`;
    return;
  }
  if (NAV_PERM[key] && !can(NAV_PERM[key])) {
    page.innerHTML = `<div class="panel"><div class="panel-body" style="padding:40px;text-align:center">
      <h3 style="margin-bottom:8px">غير مسموح</h3>
      <p class="muted">مالكش صلاحية الوصول للشاشة دي. كلّم مدير المحل لو محتاجها.</p></div></div>`;
    return;
  }

  // شاشات المحل محتاجة محل متحدد — من غيره رسالة واضحة بدل أخطاء uuid
  const NO_STORE_OK = ["dashboard", "admin-stores", "admin-store", "admin-plans", "admin-overview"];
  if (!storeId() && !NO_STORE_OK.includes(key) && !isSuperAdmin()) {
    page.innerHTML = `<div class="panel"><div class="panel-body" style="padding:40px;text-align:center">
      <h3 style="margin-bottom:8px">مفيش محل متحدد في الجلسة</h3>
      <p class="muted">الجلسة دي مش مربوطة بمحل، فالشاشات اللي بتقرأ بيانات المحل مش هتشتغل.
      خروج وادخل تاني بكود المحل واسم المستخدم.</p>
      <button class="btn btn-primary" id="nostore-out" style="margin-top:12px">خروج وإعادة دخول</button></div></div>`;
    const b = page.querySelector("#nostore-out");
    if (b) b.onclick = () => logout();
    return;
  }

  const titles = {
    dashboard: ["لوحة التحكم", "نظرة سريعة على المحل"],
    items: ["الأصناف", "البيانات + الباركودات + الوحدات"],
    warehouses: ["المخازن", "المخازن اللي البضاعة بتتخزن فيها"],
    categories: ["الأقسام", "تصنيف الأصناف"],
    units: ["الوحدات", "قطعة / كرتونة / كيلو / لتر"],
    customers: ["العملاء", "أرصدة العملاء"],
    suppliers: ["الموردين", "أرصدة الموردين"],
    pos: ["الكاشير", "بيع سريع بالباركود — يشتغل أوفلاين"],
    purchases: ["فاتورة مشتريات", "تسجيل شراء وتحديث المتوسط المرجح"],
    "sales-invoice": ["فاتورة مبيعات", "فاتورة بيع كاملة — عميل، وحدات، خصم، مدفوع وآجل"],
    salesdocs: ["عروض الأسعار وأوامر البيع", "عرض سعر → أمر بيع → فاتورة، مع حجز الكميات"],
    availability: ["المتاح والمحجوز", "الموجود ناقص المحجوز في أوامر البيع المؤكدة"],
    "return-sale": ["مرتجع بيع", "إرجاع صنف من عميل"],
    "return-purchase": ["مرتجع شراء", "إرجاع صنف لمورد"],
    stocktake: ["الجرد", "فعلي مقابل دفتري واعتماد المدير"],
    documents: ["المستندات", "كل الفواتير والسندات في سجل واحد — بحث وفلترة وإلغاء"],
    lowstock: ["النواقص وطلب الشراء", "أصناف تحت حد الطلب وقائمة طلب شراء للطباعة"],
    cash: ["الخزينة والمصروفات", "حركة الخزينة وتقفيل اليوم"],
    expenses: ["سجل المصروفات", "مصروفات الورديات — بالدرج والخزنة والفيزا"],
    reports: ["التقارير", "كل التقارير في مكان واحد — كل تقرير بصفحة تفاصيل وطباعة وتصدير"],
    alerts: ["إشعارات الاستحقاقات", "متأخرات العملاء، مستحقات الموردين، اعتمادات، وباتشات قرب الانتهاء"],
    periods: ["الفترات المالية", "فتح وتقفيل الفترات"],
    users: ["المستخدمين", "الصلاحيات والأدوار"],
    settings: ["الإعدادات", "باركود الميزان، العملة، الفواتير"],
    accounts: ["الحسابات والسندات", "أرصدة الحسابات وسندات القبض والصرف"],
    pricecheck: ["فحص سعر", "امسح الباركود تشوف السعر والمخزون"],
    "purchase-orders": ["أوامر الشراء", "طلب من المورد → استلام → فاتورة مشتريات"],
    expiry: ["الباتشات والصلاحية", "الباتشات وتواريخ الانتهاء وتنبيهات القرب"],
    reorder: ["اقتراح إعادة طلب", "أصناف المفروض تطلبها حسب الحركة والحد الأدنى"],
    transfers: ["التحويلات والتسويات", "تحويل بين المخازن والخزائن + تسويات المخزون"],
    labels: ["طباعة ملصقات", "ملصقات باركود بمقاسات وإعدادات محفوظة"],
    promotions: ["العروض", "عروض اشتري X وخد Y وخصومات الأصناف والأقسام"],
    prices: ["قوائم الأسعار", "أسعار مختلفة لكل قائمة (جملة، قطاعي…)"],
    bank: ["تسوية بنكية", "قارن كشف البنك بحركات الخزينة"],
    recurring: ["مصروفات متكررة", "مصروفات شهرية بتتسجل لوحدها"],
    "cost-centers": ["مراكز التكلفة", "تصنيف المصروفات على مراكز"],
    audit: ["سجل التعديلات", "كل حركة ومن عدّلها"],
    ledger: ["المحاسبة", "شجرة الحسابات والقيود وميزان المراجعة والمركز المالي"],
    dues: ["المستحقات", "أرصدة العملاء والموردين وكشوف الحساب"],
    cheques: ["الشيكات", "شيكات واردة برسم التحصيل وشيكات صادرة — مع ترحيل محاسبي"],
    serials: ["الأرقام التسلسلية", "IMEI / سيريال + الضمان"],
    assets: ["الأصول والإهلاك", "سجل الأصول والإهلاك الشهري والاستبعاد"],
    hr: ["الموظفين والمرتبات", "موظفين وحضور ومسير رواتب"],
    "admin-stores": ["المحلات", "إدارة كل المحلات على النظام"],
    "admin-store": ["صفحة المحل", "الباقة والاشتراك والدعم الفني"],
    "admin-plans": ["الباقات", "حدود المستخدمين والمخازن"],
    "admin-overview": ["تقرير مجمّع", "مبيعات ومشتريات وآجل كل المحلات في فترة"]
  };
  const t = titles[key] || ["—", "—"];
  const CTX = {
    pos: "sale", purchases: "purchase", "sales-invoice": "sale", "return-sale": "return", "return-purchase": "return",
    transfers: "transfer", accounts: "money", dues: "money", cash: "money",
    ledger: "journal", documents: "sale", cheques: "money"
  };
  document.body.dataset.ctx = CTX[key] || "";
  $("#page-title").textContent = t[0];
  $("#page-sub").textContent = t[1];

  if (key === "dashboard") return renderDashboard(page);
  if (key === "pos") return renderPOS(page);
  if (key === "pricecheck") return renderPriceCheck(page);
  if (key === "purchases") return renderInvoiceScreen(page, "purchase");
  if (key === "sales-invoice") return renderInvoiceScreen(page, "sale");
  if (key === "purchase-orders") return renderPurchaseOrders(page);
  if (key === "salesdocs") return renderSalesDocs(page);
  if (key === "availability") return renderAvailability(page);
  if (key === "return-sale") return renderInvoiceScreen(page, "return_sale");
  if (key === "owner-settings") return renderOwnerSettings(page);
  if (key === "return-purchase") return renderInvoiceScreen(page, "return_purchase");
  if (key === "stocktake") return renderStocktake(page);
  if (key === "cash") return renderCash(page);
  if (key === "expenses") return renderExpenses(page);
  if (key === "recurring") return renderRecurring(page);
  if (key === "cost-centers") return renderList("cost_centers", page);
  if (key === "alerts") return renderAlerts(page);
  if (key === "bank") return renderBankRecon(page);
  if (key === "reports") return param ? renderReportDetail(page, param) : renderReportsHub(page);
  if (key === "periods") return renderPeriods(page);
  if (key === "items") { renderItems(page); if (param) openItem(param, () => route()); return; }
  if (ENTITIES[key]) return renderList(key, page);
  if (key === "users") return renderUsersScreen(page);
  if (key === "settings") return renderSettings(page);
  if (key === "audit") return renderAudit(page);
  if (key === "ledger") return renderLedger(page, param);
  if (key === "dues") return renderDues(page, param);
  if (key === "cheques") return renderCheques(page);
  if (key === "serials") return renderSerials(page);
  if (key === "assets") return renderAssets(page);
  if (key === "hr") return renderHr(page, param);
  if (key === "accounts") return renderAccounts(page);
  if (key === "lowstock") return renderLowStock(page);
  if (key === "prices") return renderPriceLists(page);
  if (key === "promotions") return renderPromotions(page);
  if (key === "labels") return renderLabels(page);
  if (key === "transfers") return renderTransfers(page);
  if (key === "expiry") return renderExpiry(page);
  if (key === "reorder") return renderReorder(page);
  if (key === "documents") return renderDocuments(page);
  if (key === "admin-stores") return renderAdminStores(page);
  if (key === "admin-store") return renderStorePage(page, param);
  if (key === "admin-plans") return renderAdminPlans(page);
  if (key === "admin-overview") return renderAdminOverview(page);
  renderDashboard(page);
}

/* ---------- لوحة التحكم ---------- */
function renderDashboard(mount) {
  const items = cacheGet("items"), whs = cacheGet("warehouses"), cust = cacheGet("customers"), sup = cacheGet("suppliers");
  const bcs = cacheGet("item_barcodes");
  const noBarcode = items.filter(i => !bcs.some(b => b.item_id === i.id));
  const lowMin = items.filter(i => Number(i.min_qty || 0) > 0);
  const todayD = today();   // تاريخ القاهرة (نفس اللي التقارير بتستخدمه)
  const todaysSales = cacheGet("sales").filter(x => x.status === "posted" && cairoDay(x.sale_date) === todayD);
  const todayTotal = todaysSales.reduce((a, x) => a + Number(x.total || 0), 0);
  const totalDue = cacheGet("sales").filter(x => x.status === "posted").reduce((a, x) => a + Number(x.due || 0), 0);
  const cashBalance = (cacheGet("cash_movements") || []).reduce((a, m) => a + (m.kind === "in" ? Number(m.amount) : -Number(m.amount)), 0);
  mount.innerHTML = `
    <div class="cards">
      <div class="card"><div class="card-ico" style="background:#E7F5EE;color:#0F5132">${ic("cart")}</div>
        <div><div class="muted">مبيعات النهاردة</div><h3>${money(todayTotal)}</h3><span class="muted">${num(todaysSales.length, 0)} فاتورة</span></div></div>
      <div class="card"><div class="card-ico" style="background:#FEF3C7;color:#B45309">${ic("wallet")}</div>
        <div><div class="muted">صافي حركة الخزينة</div><h3>${money(cashBalance)}</h3><span class="muted">داخل − خارج</span></div></div>
      <div class="card"><div class="card-ico" style="background:#FEE2E2;color:#B91C1C">${ic("receipt")}</div>
        <div><div class="muted">آجل مستحق على العملاء</div><h3>${money(totalDue)}</h3><span class="muted">من الفواتير المرحّلة</span></div></div>
      <div class="card stat"><span class="label">الأصناف</span><span class="value">${items.length}</span><span class="hint">${bcs.length} باركود مسجل</span></div>
      <div class="card stat"><span class="label">المخازن</span><span class="value">${whs.length}</span><span class="hint">${esc(warehouseName() || "اختر مخزن")}</span></div>
      <div class="card stat"><span class="label">العملاء</span><span class="value">${cust.length}</span><span class="hint">أرصدة افتتاحية</span></div>
      <div class="card stat"><span class="label">الموردين</span><span class="value">${sup.length}</span><span class="hint">حسابات الموردين</span></div>
    </div>

    ${(() => {
      const st = cacheGet("item_stock");
      const low = items.filter(i => {
        const q = st.filter(x => x.item_id === i.id).reduce((a, x) => a + Number(x.qty || 0), 0);
        return Number(i.min_qty || 0) > 0 && q <= Number(i.min_qty || 0);
      });
      return low.length ? `<div class="alert alert-amber">${ic("alert")} ${low.length} صنف تحت حد الطلب — <a href="#/lowstock"><b>اعمل قائمة طلب شراء</b></a></div>` : "";
    })()}
    ${noBarcode.length ? `<div class="alert alert-amber">${ic("alert")} ${noBarcode.length} صنف من غير باركود — الباركود بيخلي الكاشير أسرع.</div>` : ""}
    <div class="alert alert-amber" data-net-banner style="${S.online ? "display:none" : ""}">أوفلاين — كل تعديل بيتسجل على الجهاز ويتزامن لوحده لما النت يرجع.</div>

    <div class="cards">
      <div class="card"><h3 style="margin-bottom:8px">${ic("play")} اختصارات</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn btn-primary btn-sm" href="#/items">＋ صنف</a>
          <a class="btn btn-ghost btn-sm" href="#/customers">＋ عميل</a>
          <a class="btn btn-ghost btn-sm" href="#/suppliers">＋ مورد</a>
          <a class="btn btn-ghost btn-sm" href="#/warehouses">المخازن</a>
        </div>
      </div>
      <div class="card"><h3 style="margin-bottom:8px">${ic("barcode")} باركود الميزان</h3>
        <p class="muted">الصنف الواحد بيقبل باركود ثابت + باركودات ميزان متغيرة. الإعدادات: ${esc(scaleSummary())}</p>
        ${can("settings.manage") ? `<a class="btn btn-ghost btn-sm" href="#/settings">تعديل الإعدادات</a>` : ""}
      </div>
      <div class="card"><h3 style="margin-bottom:8px">${ic("chart")} المرحلة الجاية</h3>
        <p class="muted">المبيعات والكاشير، المشتريات والمرتجعات، الجرد والحركة، الحسابات والأرباح، التقارير، تقفيل الفترة.</p>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>${ic("box")} آخر الأصناف المضافة</h3><div class="spacer"></div>
        <a class="btn btn-ghost btn-sm" href="#/items">عرض الكل</a></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الصنف</th><th>القسم</th><th>سعر البيع</th><th>حد أدنى</th></tr></thead>
        <tbody>${items.slice(-8).reverse().map(i => `<tr>
          <td class="wrap"><b>${esc(i.name)}</b></td>
          <td>${esc(refName("categories", i.category_id))}</td>
          <td>${money(i.sale_price)}</td>
          <td>${num(i.min_qty)}</td></tr>`).join("") ||
          `<tr><td colspan="4"><div class="empty">ابدأ بإضافة أول صنف</div></td></tr>`}</tbody>
      </table></div>
    </div>`;
}

function scaleSummary() {
  const s = (cacheGet("store_settings") || [])[0];
  if (!s) return "غير مضبوطة";
  return `${s.scale_item_digits} رقم صنف + ${s.scale_value_digits} رقم ${s.scale_value_type === "weight" ? "وزن" : "سعر"}` +
    (s.scale_barcode_prefix ? ` — بادئة «${s.scale_barcode_prefix}»` : " — بدون بادئة");
}

/* ---------- الإعدادات ---------- */
const SCREEN_DEFS = [
  { key: "pos", label: "الكاشير", opts: [
    { k: "allow_discount", label: "السماح بخصم على الفاتورة", def: true },
    { k: "allow_credit", label: "السماح بالبيع الآجل", def: true },
    { k: "auto_print", label: "طباعة الإيصال بعد كل بيع", def: true },
    { k: "show_zero_stock", label: "إظهار الأصناف اللي مخزونها صفر", def: true },
    { k: "theme", label: "ثيم غامق للكاشير", def: false, onApply: () => applyTheme() }
  ]},
  { key: "invoices", label: "المشتريات والمرتجعات", opts: [
    { k: "default_paid_full", label: "المدفوع = الإجمالي افتراضيًا", def: false }
  ]},
  { key: "features", label: "الموديولات (تشغيل/إيقاف)", opts: [
    { k: "salesdocs", label: "عروض الأسعار وأوامر البيع", def: true },
    { k: "availability", label: "شاشة المتاح والمحجوز", def: true },
    { k: "alerts", label: "إشعارات الاستحقاقات", def: true },
    { k: "cost_centers", label: "مراكز التكلفة", def: true },
    { k: "promotions", label: "العروض والخصومات", def: true },
    { k: "loyalty", label: "نقاط الولاء", def: true },
    { k: "labels", label: "طباعة ملصقات الباركود", def: true },
    { k: "prices", label: "قوائم الأسعار", def: true },
    { k: "pricecheck", label: "فحص سعر بالباركود", def: true },
    { k: "expiry", label: "الباتشات والصلاحية", def: true },
    { k: "transfers", label: "التحويلات والتسويات", def: true },
    { k: "reorder", label: "اقتراح إعادة الطلب", def: true },
    { k: "recurring", label: "المصروفات المتكررة", def: true },
    { k: "bank", label: "التسوية البنكية", def: true },
    { k: "ledger", label: "المحاسبة (قيود مزدوجة)", def: true },
    { k: "serials", label: "الأرقام التسلسلية (IMEI/سيريال)", def: true },
    { k: "assets", label: "الأصول والإهلاك", def: true },
    { k: "hr", label: "الموظفين والمرتبات", def: true },
    { k: "customer_display", label: "شاشة العميل على جهاز تاني", def: true },
    { k: "offline", label: "العمل أوفلاين ومزامنة لاحقة", def: true }
  ]},
  { key: "reports", label: "التقارير", opts: [
    { k: "default_range", label: "الفترة الافتراضية", options: [["month", "من أول الشهر"], ["today", "اليوم"], ["week", "آخر ٧ أيام"]], def: "month" }
  ]}
];

function screenCfgStore(storeKey, screen) {
  const row = (cacheGet("screen_settings") || []).find(x => x.screen === screen && (!storeKey || x.store_id === storeKey));
  return (row && row.settings) || {};
}

function typedConfirm(word, msg, okLabel) {
  return new Promise(resolve => {
    const m = modal({
      title: "تأكيد",
      body: `<p>${esc(msg)}</p><label class="field"><span>اكتب «${esc(word)}» للتأكيد</span><input id="tc-inp" autocomplete="off"></label>`,
      footer: `<button class="btn btn-ghost" data-no>إلغاء</button><button class="btn btn-danger" data-yes disabled>${esc(okLabel || "تنفيذ")}</button>`
    });
    const inp = m.body.querySelector("#tc-inp"), yes = m.foot.querySelector("[data-yes]");
    inp.oninput = () => { yes.disabled = inp.value.trim() !== word; };
    m.foot.querySelector("[data-no]").onclick = () => { m.close(); resolve(false); };
    yes.onclick = () => { m.close(); resolve(true); };
    setTimeout(() => inp.focus(), 50);
  });
}

function renderSettings(mount) {
  const me = S.session.user || {};
  const isSuper = me.role === "super_admin";
  const canReset = isSuper || me.role === "store_manager";
  const stores = cacheGet("stores") || [];
  // قائمة المحلات عند المالك بتتحمّل بعد الدخول — لو لسه فاضية نحمّلها ونعيد الرسم
  if (isSuper && !stores.length) {
    refreshAll(["stores"]).then(() => { if (cacheGet("stores").length) renderSettings(mount); }).catch(() => {});
  }
  let storeKey = isSuper ? (LS.get("sm.adminStore", "") || (stores[0] && stores[0].id) || "") : storeId();
  if (isSuper && !stores.some(x => x.id === storeKey)) storeKey = (stores[0] && stores[0].id) || "";
  const s = ((cacheGet("store_settings") || []).find(x => x.store_id === storeKey)) || {};

  mount.innerHTML = `
    ${isSuper ? `<div class="panel"><div class="panel-head"><h3>${ic("buildings")} المحل</h3><div class="spacer"></div>
      <select id="st-store" style="min-width:240px">${stores.map(x => `<option value="${esc(x.id)}" ${x.id === storeKey ? "selected" : ""}>${esc(x.name)} — ${esc(x.code)}</option>`).join("")}</select></div></div>` : ""}
    <div class="tabs" id="set-tabs">
      <button class="tab active" data-tab="general">عام وباركود</button>
      <button class="tab" data-tab="screens">إعدادات الشاشات</button>
      <button class="tab" data-tab="print">إعدادات الطباعة</button>
      <button class="tab" data-tab="account">حسابي</button>
      <button class="tab" data-tab="security">الأمان</button>
      ${canReset ? `<button class="tab" data-tab="backup">النسخ الاحتياطي</button>` : ""}
      ${canReset ? `<button class="tab" data-tab="danger">منطقة الخطر</button>` : ""}
    </div>
    <div id="set-body"></div>`;

  const body = mount.querySelector("#set-body");

  const drawGeneral = () => {
    body.innerHTML = `
      <div class="panel">
        <div class="panel-head"><h3>${ic("settings")} إعدادات المحل</h3></div>
        <div class="panel-body" style="padding:18px">
          <h3 style="font-size:15px;margin-bottom:10px">باركود الميزان (قابل للتعديل)</h3>
          <div class="grid3">
            <label class="field"><span>مفعّل</span><select data-k="scale_barcode_enabled">
              <option value="true" ${s.scale_barcode_enabled !== false ? "selected" : ""}>مفعّل</option>
              <option value="false" ${s.scale_barcode_enabled === false ? "selected" : ""}>موقوف</option></select></label>
            <label class="field"><span>بادئة الباركود (اختياري)</span><input data-k="scale_barcode_prefix" dir="ltr" value="${esc(s.scale_barcode_prefix || "")}"></label>
            <label class="field"><span>نوع القيمة</span><select data-k="scale_value_type">
              <option value="weight" ${s.scale_value_type !== "price" ? "selected" : ""}>وزن (جرام)</option>
              <option value="price" ${s.scale_value_type === "price" ? "selected" : ""}>سعر (قرش)</option></select></label>
            <label class="field"><span>عدد أرقام كود الصنف</span><input data-k="scale_item_digits" type="number" value="${esc(s.scale_item_digits || 7)}"></label>
            <label class="field"><span>عدد أرقام الوزن/السعر</span><input data-k="scale_value_digits" type="number" value="${esc(s.scale_value_digits || 5)}"></label>
            <label class="field"><span>وحدة الوزن</span><input data-k="scale_weight_unit" value="${esc(s.scale_weight_unit || "kg")}"></label>
          </div>
          <div class="alert alert-green">مثال: كود الصنف <b dir="ltr">1000123</b> ووزن <b dir="ltr">01250</b> = باركود <b dir="ltr">100012301250</b> = ١.٢٥٠ كجم.</div>
          <h3 style="font-size:15px;margin:18px 0 10px">الفواتير والضريبة</h3>
          <div class="grid3">
            <label class="field"><span>بادئة الفاتورة</span><input data-k="invoice_prefix" value="${esc(s.invoice_prefix || "INV")}"></label>
            <label class="field"><span>العملة</span><input data-k="currency" value="${esc(s.currency || "EGP")}"></label>
            <label class="field"><span>ضريبة افتراضية %</span><input data-k="default_tax_rate" type="number" step="0.01" value="${esc(s.default_tax_rate || 0)}"></label>
            <label class="field"><span>حد الطلب الافتراضي (للأصناف اللي ملهاش حد)</span><input data-k="default_min_qty" type="number" step="0.01" value="${esc(s.default_min_qty || 0)}"></label>
            <label class="field"><span>الأسعار شاملة الضريبة؟</span><select data-k="tax_inclusive">
              <option value="true" ${s.tax_inclusive !== false ? "selected" : ""}>شاملة (السعر للعميل نهائي)</option>
              <option value="false" ${s.tax_inclusive === false ? "selected" : ""}>غير شاملة (الضريبة تتحسب فوق)</option></select></label>
            <label class="field"><span>أقصى خصم للكاشير % (فوقه PIN مدير)</span><input data-k="max_discount_pct" type="number" step="0.01" value="${esc(s.max_discount_pct != null ? s.max_discount_pct : 10)}"></label>
            <label class="field"><span>سياسة حد الائتمان (البيع الآجل)</span><select data-k="credit_policy">
              <option value="warn" ${(s.credit_policy || "warn") === "warn" ? "selected" : ""}>تنبيه ويكمّل (الافتراضي)</option>
              <option value="pin" ${s.credit_policy === "pin" ? "selected" : ""}>موافقة مدير بـPIN</option>
              <option value="block" ${s.credit_policy === "block" ? "selected" : ""}>منع البيع</option></select></label>
            <label class="field"><span>مدة التذكير (تنبيه متكرر)</span>
              <div style="display:flex;gap:6px">
                <input data-k="credit_remind_value" type="number" min="1" step="1" value="${esc(s.credit_remind_hours ? (Number(s.credit_remind_hours) % 24 === 0 ? Number(s.credit_remind_hours) / 24 : Number(s.credit_remind_hours)) : 3)}" style="flex:1">
                <select data-k="credit_remind_unit" style="flex:1">
                  <option value="days" ${!s.credit_remind_hours || Number(s.credit_remind_hours) % 24 === 0 ? "selected" : ""}>أيام</option>
                  <option value="hours" ${s.credit_remind_hours && Number(s.credit_remind_hours) % 24 !== 0 ? "selected" : ""}>ساعات</option></select>
              </div></label>
            <label class="field"><span>نقاط ولاء لكل جنيه</span><input data-k="points_per_egp" type="number" step="0.01" value="${esc(s.points_per_egp || 0)}"></label>
            <label class="field"><span>قيمة النقطة (جنيه)</span><input data-k="point_value" type="number" step="0.01" value="${esc(s.point_value || 0)}"></label>
            <label class="field"><span>تقريب الفكة لأقرب</span><select data-k="cash_round_to">
              <option value="0" ${!Number(s.cash_round_to) ? "selected" : ""}>بدون تقريب</option>
              <option value="0.25" ${Number(s.cash_round_to) === 0.25 ? "selected" : ""}>٢٥ قرش</option>
              <option value="0.5" ${Number(s.cash_round_to) === 0.5 ? "selected" : ""}>٥٠ قرش</option>
              <option value="1" ${Number(s.cash_round_to) === 1 ? "selected" : ""}>جنيه</option></select></label>
            <label class="field"><span>السماح بالبيع بدون رصيد</span><select data-k="allow_negative_stock">
              <option value="false" ${s.allow_negative_stock !== true ? "selected" : ""}>ممنوع (الأفضل)</option>
              <option value="true" ${s.allow_negative_stock === true ? "selected" : ""}>مسموح</option></select></label>
            <label class="field"><span>عدّ الدرج الأعمى (الكاشير مايشوفش المتوقع قبل ما يعدّ)</span><select data-k="blind_shift_count">
              <option value="true" ${s.blind_shift_count !== false ? "selected" : ""}>مفعّل (الأفضل — بيمنع التلاعب)</option>
              <option value="false" ${s.blind_shift_count === false ? "selected" : ""}>موقوف (الكاشير يشوف المتوقع)</option></select></label>
          </div>
          <h3 style="font-size:15px;margin:18px 0 10px">هوية المحل (تظهر في صفحة الدخول والتطبيق والإيصالات)</h3>
          <div class="grid3">
            <label class="field"><span>اسم الواجهة (لو مختلف عن اسم المحل)</span><input data-k="display_name" value="${esc(s.display_name || "")}" placeholder="سوبر ماركت النور"></label>
            <label class="field"><span>رابط اللوجو</span><input data-k="logo_url" dir="ltr" value="${esc(s.logo_url || "")}" placeholder="https://.../logo.png"></label>
            <label class="field"><span>اللون الأساسي</span><input data-k="brand_color" type="color" value="${esc(s.brand_color || "#0B3D2E")}"></label>
            <label class="field"><span>لون التنبيهات</span><input data-k="accent_color" type="color" value="${esc(s.accent_color || "#B45309")}"></label>
            <label class="field"><span>تليفون المحل</span><input data-k="phone" dir="ltr" value="${esc(s.phone || "")}"></label>
            <label class="field"><span>العنوان</span><input data-k="address" value="${esc(s.address || "")}"></label>
            <label class="field"><span>الرقم الضريبي</span><input data-k="tax_no" dir="ltr" value="${esc(s.tax_no || "")}"></label>
            <label class="field"><span>ملاحظة صفحة الدخول</span><input data-k="login_note" value="${esc(s.login_note || "")}" placeholder="مثال: فرع المعادي — خدمة العملاء 0100…"></label>
          </div>
          <h3 style="font-size:15px;margin:18px 0 10px">تخصيص الإيصال</h3>
          <div class="grid2">
            <label class="field"><span>عنوان أعلى الإيصال (سطر أو أكتر)</span><input data-k="receipt_header" value="${esc(s.receipt_header || "")}" placeholder="مثال: سوبر ماركت النور — فرع المعادي"></label>
            <label class="field"><span>تليفون</span><input data-k="receipt_phone" dir="ltr" value="${esc(s.receipt_phone || "")}"></label>
            <label class="field"><span>العنوان</span><input data-k="receipt_address" value="${esc(s.receipt_address || "")}"></label>
            <label class="field"><span>عرض ورق الطباعة</span><select data-k="paper_width">
              <option value="58" ${String(s.paper_width) === "58" ? "selected" : ""}>٥٨ مم</option>
              <option value="80" ${String(s.paper_width) !== "58" ? "selected" : ""}>٨٠ مم</option></select></label>
          </div>
          <label class="field"><span>سياسة الاسترجاع / تذييل الإيصال</span><input data-k="receipt_footer" value="${esc(s.receipt_footer || "شكرًا لزيارتكم — الاسترجاع خلال ١٤ يوم بالفاتورة")}"></label>
          <button class="btn btn-primary" id="save-settings">حفظ الإعدادات</button>
        </div>
      </div>`;
    wireImageField(body.querySelector('[data-k="logo_url"]'), { maxDim: 600 });
    body.querySelector("#save-settings").onclick = async () => {
      const g = k => body.querySelector(`[data-k="${k}"]`).value;
      const payload = {
        scale_barcode_enabled: g("scale_barcode_enabled") === "true",
        scale_barcode_prefix: g("scale_barcode_prefix"),
        scale_value_type: g("scale_value_type"),
        scale_item_digits: Number(g("scale_item_digits") || 7),
        scale_value_digits: Number(g("scale_value_digits") || 5),
        scale_weight_unit: g("scale_weight_unit") || "kg",
        invoice_prefix: g("invoice_prefix") || "INV",
        currency: g("currency") || "EGP",
        default_tax_rate: Number(g("default_tax_rate") || 0),
        default_min_qty: Number(g("default_min_qty") || 0),
        tax_inclusive: g("tax_inclusive") === "true",
        max_discount_pct: Number(g("max_discount_pct") || 0),
        credit_policy: g("credit_policy") || "warn",
        credit_remind_hours: Math.max(1, Math.round(Number(g("credit_remind_value") || 3) * (g("credit_remind_unit") === "hours" ? 1 : 24))),
        allow_negative_stock: g("allow_negative_stock") === "true",
        blind_shift_count: g("blind_shift_count") === "true",
        display_name: g("display_name") || null,
        logo_url: g("logo_url") || null,
        brand_color: g("brand_color") || null,
        accent_color: g("accent_color") || null,
        phone: g("phone") || null,
        address: g("address") || null,
        tax_no: g("tax_no") || null,
        login_note: g("login_note") || null,
        receipt_header: g("receipt_header") || null,
        receipt_phone: g("receipt_phone") || null,
        receipt_address: g("receipt_address") || null,
        receipt_footer: g("receipt_footer") || null,
        paper_width: Number(g("paper_width") || 80),
        cash_round_to: Number(g("cash_round_to") || 0),
        points_per_egp: Number(g("points_per_egp") || 0),
        point_value: Number(g("point_value") || 0)
      };
      try {
        const out = await rest("store_settings", { method: "PATCH", filters: "store_id=eq." + storeKey, body: payload, prefer: "return=representation" });
        cacheSet("store_settings", out || []);
        toast("تم حفظ الإعدادات ✅");
      } catch (e) { toast(e.message, "err"); }
    };
  };

  const drawScreens = () => {
    body.innerHTML = SCREEN_DEFS.map(def => {
      const cur = screenCfgStore(storeKey, def.key);
      return `<div class="panel"><div class="panel-head"><h3>${ic("settings")} ${esc(def.label)}</h3><div class="spacer"></div>
        <button class="btn btn-primary btn-sm" data-save-screen="${def.key}">حفظ</button></div>
        <div class="panel-body" style="padding:16px"><div class="grid2">
          ${def.opts.map(o => {
            const val = cur[o.k] !== undefined ? cur[o.k] : o.def;
            return `<label class="field"><span>${esc(o.label)}</span>
              ${o.options
                ? `<select data-s="${def.key}.${o.k}">${o.options.map(([v, l]) => `<option value="${v}" ${String(val) === v ? "selected" : ""}>${l}</option>`).join("")}</select>`
                : `<select data-s="${def.key}.${o.k}"><option value="true" ${val !== false ? "selected" : ""}>مفعّل</option><option value="false" ${val === false ? "selected" : ""}>موقوف</option></select>`}
            </label>`;
          }).join("")}
        </div></div></div>`;
    }).join("");
    body.querySelectorAll("[data-save-screen]").forEach(b => b.onclick = async () => {
      const key = b.dataset.saveScreen, def = SCREEN_DEFS.find(d => d.key === key), obj = {};
      def.opts.forEach(o => {
        const el = body.querySelector(`[data-s="${key}.${o.k}"]`);
        obj[o.k] = o.options ? el.value : (el.value === "true");
      });
      try {
        const r = await rpc("api_screen_settings_set", { p_screen: key, p_settings: obj, p_store: storeKey || null });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
        await refreshAll(["screen_settings"]);
        try { renderNav(); } catch (e) {}
        try { applyTheme(); } catch (e) {}
        toast("تم حفظ إعدادات " + def.label + " ✅");
      } catch (e) { toast(e.message, "err"); }
    });
  };

  const drawBackup = () => {
    const bcfg = screenCfgStore(storeKey, "backup");
    const autoOn = bcfg.auto !== false;
    const keep = Number(bcfg.keep || 30);
    body.innerHTML = `<div class="panel"><div class="panel-head"><h3>${ic("folder")} نسخة احتياطية</h3></div>
        <div class="panel-body" style="padding:16px">
          <div class="grid2" style="margin-bottom:12px">
            <label class="field"><span>نسخة تلقائية يومية</span><select id="bk-auto">
              <option value="true" ${autoOn ? "selected" : ""}>مفعّلة (كل ٢٤ ساعة — أول دخول في اليوم)</option>
              <option value="false" ${!autoOn ? "selected" : ""}>موقوفة</option></select></label>
            <label class="field"><span>عدد النسخ التلقائية المحفوظة (الافتراضي ٣٠)</span><input id="bk-keep" type="number" min="1" max="90" value="${keep}"></label>
          </div>
          <button class="btn btn-ghost btn-sm" id="bk-savecfg" style="margin-bottom:14px">حفظ إعدادات النسخ التلقائي</button>
          <div class="toolbar" style="margin-bottom:12px">
            <button class="btn btn-primary btn-sm" id="bk-now">نسخة احتياطية الآن (على السيرفر)</button>
            <button class="btn btn-ghost btn-sm" id="bk-download">تنزيل نسخة على الجهاز</button>
          </div>
          <div id="bk-lastauto" class="alert alert-green" style="margin-bottom:10px">جارٍ تحميل حالة النسخ…</div>
          <div id="bk-list"><div class="muted">جارٍ تحميل النسخ…</div></div>
          <div id="bk-warn"></div>
          <p class="muted">النسخة بتشمل كل جداول المحل (أصناف، فواتير، عملاء، خزينة، قيود، مخزون…). النسخة التلقائية بتتعمل <b>أول ما حد يفتح البرنامج</b> بعد ٢٤ ساعة من آخر نسخة — مفيش تشغيل في الخلفية، فلو محدش فتح البرنامج مفيش نسخة.</p>
          <div id="bk-arch"></div>
          ${isSuper ? `<hr style="margin:18px 0;border:0;border-top:1px solid var(--line)">
          <p class="muted">استعادة نسخة على محل جديد: اختر ملف النسخة، واكتب كود واسم المحل الجديد.</p>
          <input type="file" id="bk-file" accept=".json" style="margin-bottom:10px">
          <div class="grid2">
            <label class="field"><span>كود المحل الجديد</span><input id="bk-code" placeholder="SM010"></label>
            <label class="field"><span>اسم المحل الجديد</span><input id="bk-name" placeholder="فرع جديد"></label>
          </div>
          <button class="btn btn-ghost btn-sm" id="bk-restore" disabled>استعادة النسخة</button>` : ""}
        </div></div>`;
    body.querySelector("#bk-savecfg").onclick = async () => {
      try {
        const r = await rpc("api_screen_settings_set", { p_screen: "backup", p_store: storeKey || null,
          p_settings: { auto: body.querySelector("#bk-auto").value === "true", keep: Number(body.querySelector("#bk-keep").value || 14) } });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
        await refreshAll(["screen_settings"]);
        toast("اتحفظ ✅");
      } catch (e) { toast(e.message, "err"); }
    };
    const drawArchived = (rows) => {
      const box = body.querySelector("#bk-arch");
      if (!box) return;
      if (!isSuper || !rows.length) { box.innerHTML = ""; return; }
      box.innerHTML = `<hr style="margin:18px 0;border:0;border-top:1px solid var(--line)">
        <h4 style="margin:0 0 8px">نسخ محلات محذوفة (أرشيف — مش بتتمسح مع المحل)</h4>
        <div class="table-wrap"><table>
        <thead><tr><th>المحل</th><th>تاريخ النسخة</th><th>الحجم</th><th></th></tr></thead>
        <tbody>${rows.map(b => `<tr>
          <td><b dir="ltr">${esc(b.store_code || "—")}</b> ${esc(b.store_name || "")}</td>
          <td>${fmtDT(b.created_at)}</td>
          <td>${num((b.size_bytes || 0) / 1024, 0)} ك.ب</td>
          <td><button class="btn btn-ghost btn-sm" data-bkdl="${esc(b.id)}">تنزيل</button>
              <button class="btn btn-ghost btn-sm" data-bkrs="${esc(b.id)}" data-bkcode="${esc(b.store_code || "")}">استعادة على محل جديد</button></td></tr>`).join("")}</tbody></table></div>`;
      box.querySelectorAll("[data-bkdl]").forEach(btn => btn.onclick = async () => {
        try {
          const data = await rpc("api_backup_get", { p_id: btn.dataset.bkdl });
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "backup-" + (btn.closest("tr").querySelector("b").textContent.trim() || "store") + "-" + today() + ".json";
          document.body.appendChild(a); a.click(); a.remove();
          toast("اتنزلت ✅");
        } catch (e) { toast(e.message, "err"); }
      });
      box.querySelectorAll("[data-bkrs]").forEach(btn => btn.onclick = async () => {
        const oldCode = btn.dataset.bkcode || "OLD";
        const m = modal({
          title: "استعادة نسخة محل محذوف",
          body: `<div class="alert alert-green" style="margin-bottom:10px">النسخة دي لمحل <b dir="ltr">${esc(oldCode)}</b> — هتتعمل على محل جديد بكود واسم جديدين.</div>
            <div class="grid2">
              <label class="field"><span>كود المحل الجديد</span><input id="ar-code" placeholder="SM010" dir="ltr"></label>
              <label class="field"><span>اسم المحل الجديد</span><input id="ar-name" placeholder="فرع جديد"></label>
            </div>`,
          footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="ar-go">استعادة</button>`
        });
        m.body.querySelector("#ar-go").onclick = async () => {
          const code = m.body.querySelector("#ar-code").value.trim().toUpperCase();
          const name = m.body.querySelector("#ar-name").value.trim();
          if (!code || !name) { toast("اكتب الكود والاسم", "err"); return; }
          try {
            const res = await rpc("api_backup_restore_id", { p_id: btn.dataset.bkrs, p_code: code, p_name: name });
            if (!res || !res.ok) throw new Error((res && res.message) || "تعذر الاستعادة");
            m.close();
            toast("تمت الاستعادة ✅ محل " + (res.code || code));
            if (res.temp_password) {
              modal({ title: "بيانات دخول المحل المستعاد",
                body: `<div class="alert alert-amber" style="margin-bottom:10px">اكتب البيانات دي دلوقتي — كلمة السر مش هتظهر تاني.</div>
                  <div class="grid2">
                    <label class="field"><span>كود المحل</span><input readonly value="${esc(res.code || code)}" dir="ltr"></label>
                    <label class="field"><span>اسم المستخدم</span><input readonly value="${esc(res.manager_username || "manager")}" dir="ltr"></label>
                  </div>
                  <label class="field"><span>كلمة السر المؤقتة</span><input readonly value="${esc(res.temp_password)}" dir="ltr"></label>`,
                footer: `<button class="btn btn-primary" data-close>تمام</button>` });
            }
            loadBk();
          } catch (e) { toast(e.message, "err"); }
        };
      });
    };
    const loadBk = async () => {
      const box = body.querySelector("#bk-list");
      try {
        const r = await rpc("api_backup_list", { p_store: storeKey || null });
        const rows = (r && r.rows) || [];
        const lastEl = body.querySelector("#bk-lastauto");
        if (lastEl) {
          lastEl.innerHTML = r && r.last_auto
            ? `آخر نسخة تلقائية: <b>${esc(fmtDT(r.last_auto))}</b> · محفوظ ${num(r.auto_count || 0, 0)} نسخة تلقائية (بيتحفظ آخر ${keep})`
            : "لسه مفيش نسخة تلقائية — هتتعمل أول ما تفتح البرنامج (مرة كل ٢٤ ساعة).";
        }
        const warnEl = body.querySelector("#bk-warn");
        if (warnEl) {
          const lastAny = (r && (r.last_auto || r.last_any)) || null;
          const hrs = lastAny ? (Date.now() - new Date(lastAny).getTime()) / 3600000 : null;
          if (hrs === null) warnEl.innerHTML = `<div class="alert alert-amber" style="margin-bottom:10px">مفيش أي نسخة محفوظة لسه — اعمل نسخة دلوقتي.</div>`;
          else if (hrs > 48) warnEl.innerHTML = `<div class="alert alert-amber" style="margin-bottom:10px">آخر نسخة أقدم من ٤٨ ساعة (${num(hrs / 24, 1)} يوم) — اعمل نسخة احتياطية دلوقتي.</div>`;
          else warnEl.innerHTML = "";
        }
        drawArchived((r && r.archived) || []);
        box.innerHTML = rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>التاريخ</th><th>النوع</th><th>الحجم</th><th></th></tr></thead>
          <tbody>${rows.map(b => `<tr>
            <td>${fmtDT(b.created_at)}</td>
            <td>${(b.kind === "auto" || b.kind === "auto_daily") ? '<span class="badge badge-green">تلقائية يومية</span>' : (b.kind === "pre_reset" ? '<span class="badge badge-amber">قبل تصفير</span>' : '<span class="badge badge-gray">يدوية</span>')}</td>
            <td>${num((b.size_bytes || 0) / 1024, 0)} ك.ب</td>
            <td><button class="btn btn-ghost btn-sm" data-bkdl="${esc(b.id)}">تنزيل</button></td></tr>`).join("")}</tbody></table></div>`
          : `<div class="empty">مفيش نسخ محفوظة على السيرفر — اضغط «نسخة احتياطية الآن»</div>`;
        box.querySelectorAll("[data-bkdl]").forEach(b => b.onclick = async () => {
          try {
            const data = await rpc("api_backup_get", { p_id: b.dataset.bkdl });
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "backup-" + (S.session.store ? S.session.store.code : "store") + "-" + today() + ".json";
            document.body.appendChild(a); a.click(); a.remove();
            toast("اتنزلت ✅");
          } catch (e) { toast(e.message, "err"); }
        });
      } catch (e) { box.innerHTML = `<div class="alert alert-amber">محتاج نت (${esc(e.message)})</div>`; }
    };
    body.querySelector("#bk-now").onclick = async () => {
      try {
        const r = await rpc("api_backup_daily", { p_force: true, p_store: storeKey || null });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر النسخ");
        toast("اتعملت نسخة على السيرفر ✅");
        loadBk();
      } catch (e) { toast(e.message, "err"); }
    };
    loadBk();
    body.querySelector("#bk-download").onclick = async () => {
      try {
        const r = await rpc("api_backup_store", { p_store: storeKey || null });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر إنشاء النسخة");
        const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "backup-" + (storeKey ? storeKey.slice(0, 8) : "store") + "-" + today() + ".json";
        document.body.appendChild(a); a.click(); a.remove();
        toast("تم تنزيل النسخة الاحتياطية ✅");
      } catch (e) { toast(e.message, "err"); }
    };
    if (!isSuper) return;
    let parsed = null;
    body.querySelector("#bk-file").onchange = async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try { parsed = JSON.parse(await f.text()); body.querySelector("#bk-restore").disabled = false; toast("تم قراءة الملف — اكتب كود واسم المحل"); }
      catch (e) { parsed = null; toast("الملف مش نسخة صحيحة", "err"); }
    };
    body.querySelector("#bk-restore").onclick = async () => {
      const code = body.querySelector("#bk-code").value.trim(), name = body.querySelector("#bk-name").value.trim();
      if (!parsed || !code || !name) { toast("اختار الملف واكتب الكود والاسم", "err"); return; }
      const ok = await typedConfirm("استعادة", "هيتم إنشاء محل جديد بالكود " + code + " ونسخ كل بيانات النسخة عليه. العملية مش بتمس المحل الأصلي.", "استعادة");
      if (!ok) return;
      try {
        const r = await rpc("api_restore_store", { p_backup: parsed, p_code: code, p_name: name });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الاستعادة");
        toast("تمت الاستعادة ✅ محل " + r.code);
        // النسخة مش بتضم مستخدمين — بنعرض بيانات دخول المدير اللي اتعمل تلقائيًا
        if (r.temp_password) {
          const mm = modal({
            title: "بيانات دخول المحل المستعاد",
            body: `<div class="alert alert-amber" style="margin-bottom:10px">اكتب البيانات دي دلوقتي — كلمة السر مش هتظهر تاني.</div>
              <div class="grid2">
                <label class="field"><span>كود المحل</span><input readonly value="${esc(r.code)}" dir="ltr"></label>
                <label class="field"><span>اسم المستخدم</span><input readonly value="${esc(r.manager_username || "manager")}" dir="ltr"></label>
              </div>
              <label class="field"><span>كلمة السر المؤقتة</span><input readonly value="${esc(r.temp_password)}" dir="ltr"></label>
              <p class="muted" style="font-size:12px">بعد الدخول، غيّر كلمة السر من الإعدادات ← حسابي، واعمل باقي المستخدمين من شاشة المستخدمين.</p>`,
            footer: `<button class="btn btn-primary" data-close>تمام</button>`
          });
          const copy = mm.body.querySelectorAll("input");
          mm.body.addEventListener("click", () => { try { navigator.clipboard.writeText(r.temp_password); } catch (e) {} });
        }
        await refreshAll(["stores"]);
        route();
      } catch (e) { toast(e.message, "err"); }
    };
  };



  const drawAccount = () => {
    const me = S.session.user || {};
    body.innerHTML = `<div class="panel"><div class="panel-head"><h3>${ic("user")} حسابي</h3></div>
        <div class="panel-body" style="padding:16px">
          <div class="alert alert-green">ده حسابك إنت: <b>${esc(me.full_name || "")}</b> — اسم المستخدم الحالي <b dir="ltr">${esc(me.username || "")}</b>.</div>
          <div class="grid2">
            <label class="field"><span>اسم المستخدم الجديد</span><input id="ac-user" dir="ltr" value="${esc(me.username || "")}"></label>
            <label class="field"><span>كلمة السر الحالية (مطلوبة للتأكيد)</span>
              <div class="pass-row"><input id="ac-cur" type="password" autocomplete="current-password">
                <button type="button" class="icon-btn" data-eye="ac-cur">${ic("eye")}</button></div></label>
            <label class="field"><span>كلمة السر الجديدة (٨ حروف على الأقل)</span>
              <div class="pass-row"><input id="ac-new" type="password" autocomplete="new-password">
                <button type="button" class="icon-btn" data-eye="ac-new">${ic("eye")}</button></div></label>
            <label class="field"><span>تأكيد كلمة السر الجديدة</span>
              <div class="pass-row"><input id="ac-new2" type="password" autocomplete="new-password">
                <button type="button" class="icon-btn" data-eye="ac-new2">${ic("eye")}</button></div></label>
          </div>
          <button class="btn btn-primary" id="ac-save">حفظ التعديلات</button>
          <hr style="margin:20px 0;border:0;border-top:1px solid var(--line)">
          <h3 style="font-size:15px;margin-bottom:8px">كود استعادة كلمة السر</h3>
          <p class="muted" style="margin-bottom:8px">لو نسيت كلمة السر، استخدم الكود ده من صفحة الدخول (صالح ٣٠ دقيقة ومرة واحدة). احفظه في مكان آمن.</p>
          <button class="btn btn-ghost btn-sm" id="ac-recovery">توليد كود استعادة</button>
          <div id="ac-code" style="margin-top:10px"></div>
        </div></div>`;

    body.querySelectorAll("[data-eye]").forEach(b => b.onclick = () => {
      const inp = body.querySelector("#" + b.dataset.eye);
      inp.type = inp.type === "password" ? "text" : "password";
    });
    body.querySelector("#ac-save").onclick = async () => {
      const cur = body.querySelector("#ac-cur").value;
      const nu = body.querySelector("#ac-user").value.trim();
      const n1 = body.querySelector("#ac-new").value;
      const n2 = body.querySelector("#ac-new2").value;
      if (!cur) { toast("اكتب كلمة السر الحالية للتأكيد", "err"); return; }
      if (n1 && n1 !== n2) { toast("كلمة السر الجديدة والتأكيد مش متطابقين", "err"); return; }
      if (n1 && n1.length < 8) { toast("كلمة السر الجديدة لازم ٨ حروف على الأقل", "err"); return; }
      try {
        const r = await rpc("api_account_update", { p_current_password: cur, p_new_username: nu || null, p_new_password: n1 || null });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
        S.session.user.username = nu || S.session.user.username;
        LS.set("sm.session", S.session);
        toast("اتحفظ ✅ — استخدم البيانات الجديدة في الدخول الجاي");
        body.querySelector("#ac-cur").value = ""; body.querySelector("#ac-new").value = ""; body.querySelector("#ac-new2").value = "";
      } catch (e) { toast(e.message, "err"); }
    };
    body.querySelector("#ac-recovery").onclick = async () => {
      try {
        const r = await rpc("api_recovery_code", {});
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التوليد");
        body.querySelector("#ac-code").innerHTML = `<div class="alert alert-amber">الكود: <b dir="ltr" style="font-size:20px;letter-spacing:3px">${esc(r.code)}</b> — صالح ${r.expires_in_minutes} دقيقة. اكتبه في مكان آمن.</div>`;
      } catch (e) { toast(e.message, "err"); }
    };
  };

  const drawSecurity = async () => {
    body.innerHTML = `<div class="panel"><div class="panel-head"><h3>${ic("key")} الأمان</h3></div>
        <div class="panel-body" style="padding:16px">
          <div id="sec-2fa"><div class="muted">جارٍ التحميل…</div></div>
          <hr style="margin:18px 0;border:0;border-top:1px solid var(--line)">
          <h3 style="font-size:15px;margin-bottom:8px">الجلسات المفتوحة</h3>
          <div id="sec-sessions"><div class="muted">جارٍ التحميل…</div></div>
        </div></div>`;

    const draw2fa = () => {
      const on = !!(S.session.user && S.session.user.twofa_enabled);
      const box = body.querySelector("#sec-2fa");
      box.innerHTML = `<div class="row-between" style="align-items:center;gap:10px">
          <div><b>التحقق بخطوتين</b><div class="muted" style="font-size:12px">كود ٦ أرقام من تطبيق مصادقة (Google Authenticator / Authy) مع كلمة السر.</div></div>
          <span class="pill" style="color:${on ? "#0F5132" : "#6B7280"}">${on ? "مفعّل" : "موقوف"}</span>
        </div>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          ${on ? `<button class="btn btn-ghost btn-sm" id="tfa-off">إيقاف التحقق</button>`
               : `<button class="btn btn-primary btn-sm" id="tfa-on">تفعيل التحقق بخطوتين</button>`}
        </div>
        <div id="tfa-setup" style="margin-top:12px"></div>`;
      const onBtn = box.querySelector("#tfa-on");
      if (onBtn) onBtn.onclick = async () => {
        try {
          const r = await rpc("api_2fa_setup", {});
          if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الإعداد");
          box.querySelector("#tfa-setup").innerHTML = `<div class="alert alert-green">امسح الكود بتطبيق المصادقة، وبعدين اكتب الكود اللي هيظهر لتأكيد التفعيل.</div>
            <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
              <div style="background:#fff;padding:6px;border:1px solid var(--line);border-radius:8px">${qrSvg(r.otpauth, 42)}</div>
              <div><div class="muted" style="font-size:12px">أو اكتب المفتاح يدوي:</div>
                <div dir="ltr" style="font-family:monospace;font-weight:700;letter-spacing:1px">${esc(r.secret)}</div></div>
            </div>
            <div class="grid2" style="margin-top:10px">
              <label class="field"><span>كود التطبيق</span><input id="tfa-code" inputmode="numeric" maxlength="6" placeholder="123456"></label>
              <div style="display:flex;align-items:flex-end"><button class="btn btn-primary btn-sm" id="tfa-confirm">تأكيد التفعيل</button></div>
            </div>`;
          box.querySelector("#tfa-confirm").onclick = async () => {
            try {
              const rr = await rpc("api_2fa_enable", { p_code: box.querySelector("#tfa-code").value.trim() });
              if (!rr || !rr.ok) throw new Error((rr && rr.message) || "كود غلط");
              S.session.user.twofa_enabled = true; LS.set("sm.session", S.session);
              toast("التحقق بخطوتين اتفعّل ✅"); draw2fa();
            } catch (e) { toast(e.message, "err"); }
          };
        } catch (e) { toast(e.message, "err"); }
      };
      const offBtn = box.querySelector("#tfa-off");
      if (offBtn) offBtn.onclick = async () => {
        const pwd = prompt("اكتب كلمة السر لإيقاف التحقق بخطوتين:");
        if (!pwd) return;
        try {
          const r = await rpc("api_2fa_disable", { p_password: pwd });
          if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الإيقاف");
          S.session.user.twofa_enabled = false; LS.set("sm.session", S.session);
          toast("اتوقف ✅"); draw2fa();
        } catch (e) { toast(e.message, "err"); }
      };
    };

    const drawSessions = async () => {
      const box = body.querySelector("#sec-sessions");
      try {
        const r = await rpc("api_sessions_list", {});
        const rows = (r && r.rows) || [];
        box.innerHTML = `<div class="table-wrap"><table>
          <thead><tr><th>المستخدم</th><th>الجهاز</th><th>بدأت</th><th>تنتهي</th><th></th></tr></thead>
          <tbody>${rows.map(x => `<tr>
            <td>${esc(x.full_name || x.username || "")}${x.current ? ' <span class="badge badge-green">الجلسة دي</span>' : ""}</td>
            <td>${esc(x.device || "—")}</td>
            <td>${fmtDT(x.created_at)}</td>
            <td>${fmtDT(x.expires_at)}</td>
            <td>${x.current ? "" : `<button class="btn btn-ghost btn-sm" data-revoke="${esc(x.token)}">خروج</button>`}</td></tr>`).join("")}
          </tbody></table></div>
          <button class="btn btn-ghost btn-sm" id="revoke-others" style="margin-top:10px">تسجيل الخروج من كل الأجهزة التانية</button>`;
        box.querySelectorAll("[data-revoke]").forEach(b => b.onclick = async () => {
          try {
            const rr = await rpc("api_session_revoke", { p_token: b.dataset.revoke });
            if (!rr || !rr.ok) throw new Error((rr && rr.message) || "تعذر");
            toast("اتقفلت ✅"); drawSessions();
          } catch (e) { toast(e.message, "err"); }
        });
        box.querySelector("#revoke-others").onclick = async () => {
          try {
            const rr = await rpc("api_session_revoke_others", {});
            if (!rr || !rr.ok) throw new Error((rr && rr.message) || "تعذر");
            toast("اتقفل " + (rr.revoked || 0) + " جلسة ✅"); drawSessions();
          } catch (e) { toast(e.message, "err"); }
        };
      } catch (e) { box.innerHTML = `<div class="alert alert-amber">محتاج نت (${esc(e.message)})</div>`; }
    };

    draw2fa(); drawSessions();
  };

  const drawDanger = () => {
    const GROUPS = [
      { key: "sales", title: "المبيعات", desc: "فواتير البيع ومرتجعاتها وأوامر البيع والعروض، ومعاها حركات المخزون الناتجة عنها." },
      { key: "purchases", title: "المشتريات", desc: "فواتير الشراء ومرتجعاتها وأوامر الشراء وأسعار الموردين، ومعاها حركات المخزون الناتجة عنها." },
      { key: "inventory", title: "المخزون", desc: "الأصناف والفئات والوحدات والباركودات والأرصدة والجرد والتحويلات والباتشات والمحجوز." },
      { key: "parties", title: "العملاء والموردين", desc: "كل العملاء والموردين وتنبيهات الائتمان (لازم معاهم المبيعات والمشتريات لو فيه فواتير)." },
      { key: "finance", title: "المالية", desc: "الخزينة والسندات والشيكات والقيود ومراكز التكلفة وقوائم الأسعار والمصروفات والأصول." },
      { key: "operations", title: "التشغيل", desc: "الورديات والمرفقات والمحجوز، مع إغلاق الفترات وفتح فترة جديدة وتصفير العدادات." },
      { key: "hr", title: "الموظفين والمرتبات", desc: "الموظفين والحضور والمرتبات." }
    ];
    const DETAIL = [
      { key: "d_items", title: "الأصناف", desc: "كل الأصناف بباركوداتها ووحداتها وأرصدتها وأسعارها." },
      { key: "d_units", title: "الوحدات", desc: "وحدات القياس (قطعة/كيلو/لتر…)." },
      { key: "d_categories", title: "الأقسام والفئات", desc: "تصنيفات الأصناف." },
      { key: "d_warehouses", title: "المخازن", desc: "المخازن نفسها (لازم من غير أصناف أو حركات أو ورديات)." },
      { key: "d_accounts", title: "الخزينة والحسابات النقدية", desc: "حسابات الخزينة النقدية." },
      { key: "d_cash", title: "حركات الخزينة", desc: "حركات القبض والصرف على الخزينة." },
      { key: "d_receipts", title: "سندات القبض", desc: "سندات القبض بس." },
      { key: "d_payments", title: "سندات الصرف", desc: "سندات الصرف بس." },
      { key: "d_journal", title: "القيود المحاسبية", desc: "القيود وبنودها (شجرة الحسابات بتفضل)." },
      { key: "d_opening", title: "الأرصدة الافتتاحية", desc: "يصفّر الرصيد الافتتاحي للحسابات والعملاء والموردين." },
      { key: "d_banks", title: "البنوك", desc: "الحسابات اللي نوعها بنك." }
    ];
    const GROUP_DETAILS = {
      inventory: ["d_items", "d_units", "d_categories"],
      finance: ["d_cash", "d_receipts", "d_payments", "d_journal", "d_accounts", "d_banks", "d_opening"]
    };
    const all = GROUPS.concat(DETAIL).map(x => x.key);
    const last = window.__lastReset;
    body.innerHTML = `<div class="alert alert-red"><b>العمليات دي مالهاش رجعة.</b> قبل أي تصفير السيرفر بيعمل <b>نسخة احتياطية كاملة</b> ويحفظها في «النسخ الاحتياطي» — لو النسخة فشلت، التصفير بيترفض. ولازم تكتب كلمة <b>«تصفير»</b> بنفسك. كل عملية بتتسجل في سجل العمليات (مين عملها وامتى).</div>
      ${last ? `<div class="alert alert-green">آخر تصفير: <b>${esc(last.scope)}</b> — اتمسح ${num(last.rows || 0)} صف. النسخة الاحتياطية: <b dir="ltr">${esc((last.backup_id || "").slice(0, 8))}</b> (موجودة في تاب «النسخ الاحتياطي»).</div>` : ""}
      <div class="panel"><div class="panel-head"><h3>${ic("trash")} تصفير بنود مختارة</h3><div class="spacer"></div>
        <span class="pill" id="dz-count">محدد: ٠ من ${num(all.length)}</span></div>
        <div class="panel-body" style="padding:16px">
          <div class="toolbar" style="margin-bottom:12px">
            <button class="btn btn-ghost btn-sm" id="dz-all">تحديد الكل</button>
            <button class="btn btn-ghost btn-sm" id="dz-none">إلغاء الكل</button>
            <div class="spacer"></div>
            <button class="btn btn-danger btn-sm" id="dz-run">تصفير المحدد</button>
          </div>
          <h4 style="margin:6px 0 8px;font-size:13px">بنود مجمّعة</h4>
          <div class="grid2" style="gap:8px">
            ${GROUPS.map(g => `<label class="panel" style="margin:0;cursor:pointer"><div class="panel-body" style="padding:10px 12px;display:flex;gap:10px;align-items:flex-start">
              <input type="checkbox" data-dz="${g.key}" style="margin-top:3px;width:16px;height:16px;flex:0 0 auto">
              <div><b>${esc(g.title)}</b><div class="muted" style="font-size:12px;margin-top:2px">${esc(g.desc)}</div></div></div></label>`).join("")}
          </div>
          <h4 style="margin:14px 0 8px;font-size:13px">بنود تفصيلية</h4>
          <div class="grid2" style="gap:8px">
            ${DETAIL.map(d => `<label class="panel" style="margin:0;cursor:pointer"><div class="panel-body" style="padding:10px 12px;display:flex;gap:10px;align-items:flex-start">
              <input type="checkbox" data-dz="${d.key}" style="margin-top:3px;width:16px;height:16px;flex:0 0 auto">
              <div><b>${esc(d.title)}</b><div class="muted" style="font-size:12px;margin-top:2px">${esc(d.desc)}</div></div></div></label>`).join("")}
          </div>
          <p class="muted" style="margin:12px 0 0;font-size:12px">ملاحظة: «التقارير» مش جدول في قاعدة البيانات — بتتحسب من الفواتير والحركات، فمفيش بند ليها (بتتأثر تلقائيًا لما تصفّر اللي تحتها).</p>
          <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
            <h4 style="margin:0 0 6px;font-size:13px">إصلاح أرقام الخزينة بعد تصفير جزئي</h4>
            <p class="muted" style="margin:0 0 8px;font-size:12px">لو صفّرت الفواتير أو حركات الخزينة لوحدهم، الأرقام ممكن ما تتطابقش. الزرار ده بيعيد بناء حركات الخزينة <b>من الفواتير المسجلة</b> (تحصيل كل فاتورة، وخروج الفواتير الملغية) — مش بيمسح فواتير.</p>
            <button class="btn btn-ghost btn-sm" id="dz-rebuild">إصلاح حركات الخزينة من الفواتير</button>
          </div>
          <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line);display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <span class="muted" style="font-size:12px">مسح كل حاجة مرة واحدة (المستخدمين وإعدادات المحل واللوجو برّه التصفير):</span>
            <button class="btn btn-danger btn-sm" id="dz-everything">تصفير كل حاجة</button>
          </div>
        </div></div>`;

    const boxes = () => Array.from(body.querySelectorAll("[data-dz]"));
    const sync = () => {
      const n = boxes().filter(b => b.checked).length;
      const c = body.querySelector("#dz-count");
      if (c) c.textContent = "محدد: " + num(n) + " من " + num(all.length);
    };
    boxes().forEach(b => b.onchange = () => {
      const key = b.dataset.dz;
      if (GROUP_DETAILS[key]) {
        GROUP_DETAILS[key].forEach(k => { const el = body.querySelector('[data-dz="' + k + '"]'); if (el) el.checked = b.checked; });
      }
      Object.keys(GROUP_DETAILS).forEach(gk => {
        if (GROUP_DETAILS[gk].indexOf(key) > -1) {
          const gEl = body.querySelector('[data-dz="' + gk + '"]');
          if (gEl) gEl.checked = GROUP_DETAILS[gk].every(k => { const e = body.querySelector('[data-dz="' + k + '"]'); return e && e.checked; });
        }
      });
      sync();
    });
    body.querySelector("#dz-all").onclick = () => { boxes().forEach(b => b.checked = true); sync(); };
    body.querySelector("#dz-none").onclick = () => { boxes().forEach(b => b.checked = false); sync(); };
    sync();

    /* تحذيرات الاتساق قبل التأكيد النهائي */
    const askWarnings = (warns) => new Promise(resolve => {
      const hasError = warns.some(w => w.level === "error");
      const m = modal({
        title: hasError ? "التحديد مش هينفع بالشكل ده" : "تحذير قبل التصفير",
        body: `<p class="muted" style="margin:0 0 8px">${hasError ? "فيه تعارض لازم يتصلح الأول:" : "الأرقام مش هتتطابق بعد التصفير ده:"}</p>
          <ul style="margin:0;padding-inline-start:18px;line-height:1.9">
            ${warns.map(w => `<li>${w.level === "error" ? "⛔ " : (w.level === "warn" ? "⚠️ " : "ℹ️ ")}${esc(w.message)}</li>`).join("")}
          </ul>`,
        footer: `<button class="btn btn-ghost" data-no>رجوع</button>
          <button class="btn ${hasError ? "btn-danger" : "btn-primary"}" data-go>${hasError ? "تنفيذ رغم التعارض" : "كمّل"}</button>`
      });
      m.foot.querySelector("[data-no]").onclick = () => { m.close(); resolve(false); };
      m.foot.querySelector("[data-go]").onclick = () => { m.close(); resolve(true); };
    });

    const run = async (scopes, label) => {
      if (!scopes.length) { toast("اختار بند واحد على الأقل", "warn"); return; }
      // فحص الاتساق الأول
      try {
        const c = await rpc("api_store_reset_check", { p_scopes: scopes, p_store: storeKey || null });
        if (c && c.ok && Array.isArray(c.warnings) && c.warnings.length) {
          const go = await askWarnings(c.warnings);
          if (!go) return;
        }
      } catch (e) { /* لو الفحص نفسه فشل، نكمّل بالتأكيد العادي */ }
      const ok = await typedConfirm("تصفير",
        "هيتم تصفير: " + label + "\nعلى المحل المختار.\n\nهتتعمل نسخة احتياطية تلقائيًا الأول، وبعد كده الحذف نهائي.",
        "تنفيذ التصفير");
      if (!ok) return;
      const btn = body.querySelector("#dz-run");
      if (btn) { btn.disabled = true; btn.textContent = "بيتنفذ…"; }
      try {
        const r = await rpc("api_store_reset_many", { p_scopes: scopes, p_word: "تصفير", p_store: storeKey || null });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التنفيذ");
        window.__lastReset = { scope: label, rows: r.rows, backup_id: r.backup_id };
        await refreshAll(["items", "item_stock", "item_barcodes", "item_units", "customers", "suppliers", "sales", "purchases",
          "periods", "screen_settings", "warehouses", "units", "categories", "store_settings", "stock_moves", "shifts", "cash_movements"]);
        toast("تم التصفير ✅ — نسخة احتياطية محفوظة");
        drawDanger();
      } catch (e) {
        toast(errMsg(e, "تعذر التنفيذ"), "err");
        if (btn) { btn.disabled = false; btn.textContent = "تصفير المحدد"; }
      }
    };

    body.querySelector("#dz-run").onclick = () => {
      const keys = boxes().filter(b => b.checked).map(b => b.dataset.dz);
      const titles = keys.map(k => (GROUPS.find(g => g.key === k) || DETAIL.find(d => d.key === k) || {}).title).filter(Boolean);
      run(keys, titles.join(" + ") || "—");
    };
    const rebuildBtn = body.querySelector("#dz-rebuild");
    if (rebuildBtn) rebuildBtn.onclick = async () => {
      const ok = await typedConfirm("إصلاح الخزينة",
        "هيتم حذف حركات الخزينة المرتبطة بالفواتير وإعادة بنائها من الفواتير المسجلة.\nالفواتير نفسها مش هتتغير.\n\nتحب نكمّل؟", "إصلاح");
      if (!ok) return;
      rebuildBtn.disabled = true; rebuildBtn.textContent = "بيصلّح…";
      try {
        const r = await rpc("api_rebuild_cash_from_sales", { p_store: storeKey || null });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الإصلاح");
        await refreshAll(["cash_movements", "sales"]);
        toast("تم الإصلاح ✅ اتشال " + num(r.removed || 0, 0) + " حركة واتبنى " + num(r.inserted || 0, 0) + " — صافي الخزينة " + money(r.net || 0));
        drawDanger();
      } catch (e) {
        toast(errMsg(e, "تعذر الإصلاح"), "err");
        rebuildBtn.disabled = false; rebuildBtn.textContent = "إصلاح حركات الخزينة من الفواتير";
      }
    };

    body.querySelector("#dz-everything").onclick = () => run(["everything"], "كل حاجة");
  };

  const draw = tab => {
    if (tab === "screens") drawScreens();
    else if (tab === "print") renderPrintTab(body, storeKey);
    else if (tab === "account") drawAccount();
    else if (tab === "security") drawSecurity();
    else if (tab === "backup") drawBackup();
    else if (tab === "danger") drawDanger();
    else drawGeneral();
  };
  mount.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
    mount.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("active", x === b));
    draw(b.dataset.tab);
  });
  const sel = mount.querySelector("#st-store");
  if (sel) sel.onchange = () => { LS.set("sm.adminStore", sel.value); renderSettings(mount); };
  draw("general");
}

/* ---------- تشغيل ---------- */
document.addEventListener("DOMContentLoaded", async () => {
  initLogin();
  try { restoreSession(); } catch (e) {}
  window.addEventListener("hashchange", route);
  // الحالة الحقيقية بتيجي من refreshAll؛ navigator.onLine مش موثوق في بعض المتصفحات
  setNet(true);
  if (S.session && S.session.token) {
    try {
      const me = await rpc("api_me", {});
      if (me && me.ok) { S.session.user = me.user; S.session.store = me.store; await bootApp(); return; }
    } catch (e) { /* أوفلاين: ندخل بالكاش */ }
    if (!navigator.onLine && S.session.store) { await bootApp(); return; }
    LS.del("sm.session"); S.session = null;
  }
  $("#login-screen").classList.remove("hidden");
  $("#app").classList.add("hidden");
});



/* ===== هوية المحل: ألوان ولوجو واسم ===== */
function applyBranding() {
  const st = (cacheGet("store_settings") || [])[0] || {};
  const base = st.brand_color || "#0B3D2E";
  const root = document.documentElement;
  const shade = (hex, f) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
    return "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");
  };
  root.style.setProperty("--green-900", shade(base, -0.45));
  root.style.setProperty("--green-800", base);
  root.style.setProperty("--green-700", shade(base, 0.08));
  root.style.setProperty("--green-600", shade(base, 0.18));
  root.style.setProperty("--green-100", shade(base, 0.86));
  root.style.setProperty("--green-50", shade(base, 0.94));
  if (st.accent_color) root.style.setProperty("--amber", st.accent_color);
  const isOwner = !S.session.store || (S.session.user && S.session.user.role === "super_admin");
  const name = isOwner ? (CFG.APP_NAME || "El yaqeen ERP system") : (st.display_name || (S.session.store ? S.session.store.name : ""));
  document.title = isOwner ? name : (name + " — " + (CFG.APP_NAME || "El yaqeen ERP system"));
  const sn = document.getElementById("side-store-name");
  // الأدمن الأعلى وهو مختار محل: الشريط الجانبي يقول اسم المحل مش اسم البراند
  const adminStore = isOwner && isSuperAdmin() && S.session.store;
  if (sn) sn.textContent = adminStore ? S.session.store.name : name;
  const sc = document.getElementById("side-store-code");
  if (sc && isOwner) sc.textContent = adminStore ? "كود: " + S.session.store.code + " — نسخة المالك" : "نسخة المالك";
  const mark = document.getElementById("brand-mark-sm");
  if (mark && st.logo_url) mark.innerHTML = `<img src="${esc(st.logo_url)}" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:8px">`;
}

/* ===== جرس النواقص ===== */
function lowStockItems() {
  const s = (cacheGet("store_settings") || [])[0] || {};
  const defMin = Number(s.default_min_qty || 0);
  const excluded = JSON.parse(localStorage.getItem("sm.lowExcluded") || "[]");
  const st = cacheGet("item_stock");
  return cacheGet("items").filter(i => {
    if (excluded.includes(i.id)) return false;
    const min = Number(i.min_qty || 0) || defMin;
    if (!min) return false;
    const q = st.filter(x => x.item_id === i.id).reduce((a, x) => a + Number(x.qty || 0), 0);
    return q <= min;
  });
}

function renderLowBell() {
  const bell = document.getElementById("low-bell");
  if (!bell) return;
  const low = lowStockItems();
  bell.style.display = S.session && S.session.store ? "" : "none";
  bell.innerHTML = `<span class="bell-ic">${ic("alert", 18)}</span>${low.length ? `<span class="bell-count">${low.length}</span>` : ""}`;
  bell.title = low.length ? `${low.length} صنف تحت حد الطلب` : "مفيش نواقص";
  bell.onclick = () => { location.hash = "#/lowstock"; };
  if (low.length && !sessionStorage.getItem("sm.lowBanner")) {
    sessionStorage.setItem("sm.lowBanner", "1");
    toast(`${low.length} صنف تحت حد الطلب — افتح «النواقص وطلب الشراء»`, "warn");
  }
}

/* تبديل سريع بالـPIN على نفس الجهاز */
function openPinSwitch() {
  const m = modal({
    title: "تبديل كاشير",
    body: `<p class="muted">اكتب PIN الكاشير اللي هيستلم الجهاز.</p>
      <label class="field"><span>PIN</span><input id="pin-in" type="password" inputmode="numeric" autocomplete="off"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-ok>دخول</button>`
  });
  const inp = m.body.querySelector("#pin-in");
  setTimeout(() => inp.focus(), 60);
  const go = async () => {
    const pin = inp.value.trim();
    if (!pin) return;
    try {
      const r = await rpc("api_pin_login", { p_pin: pin, p_store_code: S.session && S.session.store ? S.session.store.code : null });
      if (!r || !r.ok) throw new Error((r && r.message) || "PIN غلط");
      LS.set("sm.session", { token: r.token, user: r.user, store: r.store });
      if (r.store && r.store.id) LS.set("sm.store_id", r.store.id);
      LS.set("sm.warehouse", r.warehouse_id);
      m.close();
      toast("أهلاً " + (r.user.full_name || ""));
      setTimeout(() => location.reload(), 400);
    } catch (e) { toast(e.message, "err"); }
  };
  m.foot.querySelector("[data-ok]").onclick = go;
  inp.onkeydown = (e) => { if (e.key === "Enter") go(); };
}

/* بحث شامل في النظام كله */
function initGlobalSearch() {
  const inp = $("#global-search"), box = $("#global-results");
  if (!inp || !box) return;
  let t = null;
  const hide = () => { box.style.display = "none"; };
  const draw = async (q) => {
    const term = (q || "").trim();
    if (term.length < 2) { hide(); return; }
    const items = (cacheGet("items") || []).filter(i => i.name.includes(term) || (i.code || "").includes(term)).slice(0, 6);
    const custs = (cacheGet("customers") || []).filter(c => c.name.includes(term)).slice(0, 4);
    const sups = (cacheGet("suppliers") || []).filter(c => c.name.includes(term)).slice(0, 4);
    let docs = [];
    try {
      const s = await rest("sales", { filters: "store_id=eq." + storeId() + "&invoice_no=ilike.*" + encodeURIComponent(term) + "*", limit: 5 });
      const p = await rest("purchases", { filters: "store_id=eq." + storeId() + "&invoice_no=ilike.*" + encodeURIComponent(term) + "*", limit: 5 });
      docs = [...(s || []).map(x => ({ ...x, kind: "sale" })), ...(p || []).map(x => ({ ...x, kind: "purchase" }))];
    } catch (e) { /* أوفلاين */ }
    const row = (label, sub, href) => `<a href="${href}" class="gr-row" style="display:flex;justify-content:space-between;gap:8px;padding:9px 12px;border-bottom:1px solid var(--line);text-decoration:none;color:inherit">
      <span>${esc(label)}</span><span class="muted" style="font-size:12px">${esc(sub)}</span></a>`;
    const html = [
      items.length ? `<div class="nav-group">أصناف</div>` + items.map(i => row(i.name, money(i.sale_price), "#/items/" + i.id)).join("") : "",
      custs.length ? `<div class="nav-group">عملاء</div>` + custs.map(c => row(c.name, "عميل", "#/customers")).join("") : "",
      sups.length ? `<div class="nav-group">موردين</div>` + sups.map(c => row(c.name, "مورد", "#/suppliers")).join("") : "",
      docs.length ? `<div class="nav-group">مستندات</div>` + docs.map(d => row(d.invoice_no, d.kind === "sale" ? "فاتورة بيع " + money(d.total) : "فاتورة شراء " + money(d.total), "#/documents")).join("") : ""
    ].join("");
    box.innerHTML = html || `<div class="empty" style="padding:16px">مفيش نتائج</div>`;
    box.style.display = "";
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(() => draw(inp.value), 250); };
  inp.onfocus = () => { if (inp.value.trim().length >= 2) draw(inp.value); };
  document.addEventListener("click", (e) => {
    if (!box.contains(e.target) && e.target !== inp) hide();
  });
}

/* PWA — تسجيل service worker للأوفلاين */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
      reg.update().catch(() => {});
      // فحص دوري لملف الـSW نفسه (كل ساعة) — عشان أي تعديل يوصل من غير ما المستخدم يعمل حاجة
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    }).catch(() => { /* تجاهل */ });
  });
}
