/* app.js — التشغيل، التنقل، لوحة التحكم، الإعدادات */
const NAV = [
  { group: "الرئيسية" },
  { id: "dashboard", label: "لوحة التحكم", icon: "home" },
  { group: "البيع والشراء" },
  { id: "pos", label: "الكاشير", icon: "cart", roles: ["super_admin","store_manager","cashier"] },
  { id: "purchases", label: "فاتورة مشتريات", icon: "truck", roles: ["super_admin","store_manager","warehouse"] },
  { id: "return-sale", label: "مرتجع بيع", icon: "receipt", roles: ["super_admin","store_manager","cashier"] },
  { id: "return-purchase", label: "مرتجع شراء", icon: "receipt", roles: ["super_admin","store_manager","warehouse"] },
  { group: "المخزون" },
  { id: "items", label: "الأصناف", icon: "box" },
  { id: "stocktake", label: "الجرد", icon: "chart", roles: ["super_admin","store_manager","warehouse"] },
  { id: "warehouses", label: "المخازن", icon: "store", roles: ["super_admin","store_manager"] },
  { id: "categories", label: "الأقسام", icon: "folder", roles: ["super_admin","store_manager","warehouse"] },
  { id: "units", label: "الوحدات", icon: "scale", roles: ["super_admin","store_manager"] },
  { group: "الحسابات والتقارير" },
  { id: "cash", label: "الخزينة والمصروفات", icon: "wallet", roles: ["super_admin","store_manager","accountant"] },
  { id: "reports", label: "التقارير", icon: "chart", roles: ["super_admin","store_manager","accountant"] },
  { id: "periods", label: "الفترات المالية", icon: "card", roles: ["super_admin","store_manager","accountant"] },
  { group: "البيانات" },
  { id: "customers", label: "العملاء", icon: "users", roles: ["super_admin","store_manager","cashier","accountant"] },
  { id: "suppliers", label: "الموردين", icon: "truck", roles: ["super_admin","store_manager","warehouse"] },
  { group: "الإدارة" },
  { id: "users", label: "المستخدمين", icon: "user", roles: ["super_admin", "store_manager"] },
  { id: "settings", label: "الإعدادات", icon: "settings", roles: ["super_admin", "store_manager"] },
  { id: "admin-stores", label: "المحلات", icon: "buildings", roles: ["super_admin"] },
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
  $("#menu-toggle").innerHTML = ic("menu", 20);
  $("#menu-toggle").onclick = () => $("#sidebar").classList.toggle("open");
  $("#wh-pill").onclick = chooseWarehouse;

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

function renderNav() {
  const role = S.session.user.role;
  $("#nav").innerHTML = NAV.filter(n => !n.roles || n.roles.includes(role)).map(n => {
    if (n.group) return `<div class="nav-group">${esc(n.group)}</div>`;
    if (n.soon) return `<a class="soon" data-soon="${esc(n.label)}" href="javascript:void(0)">${ic(n.icon)} <span>${esc(n.label)}</span>
      <span class="badge badge-amber" style="margin-inline-start:auto">قريب</span></a>`;
    return `<a href="#/${n.id}" data-id="${n.id}">${ic(n.icon)} <span>${esc(n.label)}</span></a>`;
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
    "return-sale": ["مرتجع بيع", "إرجاع صنف من عميل"],
    "return-purchase": ["مرتجع شراء", "إرجاع صنف لمورد"],
    stocktake: ["الجرد", "فعلي مقابل دفتري واعتماد المدير"],
    cash: ["الخزينة والمصروفات", "حركة الخزينة وتقفيل اليوم"],
    reports: ["التقارير", "مبيعات، الأكثر مبيعًا، أرباح، مخزون، حركة صنف"],
    periods: ["الفترات المالية", "فتح وتقفيل الفترات"],
    users: ["المستخدمين", "الصلاحيات والأدوار"],
    settings: ["الإعدادات", "باركود الميزان، العملة، الفواتير"],
    "admin-stores": ["المحلات", "إدارة كل المحلات على النظام"],
    "admin-plans": ["الباقات", "حدود المستخدمين والمخازن"]
  };
  const t = titles[key] || ["—", "—"];
  $("#page-title").textContent = t[0];
  $("#page-sub").textContent = t[1];

  if (key === "dashboard") return renderDashboard(page);
  if (key === "pos") return renderPOS(page);
  if (key === "purchases") return renderInvoiceScreen(page, "purchase");
  if (key === "return-sale") return renderInvoiceScreen(page, "return_sale");
  if (key === "return-purchase") return renderInvoiceScreen(page, "return_purchase");
  if (key === "stocktake") return renderStocktake(page);
  if (key === "cash") return renderCash(page);
  if (key === "reports") return renderReports(page);
  if (key === "periods") return renderPeriods(page);
  if (key === "items") { renderItems(page); if (param) openItem(param, () => route()); return; }
  if (ENTITIES[key]) return renderList(key, page);
  if (key === "users") return openUsers(null);
  if (key === "settings") return renderSettings(page);
  if (key === "admin-stores") return renderAdminStores(page);
  if (key === "admin-plans") return renderAdminPlans(page);
  renderDashboard(page);
}

/* ---------- لوحة التحكم ---------- */
function renderDashboard(mount) {
  const items = cacheGet("items"), whs = cacheGet("warehouses"), cust = cacheGet("customers"), sup = cacheGet("suppliers");
  const bcs = cacheGet("item_barcodes");
  const noBarcode = items.filter(i => !bcs.some(b => b.item_id === i.id));
  const lowMin = items.filter(i => Number(i.min_qty || 0) > 0);
  mount.innerHTML = `
    <div class="cards">
      <div class="card stat"><span class="label">الأصناف</span><span class="value">${items.length}</span><span class="hint">${bcs.length} باركود مسجل</span></div>
      <div class="card stat"><span class="label">المخازن</span><span class="value">${whs.length}</span><span class="hint">${esc(warehouseName() || "اختر مخزن")}</span></div>
      <div class="card stat"><span class="label">العملاء</span><span class="value">${cust.length}</span><span class="hint">أرصدة افتتاحية</span></div>
      <div class="card stat"><span class="label">الموردين</span><span class="value">${sup.length}</span><span class="hint">حسابات الموردين</span></div>
    </div>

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
        <a class="btn btn-ghost btn-sm" href="#/settings">تعديل الإعدادات</a>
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
function renderSettings(mount) {
  const s = (cacheGet("store_settings") || [])[0] || {};
  mount.innerHTML = `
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
        </div>
        <button class="btn btn-primary" id="save-settings">حفظ الإعدادات</button>
      </div>
    </div>`;

  mount.querySelector("#save-settings").onclick = async () => {
    const g = k => mount.querySelector(`[data-k="${k}"]`).value;
    const payload = {
      scale_barcode_enabled: g("scale_barcode_enabled") === "true",
      scale_barcode_prefix: g("scale_barcode_prefix"),
      scale_value_type: g("scale_value_type"),
      scale_item_digits: Number(g("scale_item_digits") || 7),
      scale_value_digits: Number(g("scale_value_digits") || 5),
      scale_weight_unit: g("scale_weight_unit") || "kg",
      invoice_prefix: g("invoice_prefix") || "INV",
      currency: g("currency") || "EGP",
      default_tax_rate: Number(g("default_tax_rate") || 0)
    };
    try {
      const out = await rest("store_settings", {
        method: "PATCH", filters: "store_id=eq." + storeId(), body: payload, prefer: "return=representation"
      });
      cacheSet("store_settings", out || []);
      toast("تم حفظ الإعدادات ✅");
    } catch (e) { toast(e.message, "err"); }
  };
}

/* ---------- تشغيل ---------- */
document.addEventListener("DOMContentLoaded", async () => {
  initLogin();
  window.addEventListener("hashchange", route);
  setNet(navigator.onLine);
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
