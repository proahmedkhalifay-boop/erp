/* app.js — التشغيل، التنقل، لوحة التحكم، الإعدادات */
const NAV = [
  { group: "الرئيسية" },
  { id: "dashboard", label: "لوحة التحكم", icon: "home" },
  { group: "البيع والشراء" },
  { id: "pos", label: "الكاشير", icon: "cart", roles: ["super_admin","store_manager","cashier"] },
  { id: "pricecheck", label: "فحص سعر", icon: "search", roles: ["super_admin","store_manager","cashier","warehouse"] },
  { id: "purchases", label: "فاتورة مشتريات", icon: "truck", roles: ["super_admin","store_manager","warehouse"] },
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
  { id: "admin-plans", label: "الباقات", icon: "card", roles: ["super_admin"] }
];

async function bootApp() {
  if (!S.session) return;
  const me = S.session.user;
  $("#login-screen").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#side-store-name").textContent = S.session.store ? S.session.store.name : "لوحة الأدمن";
  $("#side-store-code").textContent = S.session.store ? "كود: " + S.session.store.code : "أحمد — الأدمن الأعلى";
  $("#user-name").textContent = me.full_name;
  $("#user-role").textContent = ROLE_LABELS[me.role] || me.role;
  $("#user-avatar").textContent = (me.full_name || "أ").trim().charAt(0);
  $("#wh-pill").textContent = "المخزن: " + (warehouseName() || "—");
  $("#wh-pill").style.display = S.session.store ? "" : "none";
  setNet(S.online);

  $("#brand-mark").innerHTML = ic("cart", 26);
  $("#brand-mark-sm").innerHTML = ic("cart", 20);
  renderNav();
  $("#logout").onclick = logout;
  const pinBtn = $("#pin-switch");
  if (pinBtn) pinBtn.onclick = openPinSwitch;
  $("#menu-toggle").innerHTML = ic("menu", 20);
  $("#menu-toggle").onclick = () => $("#sidebar").classList.toggle("open");
  $("#wh-pill").onclick = chooseWarehouse;
  renderLowBell();
  initGlobalSearch();
  try { printApply(); } catch (e) {}

  // ارسم فورًا من الكاش (أوفلاين أولًا) وبعدين حدّث في الخلفية
  if (location.hash) route(); else location.hash = "#/dashboard";
  refreshAll().then(() => {
    $("#wh-pill").textContent = "المخزن: " + (warehouseName() || "—");
    route();
  }).catch(() => {});
  setTimeout(renderOutboxBadge, 100);
}

function warehouseName() {
  const w = cacheGet("warehouses").find(x => x.id === S.warehouseId);
  return w ? w.name : "";
}

const NAV_PERM = {
  pos: "pos.sell", salesdocs: "pos.sell", availability: "pos.sell", "return-sale": "returns.sale", "return-purchase": "returns.purchase",
  purchases: "purchases.create", "purchase-orders": "purchases.create", reports: "reports.view", stocktake: "stocktake.do",
  cash: "cash.vouchers", accounts: "cash.vouchers", settings: "settings.manage",
  periods: "reports.view", documents: "docs.edit", prices: "items.price", promotions: "items.price", transfers: "stocktake.do", audit: "reports.view", recurring: "cash.vouchers", bank: "cash.vouchers"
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
  const shown = NAV.filter(n => !n.roles || n.roles.includes(role))
    .filter(n => !NAV_PERM[n.id] || can(NAV_PERM[n.id]));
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

function route() {
  if (!S.session) return;
  const raw = (location.hash || "#/dashboard").replace("#/", "");
  const key = raw.split("/")[0];
  const param = raw.split("/")[1] || null;
  const role = S.session.user.role;
  $("#sidebar").classList.remove("open");
  $("#nav").querySelectorAll("a[data-id]").forEach(a => a.classList.toggle("active", a.dataset.id === key));
  const page = $("#page");
  page.innerHTML = "";
  if (NAV_PERM[key] && !can(NAV_PERM[key])) {
    page.innerHTML = `<div class="panel"><div class="panel-body" style="padding:40px;text-align:center">
      <h3 style="margin-bottom:8px">غير مسموح</h3>
      <p class="muted">مالكش صلاحية الوصول للشاشة دي. كلّم مدير المحل لو محتاجها.</p></div></div>`;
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
    salesdocs: ["عروض الأسعار وأوامر البيع", "عرض سعر → أمر بيع → فاتورة، مع حجز الكميات"],
    availability: ["المتاح والمحجوز", "الموجود ناقص المحجوز في أوامر البيع المؤكدة"],
    "return-sale": ["مرتجع بيع", "إرجاع صنف من عميل"],
    "return-purchase": ["مرتجع شراء", "إرجاع صنف لمورد"],
    stocktake: ["الجرد", "فعلي مقابل دفتري واعتماد المدير"],
    documents: ["المستندات", "كل الفواتير والسندات في سجل واحد — بحث وفلترة وإلغاء"],
    lowstock: ["النواقص وطلب الشراء", "أصناف تحت حد الطلب وقائمة طلب شراء للطباعة"],
    cash: ["الخزينة والمصروفات", "حركة الخزينة وتقفيل اليوم"],
    reports: ["التقارير", "كل التقارير في مكان واحد — كل تقرير بصفحة تفاصيل وطباعة وتصدير"],
    alerts: ["إشعارات الاستحقاقات", "متأخرات العملاء، مستحقات الموردين، اعتمادات، وباتشات قرب الانتهاء"],
    periods: ["الفترات المالية", "فتح وتقفيل الفترات"],
    users: ["المستخدمين", "الصلاحيات والأدوار"],
    settings: ["الإعدادات", "باركود الميزان، العملة، الفواتير"],
    accounts: ["الحسابات والسندات", "أرصدة الحسابات وسندات القبض والصرف"],
    "admin-stores": ["المحلات", "إدارة كل المحلات على النظام"],
    "admin-plans": ["الباقات", "حدود المستخدمين والمخازن"]
  };
  const t = titles[key] || ["—", "—"];
  const CTX = { pos: "sale", purchases: "sale", "return-sale": "return", "return-purchase": "return" };
  document.body.dataset.ctx = CTX[key] || "";
  $("#page-title").textContent = t[0];
  $("#page-sub").textContent = t[1];

  if (key === "dashboard") return renderDashboard(page);
  if (key === "pos") return renderPOS(page);
  if (key === "pricecheck") return renderPriceCheck(page);
  if (key === "purchases") return renderInvoiceScreen(page, "purchase");
  if (key === "purchase-orders") return renderPurchaseOrders(page);
  if (key === "salesdocs") return renderSalesDocs(page);
  if (key === "availability") return renderAvailability(page);
  if (key === "return-sale") return renderInvoiceScreen(page, "return_sale");
  if (key === "return-purchase") return renderInvoiceScreen(page, "return_purchase");
  if (key === "stocktake") return renderStocktake(page);
  if (key === "cash") return renderCash(page);
  if (key === "recurring") return renderRecurring(page);
  if (key === "cost-centers") return renderList("cost_centers", page);
  if (key === "alerts") return renderAlerts(page);
  if (key === "bank") return renderBankRecon(page);
  if (key === "reports") return param ? renderReportDetail(page, param) : renderReportsHub(page);
  if (key === "periods") return renderPeriods(page);
  if (key === "items") { renderItems(page); if (param) openItem(param, () => route()); return; }
  if (ENTITIES[key]) return renderList(key, page);
  if (key === "users") return openUsers(null);
  if (key === "settings") return renderSettings(page);
  if (key === "audit") return renderAudit(page);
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
  const today = new Date().toLocaleDateString("en-CA");
  const todaysSales = cacheGet("sales").filter(x => x.status === "posted" && String(x.sale_date || "").slice(0, 10) === today);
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
    ${!S.online ? `<div class="alert alert-amber">أوفلاين — كل تعديل بيتسجل على الجهاز ويتزامن لوحده لما النت يرجع.</div>` : ""}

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
    { k: "show_zero_stock", label: "إظهار الأصناف اللي مخزونها صفر", def: true }
  ]},
  { key: "invoices", label: "المشتريات والمرتجعات", opts: [
    { k: "default_paid_full", label: "المدفوع = الإجمالي افتراضيًا", def: false }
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
        allow_negative_stock: g("allow_negative_stock") === "true",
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
        toast("تم حفظ إعدادات " + def.label + " ✅");
      } catch (e) { toast(e.message, "err"); }
    });
  };

  const drawBackup = () => {
    body.innerHTML = `<div class="panel"><div class="panel-head"><h3>${ic("folder")} نسخة احتياطية</h3></div>
        <div class="panel-body" style="padding:16px">
          <p class="muted">تنزيل نسخة كاملة من بيانات المحل (أصناف، فواتير، مرتجعات، خزينة، سندات، فترات، إعدادات) في ملف واحد.</p>
          <button class="btn btn-primary btn-sm" id="bk-download">تنزيل نسخة احتياطية</button>
          ${isSuper ? `<hr style="margin:18px 0;border:0;border-top:1px solid var(--line)">
          <p class="muted">استعادة نسخة على محل جديد: اختر ملف النسخة، واكتب كود واسم المحل الجديد.</p>
          <input type="file" id="bk-file" accept=".json" style="margin-bottom:10px">
          <div class="grid2">
            <label class="field"><span>كود المحل الجديد</span><input id="bk-code" placeholder="SM010"></label>
            <label class="field"><span>اسم المحل الجديد</span><input id="bk-name" placeholder="فرع جديد"></label>
          </div>
          <button class="btn btn-ghost btn-sm" id="bk-restore" disabled>استعادة النسخة</button>` : ""}
        </div></div>`;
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
        await refreshAll(["stores"]);
        route();
      } catch (e) { toast(e.message, "err"); }
    };
  };

  const drawDanger = () => {
    const actions = [
      { mode: "sales", title: "تصفير عمليات البيع والشراء", desc: "يمسح فواتير البيع والمشتريات والمرتجعات، ويشيل تأثيرها من المخزون والخزينة. الأصناف والعملاء والموردين بيفضلوا.", btn: "تصفير البيع والشراء" },
      { mode: "items", title: "تصفير المخازن والأصناف", desc: "يمسح كل الأصناف بباركوداتها ووحداتها وكمياتها وجردها. الفواتير المرتبطة بتتمسح معاها.", btn: "تصفير الأصناف" },
      { mode: "qty", title: "تصفير الكميات", desc: "يرجّع كل أرصدة المخزون صفر ويمسح حركات المخزون. الأصناف وفواتيرها بتفضل زي ما هي.", btn: "تصفير الكميات" },
      { mode: "money", title: "تصفير الحركات والحسابات", desc: "يمسح حركات الخزينة والمصروفات، ويصفّر مديونيات العملاء والموردين (الفواتير بتفضل).", btn: "تصفير الحسابات" },
      { mode: "everything", title: "تصفير كل حاجة", desc: "كل اللي فوق مع بعض: المبيعات والمشتريات والمرتجعات، الأصناف والكميات والجرد، العملاء والموردين وحساباتهم، الخزينة والمصروفات، حركات المخزون، والفترات المالية. المحل ومستخدمينه وإعداداته ومخازنه بتفضل موجودة.", btn: "تصفير كل حاجة" }
    ];
    body.innerHTML = `<div class="alert alert-red">العمليات دي مالهاش رجعة، ومحتاجة تأكيد كتابة. المحل نفسه ومستخدمينه وإعداداته مش بيتأثروا.</div>` +
      actions.map(a => `<div class="panel"><div class="panel-head"><h3>${esc(a.title)}</h3><div class="spacer"></div>
        <button class="btn btn-danger btn-sm" data-danger="${a.mode}">${esc(a.btn)}</button></div>
        <div class="panel-body" style="padding:16px"><p class="muted">${esc(a.desc)}</p></div></div>`).join("");
    body.querySelectorAll("[data-danger]").forEach(b => b.onclick = async () => {
      const mode = b.dataset.danger;
      const ok = await typedConfirm("تصفير", "هيتم تنفيذ: " + b.textContent.trim() + " على المحل المختار. الإجراء نهائي.", "تنفيذ");
      if (!ok) return;
      try {
        const r = await rpc("api_admin_reset_store", { p_store: storeKey, p_mode: mode });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التنفيذ");
        await refreshAll(["items", "item_stock", "item_barcodes", "item_units", "customers", "suppliers", "sales", "purchases", "periods", "screen_settings", "warehouses", "units", "categories", "store_settings"]);
        toast("تم التنفيذ ✅");
        route();
      } catch (e) { toast(e.message, "err"); }
    });
  };

  const draw = tab => {
    if (tab === "screens") drawScreens();
    else if (tab === "print") renderPrintTab(body, storeKey);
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
    navigator.serviceWorker.register("sw.js").catch(() => { /* تجاهل */ });
  });
}
