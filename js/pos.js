/* pos.js — الكاشير: بحث/باركود، سلة، خصم، دفع، طباعة، ويعمل أوفلاين */
const CART = { lines: [], discount: 0, addition: 0, adjKind: "discount", customerId: null, method: "cash" };
const POS = { cat: "", paidOverride: null };

function posClear() {
  CART.lines = []; CART.discount = 0; CART.addition = 0; CART.adjKind = "discount"; CART.discountType = "amount"; CART.discountValue = 0; CART.additionType = "amount"; CART.additionValue = 0;
  CART.customerId = null; CART.method = "cash"; CART.opId = null;
  POS.redeem = 0; POS.fromDoc = null; POS.fromDocNo = null;
}

function stockOf(itemId) {
  const rows = cacheGet("item_stock").filter(s => s.item_id === itemId);
  return rows.reduce((a, r) => a + Number(r.qty || 0), 0);
}

function unitName(id) { const u = cacheGet("units").find(x => x.id === id); return u ? u.name : ""; }

function roundCash(v) {
  const cfg = (cacheGet("store_settings") || [])[0] || {};
  const step = Number(cfg.cash_round_to || 0);
  if (!step) return { total: Math.round(v * 100) / 100, rounding: 0 };
  const rounded = Math.round(v / step) * step;
  return { total: Math.round(rounded * 100) / 100, rounding: Math.round((rounded - v) * 100) / 100 };
}

function cartTotals() {
  const sub = CART.lines.reduce((a, l) => a + (l.qty * l.unit_price - l.discount), 0);
  const adj = Number(CART.adjKind === "addition" ? (CART.addition || 0) : (CART.discount || 0));
  const total = Math.max(0, sub + (CART.adjKind === "addition" ? adj : -adj));
  return { sub: Math.round(sub * 100) / 100, total: Math.round(total * 100) / 100 };
}

function renderPOS(mount) {
  refreshPrintSettingsSoon();
  // لو الأصناف لسه ما اتحملتش (أول دخول أو نت بطيء) نحمّلها الأول وبعدين نرسم
  if (!cacheGet("items").length && !window.__posLoading && (window.__posTries || 0) < 2) {
    window.__posTries = (window.__posTries || 0) + 1;
    window.__posLoading = true;
    mount.innerHTML = `<div class="panel"><div class="panel-body" style="padding:40px;text-align:center">
      <div class="muted">جارٍ تحميل الأصناف…</div></div></div>`;
    refreshAll(["items", "item_stock", "item_barcodes", "item_units", "categories", "warehouses", "customers", "accounts", "price_lists", "item_prices", "store_settings"])
      .catch(() => {})
      .finally(() => { window.__posLoading = false; renderPOS(mount); });
    return;
  }
  const pre = LS.get("sm.prefillOrder");
  if (pre && pre.lines && Date.now() - (pre.at || 0) < 3600000) {
    CART.lines = pre.lines.map(l => ({ ...l }));
    if (pre.customer_id) CART.customerId = pre.customer_id;
    POS.fromDoc = pre.doc_id; POS.fromDocNo = pre.doc_no;
    LS.del("sm.prefillOrder");
    setTimeout(() => toast("سلة " + (pre.doc_no || "أمر البيع") + " جاهزة — كمّل الدفع"), 300);
  }
  const pcfg = screenCfg("pos");
  const items = cacheGet("items").filter(i => i.active !== false);
  const custs = cacheGet("customers");
  const cats = cacheGet("categories");
  const whs = cacheGet("warehouses");
  const accs = cacheGet("accounts").filter(a => a.active !== false);
  POS.cat = POS.cat || "";
  const shiftNow = (S.shift && S.shift.id) ? S.shift : null;
  const lastInv = (cacheGet("sales") || []).slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  mount.innerHTML = `
    <div class="pos-top">
      <div class="pos-top-item"><span class="dot ${shiftNow ? "on" : "off"}"></span> الوردية: <b id="pt-shift">${shiftNow ? "مفتوحة" : "مقفولة"}</b></div>
      <div class="pos-top-item">الكاشير: <b>${esc((S.session && S.session.user && S.session.user.full_name) || "—")}</b></div>
      <div class="pos-top-item">آخر فاتورة: <b dir="ltr" id="pt-inv">${esc((lastInv && lastInv.invoice_no) || "—")}</b></div>
      <div class="pos-top-item">الطابعة: <b id="pt-printer">${printCfg("pos") && printCfg("pos").enabled !== false ? "جاهزة" : "مقفولة"}</b></div>
      <div class="spacer"></div>
      <button class="btn btn-ghost btn-sm" id="pt-hold">تعليق (F6)</button>
      <button class="btn btn-ghost btn-sm" id="pt-return">مرتجع</button>
      <button class="btn btn-ghost btn-sm" id="pt-expense">${ic("wallet", 14)} مصروفات</button>
      <button class="btn btn-ghost btn-sm" id="pt-wa">${ic("receipt", 14)} واتساب</button>
      <button class="btn btn-ghost btn-sm" id="pt-byamount">بيع بالمبلغ</button>
      <button class="btn btn-ghost btn-sm" id="pt-cam">${ic("box", 14)} مسح بالكاميرا</button>
      <button class="btn btn-ghost btn-sm" id="pt-shift-btn">قفل الوردية</button>
    </div>
    <div class="pos-wrap">
      <div class="panel pos-left">
        <div class="panel-head" style="gap:8px">
          <input id="pos-search" class="pos-search" placeholder="امسح الباركود أو اكتب اسم الصنف…" autocomplete="off">
          <button class="btn btn-ghost btn-sm" id="pos-scale">ميزان</button>
        </div>
        <div id="pos-cats" class="pos-cats"></div>
        <div id="pos-grid" class="pos-grid"></div>
      </div>

      <div class="panel pos-cart">
        <div class="panel-head"><h3>السلة</h3><span class="badge badge-green" id="cart-count">0</span>
          <div class="spacer"></div>
          <button class="btn btn-ghost btn-sm" id="pos-display" title="شاشة العميل">شاشة العميل</button>
          <button class="icon-btn" id="cart-clear" title="تفريغ">${ic("trash")}</button></div>
        <div class="cart-lines" id="cart-lines"></div>
        <div class="cart-foot">
          <div class="grid2" style="gap:8px;margin-bottom:8px">
            <label class="field" style="margin:0"><span>المخزن</span>
              <select id="pos-wh">${whs.map(w => `<option value="${esc(w.id)}" ${w.id === S.warehouseId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
            <label class="field" style="margin:0"><span>الخزينة / الحساب</span>
              <select id="pos-acc">${accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
          </div>
          <div class="grid2" style="gap:8px;margin-bottom:8px">
            <label class="field" style="margin:0"><span>العميل</span>
              <select id="pos-customer"><option value="">عميل نقدي</option>
                ${custs.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label>
            <label class="field" style="margin:0"><span>قائمة الأسعار</span>
              <select id="pos-pricelist">
                <option value="">بدون قائمة (سعر الصنف)</option>
                ${(cacheGet("price_lists") || []).filter(l => l.active !== false).map(l =>
                  `<option value="${esc(l.id)}" ${l.is_default ? "selected" : ""}>${esc(l.name)}</option>`).join("")}
              </select></label>
          </div>
          <div id="pos-loyalty" class="row-between" style="display:none;font-size:13px">
            <span>نقاط الولاء: <b id="loy-points">0</b> = <b id="loy-value">0.00</b></span>
            <label class="field" style="margin:0;max-width:130px"><span>استبدال نقاط</span>
              <input id="loy-redeem" type="number" step="1" value="0"></label>
          </div>
          <div class="tot-box">
            <div class="tot-line">
              <span>الإجمالي <b id="t-sub">0.00</b></span>
              <span id="pos-adj-inline" style="display:none">خصم <b id="pos-adj-val">0.00</b></span>
              <span>ضريبة <b id="t-tax">0.00</b></span>
              <span class="tot-final">الإجمالي <b id="t-total">0.00</b></span>
            </div>
            ${pcfg.allow_discount === false || !can("items.price") ? "" : `<div class="type-row" style="grid-template-columns:86px 78px 1fr;margin-top:6px">
                <select id="pos-adj-kind">
                  <option value="discount" ${CART.adjKind === "addition" ? "" : "selected"}>خصم</option>
                  <option value="addition" ${CART.adjKind === "addition" ? "selected" : ""}>إضافة</option>
                </select>
                <select id="pos-discount-type"><option value="amount">مبلغ</option><option value="percent">نسبة %</option></select>
                <input id="pos-discount" type="number" step="0.01" placeholder="خصم/إضافة" value="${CART.adjKind === "addition" ? (CART.addition || 0) : (CART.discount || 0)}">
              </div>`}
          </div>
          <div class="pay-methods">
            <button class="pm pm-cash" data-pm="cash">كاش</button>
            <button class="pm pm-card" data-pm="card">فيزا</button>
            <button class="pm pm-wallet" data-pm="wallet">محفظة</button>
            <button class="pm pm-credit" data-pm="credit">آجل</button>
            <button class="pm pm-mixed" id="pos-mixed" type="button" title="دفع مقسّم بين كاش وفيزا">مختلط</button>
          </div>
          <div class="pay-split hidden" id="pay-split">
            <label class="field"><span>كاش</span><input id="pay-cash" type="number" step="0.01" value="0"></label>
            <label class="field"><span>فيزا</span><input id="pay-card" type="number" step="0.01" value="0"></label>
            <label class="field"><span>آجل</span><input id="pay-credit" type="number" step="0.01" value="0" readonly></label>
          </div>
          <div class="row-between" id="pos-change-row" style="display:none"><span>الباقي للعميل</span><b id="t-change">0.00</b></div>
          <div class="row-between" id="pos-due-row"><span>المتبقي آجل</span><b id="t-due">0.00</b></div>
          <div class="pay-row">
            <button class="btn btn-ghost" id="pos-exact" type="button">مطابق</button>
            <button class="btn btn-ghost" id="pos-calc" type="button">حاسبة</button>
            <button class="btn btn-ghost" id="pos-hold" type="button">تعليق</button>
            <button class="btn btn-ghost" id="pos-resume" type="button">استئناف</button>
            <button class="btn btn-ghost" id="pos-last" type="button">آخر فاتورة</button>
          </div>
          <div id="pos-shift-bar" class="shift-bar"></div>
          <div class="pos-paybar">
            <button class="btn btn-primary btn-block" id="pos-pay">دفع وطباعة</button>
            <p class="muted" id="pos-net" style="margin:4px 0 0">${S.online ? "متصل" : "أوفلاين — الفاتورة هتتحفظ وتترحّل لما النت يرجع"}</p>
          </div>
        </div>
      </div>
    </div>
    <div class="pos-bottom">
      <a href="#/dashboard">${ic("home", 16)} الرئيسية</a>
      <a href="#/items">${ic("box", 16)} الأصناف</a>
      <a href="#/purchases">${ic("truck", 16)} المشتريات</a>
      <a href="#/reports">${ic("chart", 16)} التقارير</a>
      <a href="#/cash">${ic("wallet", 16)} الخزينة</a>
      <a href="#/settings">${ic("settings", 16)} الإعدادات</a>
    </div>`;

  const grid = mount.querySelector("#pos-grid");
  const hueOf = (name) => { let h = 0; for (let i = 0; i < (name || "").length; i++) h = (h * 31 + name.charCodeAt(i)) % 360; return h; };
  const catName = (id) => { const c = cats.find(x => x.id === id); return c ? c.name : ""; };

  const drawCats = () => {
    const box = mount.querySelector("#pos-cats");
    const countIn = (id) => items.filter(i => !id || i.category_id === id).length;
    box.innerHTML = `<button class="cat-chip ${POS.cat === "" ? "active" : ""}" data-cat="">${ic("box", 14)} كل الأصناف <span class="chip-n">${countIn("")}</span></button>` +
      cats.map(c => `<button class="cat-chip ${POS.cat === c.id ? "active" : ""}" data-cat="${esc(c.id)}">${ic("folder", 14)} ${esc(c.name)} <span class="chip-n">${countIn(c.id)}</span></button>`).join("");
    box.querySelectorAll("[data-cat]").forEach(b => b.onclick = () => { POS.cat = b.dataset.cat; drawCats(); drawGrid(mount.querySelector("#pos-search").value); });
  };

  const drawGrid = (q) => {
    const term = (q || "").trim().toLowerCase();
    const list = items.filter(i => (pcfg.show_zero_stock !== false || stockOf(i.id) !== 0))
      .filter(i => !POS.cat || i.category_id === POS.cat)
      .filter(i => {
        if (!term) return true;
        if (i.name.toLowerCase().includes(term) || (i.code || "").includes(term)) return true;
        return cacheGet("item_barcodes").some(b => b.item_id === i.id && (b.barcode || "").includes(term));
      }).slice(0, 60);
    grid.innerHTML = list.map(i => {
      const hue = hueOf(catName(i.category_id) || i.name);
      const img = i.image_url ? `<img class="prod-img" src="${esc(i.image_url)}" alt="" loading="lazy">` : "";
      return `<div class="prod prod-card" data-id="${esc(i.id)}" style="--h:${hue}">
        ${img || `<span class="prod-avatar">${esc((i.name || "؟").trim().charAt(0))}</span>`}
        <span class="prod-name">${esc(i.name)}</span>
        <span class="prod-price">${money(i.sale_price)}</span>
        <span class="prod-stock">${num(stockOf(i.id), 2)}</span>
        <span class="prod-qty">
          <button class="pq-btn" data-plus title="إضافة">+</button>
          <button class="pq-btn" data-minus title="تقليل">−</button>
        </span>
      </div>`;
    }).join("") || `<div class="empty">مفيش أصناف مطابقة</div>`;
    grid.querySelectorAll("[data-id]").forEach(b => {
      const it = items.find(i => i.id === b.dataset.id);
      b.onclick = (e) => {
        if (e.target.closest("[data-plus]") || e.target.closest("[data-minus]")) return;
        if (it && stockOf(it.id) <= 0) { openSubstitutes(it); return; }
        addToCart(b.dataset.id);
      };
      const plus = b.querySelector("[data-plus]"), minus = b.querySelector("[data-minus]");
      if (plus) plus.onclick = (e) => { e.stopPropagation(); addToCart(b.dataset.id, null, 1); };
      if (minus) minus.onclick = (e) => {
        e.stopPropagation();
        const line = CART.lines.find(l => l.item_id === b.dataset.id);
        if (!line) return;
        line.qty = Math.round((line.qty - 1) * 1000) / 1000;
        if (line.qty <= 0) CART.lines = CART.lines.filter(l => l !== line);
        drawCart();
      };
    });
  };

  const search = mount.querySelector("#pos-search");
  search.oninput = () => drawGrid(search.value);
  // مسح كود واحد: باركود صنف، كود صنف، أو باركود ميزان (محلي ثم سيرفر)
  const scanCode = async (raw) => {
    const code = String(raw || "").trim();
    if (!code) return false;
    const bc = cacheGet("item_barcodes").find(b => b.barcode === code);
    if (bc) { addToCart(bc.item_id, bc.unit_id); if (search) search.value = ""; drawGrid(""); return true; }
    const item = items.find(i => (i.code || "") === code);
    if (item) { addToCart(item.id); if (search) search.value = ""; drawGrid(""); return true; }
    // ممكن يكون باركود ميزان — بنفكّه محليًا (يشتغل أوفلاين) وبعدين السيرفر لو المحلي مش عارف
    const loc = (typeof scaleParseLocal === "function") ? scaleParseLocal(code) : { ok: false };
    if (loc && loc.ok) { addToCart(loc.item_id, null, loc.qty); if (search) search.value = ""; drawGrid(""); return true; }
    try {
      const r = await rpc("api_scale_parse", { p_barcode: code });
      if (r && r.ok) { addToCart(r.item_id, null, r.qty); if (search) search.value = ""; drawGrid(""); return true; }
    } catch (err) { /* أوفلاين: نكمل */ }
    toast("الباركود مش معروف: " + code, "err");
    return false;
  };
  window.__posScan = scanCode;

  search.onkeydown = async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = search.value.trim();
    if (!code) return;
    await scanCode(code);
  };

  const camBtn = mount.querySelector("#pt-cam");
  if (camBtn) camBtn.onclick = () => openCameraScan(scanCode);

  // سكان الليزر: بيبعت الكود بسرعة وينهيه بـEnter — بنجمعه حتى لو التركيز مش على خانة البحث
  if (!window.__laserScan) {
    window.__laserScan = { buf: "", t: 0 };
    document.addEventListener("keydown", (e) => {
      const bar = document.querySelector("#pos-search");
      if (!bar) return;                       // مش في الكاشير
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;  // الحقل بيتصرف لوحده
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const st = window.__laserScan, now = Date.now();
      if (now - st.t > 150) st.buf = "";
      st.t = now;
      if (e.key === "Enter") {
        const code = st.buf.trim();
        st.buf = "";
        if (code.length >= 3 && typeof window.__posScan === "function") { e.preventDefault(); window.__posScan(code); }
        return;
      }
      if (e.key && e.key.length === 1) st.buf += e.key;
    });
  }

  mount.querySelector("#pos-scale").onclick = async () => {
    const code = prompt("باركود الميزان:");
    if (!code) return;
    const loc = (typeof scaleParseLocal === "function") ? scaleParseLocal(code.trim()) : { ok: false };
    if (loc && loc.ok) { addToCart(loc.item_id, null, loc.qty); return; }
    try {
      const r = await rpc("api_scale_parse", { p_barcode: code.trim() });
      if (r && r.ok) addToCart(r.item_id, null, r.qty);
      else toast("مش قادر أفك الباركود: " + code.trim(), "err");
    } catch (e) { toast(errMsg(e, "مش قادر أفك الباركود"), "err"); }
  };

  mount.querySelector("#cart-clear").onclick = () => { posClear(); POS.paidOverride = null; drawCart(); };
  ["pay-cash", "pay-card"].forEach(id => {
    const el = mount.querySelector("#" + id);
    if (el) el.oninput = () => { if (id === "pay-cash") POS.paidOverride = Number(el.value || 0); drawTotals(); };
  });
  const exactBtn = mount.querySelector("#pos-exact");
  if (exactBtn) exactBtn.onclick = () => {
    const t = cartTotals();
    mount.querySelector("#pay-cash").value = t.total;
    mount.querySelector("#pay-card").value = 0;
    POS.paidOverride = t.total;
    drawTotals();
  };
  const dispBtn = mount.querySelector("#pos-display");
  if (dispBtn) dispBtn.onclick = openCustomerDisplay;
  const lastBtn = mount.querySelector("#pos-last");
  if (lastBtn) lastBtn.onclick = async () => {
    try {
      const rows = await rest("sales", { filters: "store_id=eq." + (S.session.store ? S.session.store.id : "") + "&status=eq.posted", order: "created_at.desc", limit: 1 });
      const last = (rows || [])[0];
      if (!last) { toast("مفيش فواتير بعد", "warn"); return; }
      const m = modal({
        title: "طباعة آخر فاتورة — " + (last.invoice_no || ""),
        body: `<p class="muted">اختار نوع الطباعة: إيصال حراري على الطابعة الصغيرة، أو فاتورة A4 كاملة بالتفقيط.</p>`,
        footer: `<button class="btn btn-ghost" data-close>إلغاء</button>
          <button class="btn btn-ghost" id="pl-roll">إيصال حراري</button>
          <button class="btn btn-primary" id="pl-a4">فاتورة A4</button>`
      });
      m.foot.querySelector("#pl-roll").onclick = () => { m.close(); reprintLastSale(); };
      m.foot.querySelector("#pl-a4").onclick = () => { m.close(); printSaleDoc(last.id); };
    } catch (e) { toast(e.message, "err"); }
  };
  const holdBtn = mount.querySelector("#pos-hold");
  if (holdBtn) holdBtn.onclick = () => holdSale(mount);
  const resumeBtn = mount.querySelector("#pos-resume");
  if (resumeBtn) resumeBtn.onclick = () => resumeSale(mount);
  const whSel = mount.querySelector("#pos-wh");
  if (whSel) whSel.onchange = async () => {
    S.warehouseId = whSel.value; LS.set("sm.warehouse", S.warehouseId);
    const pill = document.getElementById("wh-pill"); if (pill) pill.textContent = "المخزن: " + warehouseName();
    try { await rpc("api_set_warehouse", { p_warehouse_id: S.warehouseId }); } catch (e) {}
    toast("تم تغيير المخزن");
  };
  const calcBtn = mount.querySelector("#pos-calc");
  if (calcBtn) calcBtn.onclick = () => openCalculator();
  const discEl = mount.querySelector("#pos-discount");
  const discTypeEl = mount.querySelector("#pos-discount-type");
  const adjKindEl = mount.querySelector("#pos-adj-kind");
  if (adjKindEl) adjKindEl.onchange = () => {
    CART.adjKind = adjKindEl.value;
    if (CART.adjKind === "addition") { CART.addition = 0; CART.additionValue = 0; CART.additionType = discTypeEl ? discTypeEl.value : "amount"; }
    else { CART.discount = 0; CART.discountValue = 0; }
    if (discEl) discEl.value = 0;
    drawTotals();
  };
  const applyDisc = () => {
    const sub = cartTotals().sub;
    const v = Number(discEl.value || 0);
    const type = discTypeEl ? discTypeEl.value : "amount";
    const amt = type === "percent" ? Math.round(sub * v / 100 * 100) / 100 : v;
    if (CART.adjKind === "addition") {
      CART.additionValue = v; CART.additionType = type; CART.addition = amt;
      CART.discount = 0; CART.discountValue = 0; CART.discountType = "amount";
    } else {
      CART.discountValue = v; CART.discountType = type; CART.discount = amt;
      CART.addition = 0; CART.additionValue = 0; CART.additionType = "amount";
    }
    drawTotals();
  };
  if (discEl) discEl.oninput = applyDisc;
  if (discTypeEl) discTypeEl.onchange = applyDisc;
  const posCustSel = mount.querySelector("#pos-customer");
  if (posCustSel && typeof addQuickBtn === "function") {
    addQuickBtn(posCustSel, "customers", (row) => {
      posCustSel.value = row.id; CART.customerId = row.id;
      const cust2 = row, plSel2 = mount.querySelector("#pos-pricelist");
      if (cust2.price_list_id && plSel2) { plSel2.value = cust2.price_list_id; applyPriceList(); }
      loadLoyalty();
    });
  }
  posCustSel.onchange = (e) => {
    CART.customerId = e.target.value || null;
    const cust = cacheGet("customers").find(c => c.id === CART.customerId);
    const plSel = mount.querySelector("#pos-pricelist");
    if (cust && cust.price_list_id && plSel) { plSel.value = cust.price_list_id; applyPriceList(); }
    loadLoyalty();
  };
  const plSel = mount.querySelector("#pos-pricelist");
  if (plSel) plSel.onchange = () => applyPriceList();
  ensureShift(mount);
  mount.querySelector("#pos-pay").onclick = () => checkout(mount);
  const ptHold = mount.querySelector("#pt-hold"); if (ptHold) ptHold.onclick = () => holdSale(mount);
  const ptRet = mount.querySelector("#pt-return"); if (ptRet) ptRet.onclick = () => { location.hash = "#/return-sale"; };
  const ptShift = mount.querySelector("#pt-shift-btn"); if (ptShift) ptShift.onclick = () => closeShiftDialog();
  const ptExp = mount.querySelector("#pt-expense"); if (ptExp) ptExp.onclick = () => openExpenseDialog();
  const ptWa = mount.querySelector("#pt-wa"); if (ptWa) ptWa.onclick = () => waSendLastSale();
  const ptAmt = mount.querySelector("#pt-byamount"); if (ptAmt) ptAmt.onclick = () => openSellByAmount();
  const mixedBtn = mount.querySelector("#pos-mixed");
  if (mixedBtn) mixedBtn.onclick = () => {
    const box = mount.querySelector("#pay-split");
    if (!box) return;
    const show = box.classList.contains("hidden");
    box.classList.toggle("hidden", !show);
    mixedBtn.classList.toggle("active", show);
    if (show) { const c = mount.querySelector("#pay-cash"); if (c) c.focus(); }
  };
  mount.querySelectorAll("[data-pm]").forEach(b => b.onclick = () => {
    const m = b.dataset.pm;
    const cashEl = mount.querySelector("#pay-cash"), cardEl = mount.querySelector("#pay-card");
    const t = cartTotals();
    if (m === "cash") { cashEl.value = t.total; cardEl.value = 0; POS.paidOverride = t.total; }
    if (m === "card" || m === "wallet") { cashEl.value = 0; cardEl.value = t.total; POS.paidOverride = 0; }
    if (m === "credit") { cashEl.value = 0; cardEl.value = 0; POS.paidOverride = 0; }
    CART.method = m;
    mount.querySelectorAll("[data-pm]").forEach(x => x.classList.toggle("active", x === b));
    drawTotals();
  });

  if (!window.__posKeys) {
    window.__posKeys = (e) => {
      const bar = document.querySelector("#pos-search");
      if (!bar) return;
      if (e.key === "F2") { e.preventDefault(); bar.focus(); bar.select(); }
      if (e.key === "F4") { e.preventDefault(); const p = document.querySelector("#pos-pay"); if (p) p.click(); }
      if (e.key === "F6") { e.preventDefault(); const h = document.querySelector("#pos-hold"); if (h) h.click(); }
      if (e.key === "F8") { e.preventDefault(); const r = document.querySelector("#pos-resume"); if (r) r.click(); }
    };
    document.addEventListener("keydown", window.__posKeys);
  }

  drawCats();
  drawGrid("");
  drawCart();
}

function currentPriceList() {
  const el = document.getElementById("pos-pricelist");
  return el ? el.value : null;
}

function priceFor(item, unitId) {
  const listId = currentPriceList();
  if (listId) {
    const rows = cacheGet("item_prices").filter(p => p.price_list_id === listId && p.item_id === item.id);
    const exact = rows.find(p => (p.unit_id || null) === (unitId || null));
    if (exact) return Number(exact.price);
    // مفيش سعر للوحدة دي في القائمة → منرجعش لسعر وحدة الأساس (كانت الكرتونة تتباع بسعر القطعة)
  }
  const iu = (cacheGet("item_units") || []).find(u => u.item_id === item.id && u.unit_id === unitId);
  return declaredPrice(item, unitId, iu ? iu.factor : 1);
}

function addToCart(itemId, unitId, qty) {
  const item = cacheGet("items").find(i => i.id === itemId);
  if (!item) return;
  const units = cacheGet("item_units").filter(u => u.item_id === itemId);
  let factor = 1, price = Number(item.sale_price || 0), uId = unitId || null;
  if (uId) {
    const u = units.find(x => x.unit_id === uId);
    if (u) { factor = Number(u.factor || 1); price = Number(u.sale_price || price); }
  } else {
    const base = units.find(u => u.is_default_sale) || units.find(u => u.is_base);
    if (base) { factor = Number(base.factor || 1); price = Number(base.sale_price || price); uId = base.unit_id; }
    else if (item.base_unit_id) uId = item.base_unit_id;
  }
  price = priceFor(item, uId);
  const q = Number(qty || 1);
  const existing = CART.lines.find(l => l.item_id === itemId && l.unit_id === (uId || null));
  if (existing) existing.qty = Math.round((existing.qty + q) * 1000) / 1000;
  else CART.lines.push({ item_id: itemId, name: item.name, unit_id: uId, factor, qty: q, unit_price: price, discount: 0 });
  drawCart();
}

async function loadLoyalty() {
  const box = document.querySelector("#pos-loyalty");
  if (!box) return;
  if (!CART.customerId) { box.style.display = "none"; return; }
  try {
    const r = await rpc("api_customer_points", { p_customer: CART.customerId });
    if (!r || !r.ok) { box.style.display = "none"; return; }
    box.style.display = "";
    document.querySelector("#loy-points").textContent = num(r.points, 0);
    document.querySelector("#loy-value").textContent = money(r.value);
    const red = document.querySelector("#loy-redeem");
    if (red) red.oninput = () => { POS.redeem = Number(red.value || 0); drawTotals(); };
  } catch (e) { box.style.display = "none"; }
}

function applyPriceList() {
  const items = cacheGet("items");
  CART.lines.forEach(l => {
    const item = items.find(i => i.id === l.item_id);
    if (!item) return;
    l.unit_price = priceFor(item, l.unit_id);
  });
  POS.paidOverride = null;
  drawCart();
  toast("تم تطبيق قائمة الأسعار");
}

function drawCart() {
  const box = document.getElementById("cart-lines");
  if (!box) return;
  box.innerHTML = CART.lines.map((l, idx) => {
    const it = cacheGet("items").find(i => i.id === l.item_id) || {};
    const low = belowListPrice(it, l.unit_id, l.factor, l.unit_price);
    return `<div class="cart-line${low ? " line-low" : ""}">
      <div class="cl-main">
        <b>${esc(l.name)}</b>
        <span class="muted">${esc(unitName(l.unit_id))} — <span class="${low ? "price-low" : ""}">${money(l.unit_price)}</span></span>
        ${low ? `<div class="price-low price-hint">سعر أقل من المعلن — ${money(declaredPrice(it, l.unit_id, l.factor))}</div>` : ""}
      </div>
      <div class="cl-qty">
        <button class="icon-btn" data-dec="${idx}">−</button>
        <input type="number" step="0.001" value="${l.qty}" data-qty="${idx}">
        <button class="icon-btn" data-inc="${idx}">+</button>
      </div>
      <div class="cl-total">${money(l.qty * l.unit_price - l.discount)}</div>
      ${(cacheGet("items").find(i => i.id === l.item_id) || {}).track_serials
        ? `<button class="btn btn-ghost btn-sm" data-ser="${idx}" title="اختيار السيريال">سيريال ${(l.serials || []).length}/${l.qty}</button>` : ""}
      <button class="icon-btn" data-del="${idx}">${ic("trash", 14)}</button>
    </div>`;
  }).join("") || `<div class="empty">السلة فاضية — امسح باركود أو اختار صنف</div>`;
  box.querySelectorAll("[data-inc]").forEach(b => b.onclick = () => { const i = +b.dataset.inc; CART.lines[i].qty = Math.round((CART.lines[i].qty + 1) * 1000) / 1000; drawCart(); });
  box.querySelectorAll("[data-dec]").forEach(b => b.onclick = () => {
    const i = +b.dataset.dec;
    CART.lines[i].qty = Math.round((CART.lines[i].qty - 1) * 1000) / 1000;
    if (CART.lines[i].qty <= 0) CART.lines.splice(i, 1);
    drawCart();
  });
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { CART.lines.splice(+b.dataset.del, 1); drawCart(); });
  box.querySelectorAll("[data-ser]").forEach(b => b.onclick = () => pickLineSerials(+b.dataset.ser));
  box.querySelectorAll("[data-qty]").forEach(inp => inp.onchange = () => {
    const i = +inp.dataset.qty; CART.lines[i].qty = Number(inp.value || 0);
    if (CART.lines[i].qty <= 0) CART.lines.splice(i, 1);
    drawCart();
  });
  drawTotals();
  broadcastDisplay();
}

function broadcastDisplay() {
  const t = cartTotals();
  const data = { store: S.session && S.session.store ? S.session.store.name : "", lines: CART.lines.map(l => ({
    name: l.name, qty: l.qty, unit_price: l.unit_price, discount: l.discount || 0 })), total: t.total, discount: CART.discount || 0 };
  try { localStorage.setItem("sm.display", JSON.stringify(data)); } catch (e) {}
  try { if (window.__displayCh) window.__displayCh.postMessage(data); } catch (e) {}
  // مزامنة للسحابة عشان الشاشة تشتغل على جهاز تاني
  const sid = S.session && S.session.store ? S.session.store.id : null;
  if (sid && apiReady() && token()) {
    const now = Date.now();
    if (!window.__dispLast || now - window.__dispLast > 1500) {
      window.__dispLast = now;
      rest("display_state", { method: "POST", body: { store_id: sid, payload: data, updated_at: new Date().toISOString() },
        prefer: "resolution=merge-duplicates,return=minimal" }).catch(() => {});
    }
  }
}

async function openCustomerDisplay() {
  if (!window.__displayCh && "BroadcastChannel" in window) window.__displayCh = new BroadcastChannel("sm-pos");
  // توكن قصير للجهاز التاني — معرّف المحل لوحده مبقاش يفتح الشاشة
  let tok = "";
  try {
    const r = await rpc("api_display_token_new", { p_hours: 8 });
    if (r && r.ok) tok = r.token || "";
  } catch (e) { /* أوفلاين: الشاشة هتشتغل محليًا على نفس الجهاز */ }
  const w = window.open("customer.html?t=" + encodeURIComponent(tok), "sm-display", "width=900,height=650");
  if (!w) { toast("المتصفح منع فتح الشاشة — اسمح بالنوافذ المنبثقة", "warn"); return; }
  if (tok) {
    modal({ title: "شاشة العميل على جهاز تاني",
      body: `<p class="muted">افتح اللينك ده على الجهاز التاني (تابلت/شاشة العميل). الكود صالح ٨ ساعات وبعدها اعمل واحد جديد.</p>
        <label class="field"><span>كود الربط</span><input readonly value="${esc(tok)}" dir="ltr" style="font-size:20px;letter-spacing:2px;text-align:center"></label>
        <label class="field"><span>اللينك</span><input readonly value="${esc(location.origin + location.pathname.replace(/index\.html$/, "") + "customer.html?t=" + tok)}" dir="ltr"></label>`,
      footer: `<button class="btn btn-primary" data-close>تمام</button>` });
  } else {
    toast("الشاشة اتفتحت محليًا — التوكن محتاج نت", "warn");
  }
  setTimeout(broadcastDisplay, 800);
}

async function openCameraScan(scanFn) {
  const hasDetector = ("BarcodeDetector" in window);
  const hasZxing = !!(window.ZXing && (window.ZXing.BrowserMultiFormatReader || window.ZXing.MultiFormatReader));
  if (!hasDetector && !hasZxing) {
    toast("قارئ الباركود مش محمّل — اتأكد إن النت رجع وافتح الصفحة تاني، أو استخدم سكان الليزر", "warn");
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast("مفيش وصول للكاميرا على الجهاز ده — استخدم سكان الليزر أو اكتب الكود", "warn");
    return;
  }
  const m = modal({
    title: "مسح بالكاميرا",
    body: `<video id="cam-video" playsinline muted style="width:100%;max-height:52vh;border-radius:12px;background:#000"></video>
      <div id="cam-hint" class="muted" style="margin-top:8px">وجّه الكاميرا ناحية الباركود…</div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>`
  });
  let stream = null, stop = false, zx = null;
  const stopCam = () => {
    try { if (zx && zx.reset) zx.reset(); } catch (e) {}
    try { if (stream) stream.getTracks().forEach(t => t.stop()); } catch (e) {}
  };
  m.el.addEventListener("click", (e) => { if (e.target === m.el || (e.target.closest && e.target.closest("[data-close]"))) { stop = true; stopCam(); } });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } });
  } catch (e) {
    m.body.querySelector("#cam-hint").textContent = "مش قادر أفتح الكاميرا — اسمح للمتصفح بالوصول للكاميرا وأعد المحاولة";
    return;
  }
  const v = m.body.querySelector("#cam-video");
  const hint = m.body.querySelector("#cam-hint");
  v.srcObject = stream;
  try { await v.play(); } catch (e) {}

  const done = (code) => {
    if (stop) return;
    stop = true;
    stopCam();
    m.close();
    toast("اتقرأ: " + code);
    if (typeof scanFn === "function") scanFn(code);
  };

  // ١) BarcodeDetector لو المتصفح بيدعمها — أسرع وأخف
  let det = null;
  if (hasDetector) {
    try { det = new BarcodeDetector({ formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "itf", "qr_code"] }); }
    catch (e) { try { det = new BarcodeDetector(); } catch (e2) { det = null; } }
  }
  const detLoop = async () => {
    if (stop || !document.body.contains(v)) { stopCam(); return; }
    try {
      const codes = det ? await det.detect(v) : [];
      if (codes && codes.length && codes[0].rawValue) { done(codes[0].rawValue); return; }
    } catch (e) { /* إطار مش واضح — نكمل */ }
    setTimeout(detLoop, 220);
  };

  // ٢) ZXing — المكتبة المضمّنة (بتشتغل على ويندوز/لينكس كمان)
  const zxingLoop = () => {
    if (stop || !document.body.contains(v)) { stopCam(); return; }
    if (!window.ZXing || !window.ZXing.BrowserMultiFormatReader) {
      if (hint) hint.textContent = "مكتبة قراءة الباركود مش محمّلة — استخدم سكان الليزر";
      return;
    }
    const hints = new Map();
    try {
      const BF = window.ZXing.BarcodeFormat, DH = window.ZXing.DecodeHintType;
      if (BF && DH) hints.set(DH.POSSIBLE_FORMATS, [BF.EAN_13, BF.EAN_8, BF.CODE_128, BF.CODE_39, BF.UPC_A, BF.UPC_E, BF.ITF, BF.QR_CODE]);
      if (DH) hints.set(DH.TRY_HARDER, true);
    } catch (e) {}
    try {
      zx = new window.ZXing.BrowserMultiFormatReader(hints);
      zx.decodeFromStream(stream, v, (result) => {
        if (result && result.getText) done(result.getText());
      });
    } catch (e) {
      if (hint) hint.textContent = "تعذّر تشغيل قارئ الباركود — استخدم سكان الليزر";
    }
  };

  if (det) {
    if (hint) hint.textContent = "وجّه الكاميرا ناحية الباركود… (EAN / Code128 / QR)";
    detLoop();
  } else if (hasZxing) {
    if (hint) hint.textContent = "وجّه الكاميرا ناحية الباركود… (قارئ ZXing)";
    zxingLoop();
  } else if (hint) {
    hint.textContent = "قارئ الباركود مش محمّل — استخدم سكان الليزر";
  }
}

function drawTotals() {
  const t = cartTotals();
  const s = document.getElementById("t-sub"), tt = document.getElementById("t-total"), c = document.getElementById("cart-count");
  const cashEl = document.getElementById("pay-cash"), cardEl = document.getElementById("pay-card");
  const credEl = document.getElementById("pay-credit"), chEl = document.getElementById("t-change"), dueEl = document.getElementById("t-due");
  if (s) s.textContent = money(t.sub);
  const taxEl = document.getElementById("t-tax");
  if (taxEl) {
    const rate = Number(((cacheGet("store_settings") || [])[0] || {}).tax_rate || 0);
    taxEl.textContent = money(rate ? (t.total * rate / 100) : 0);
  }
  const redeemVal = Number(POS.redeem || 0) * Number(((cacheGet("store_settings") || [])[0] || {}).point_value || 0);
  // سطر واضح: خصم أو إضافة بالمبلغ
  const adjInlineEl = document.getElementById("pos-adj-inline");
  const adjValEl = document.getElementById("pos-adj-val");
  const adjAmt = CART.adjKind === "addition" ? Number(CART.addition || 0) : Number(CART.discount || 0);
  if (adjInlineEl && adjValEl) {
    adjInlineEl.firstChild.textContent = CART.adjKind === "addition" ? "إضافة " : "خصم ";
    adjValEl.textContent = money(adjAmt);
    adjValEl.style.color = CART.adjKind === "addition" ? "#0F766E" : "#B91C1C";
    adjInlineEl.style.display = adjAmt ? "" : "none";
  }
  const r = roundCash(Math.max(0, t.total - redeemVal));
  if (tt) tt.textContent = money(r.total) + (r.rounding ? ` (تقريب ${r.rounding > 0 ? "+" : ""}${money(r.rounding)})` : "");
  if (c) c.textContent = CART.lines.length;
  if (!cashEl) return;
  const effTotal = r.total;   // الإجمالي بعد التقريب — نفس اللي بيتحسب في الدفع
  if (POS.paidOverride === null) { cashEl.value = effTotal; cardEl.value = 0; }
  const cash = Number(cashEl.value || 0), card = Number(cardEl.value || 0);
  const covered = Math.round((cash + card) * 100) / 100;
  const due = Math.max(0, Math.round((effTotal - covered) * 100) / 100);
  const change = Math.max(0, Math.round((covered - effTotal) * 100) / 100);
  if (credEl) credEl.value = due ? due.toFixed(2) : "0";
  if (chEl) {
    // «الباقي للعميل» = المدفوع − الإجمالي. بيظهر بس لما يكون فيه باقي فعلاً
    chEl.textContent = money(change);
    chEl.style.color = "#0F766E";
    const chRow = document.getElementById("pos-change-row");
    if (chRow) chRow.style.display = change > 0 ? "" : "none";
  }
  if (dueEl) {
    // #t-due هو نفسه عنصر الرقم — مش جواه <b> (كان بيدي TypeError عند أي دفعة جزئية)
    dueEl.textContent = money(due);
    const row = document.getElementById("pos-due-row");
    if (row) row.style.display = due ? "" : "none";
  }
}


/* حد الائتمان: بيرجع {ok:true} لو نكمّل، {ok:false} لو اتمنع */
async function askPin(message) {
  return await new Promise(resolve => {
    const m = modal({
      title: "موافقة مدير مطلوبة",
      body: `<div class="alert alert-amber" style="margin-bottom:10px">${esc(message)}</div>
        <label class="field"><span>PIN المدير</span>
        <input id="ap-pin" type="password" inputmode="numeric" dir="ltr" autocomplete="off"></label>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="ap-ok">موافقة</button>`
    });
    let done = false;
    const finish = v => { if (done) return; done = true; resolve(v); try { m.close(); } catch (e) {} };
    const inp = m.el.querySelector("#ap-pin");
    m.el.querySelector("#ap-ok").onclick = () => finish(inp.value.trim() || null);
    inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); m.el.querySelector("#ap-ok").click(); } };
    // أي إغلاق (✕ أو ضغط برّه) = إلغاء
    m.el.addEventListener("click", e => { if (e.target === m.el || e.target.closest("[data-close]")) finish(null); });
    setTimeout(() => { try { inp.focus(); } catch (e) {} }, 60);
  });
}

async function creditGate(customerId, dueAmt) {
  let r, offline = !S.online;
  if (!offline) {
    try { r = await rpc("api_credit_check", { p_customer_id: customerId, p_amount: dueAmt }); }
    catch (e) { if (isNetError(e)) offline = true; else return { ok: true }; }
  }
  if (offline) {
    if (typeof creditCheckLocal !== "function") return { ok: true };
    r = creditCheckLocal(customerId, dueAmt);
  }
  if (!r || !r.ok || !r.has_customer) return { ok: true };
  if (!r.over) return { ok: true };
  const fmt = v => money(v);
  const policy = r.policy || "warn";
  const detail = `<div class="alert alert-amber" style="margin-bottom:10px">
      العميل <b>${esc(r.customer_name)}</b> عدّى حد الائتمان.
      الحد: <b>${fmt(r.limit)}</b> · المتبقي عليه: <b>${fmt(r.outstanding)}</b> ·
      المبلغ اللي هيعدّيه: <b>${fmt(r.over_by)}</b></div>`;
  if (policy === "pin" && offline) {
    modal({ title: "حد الائتمان — يحتاج نت", body: detail +
      `<p class="muted">سياسة المحل بتطلب موافقة مدير بالـPIN، والتحقق من الـPIN محتاج اتصال.
      حوّل الفاتورة كاش، أو حصّل من العميل، أو كمّلها لما النت يرجع.</p>`,
      footer: `<button class="btn btn-primary" data-close>تمام</button>` });
    return { ok: false };
  }
  if (policy === "block") {
    const m = modal({ title: "البيع الآجل موقوف — تعدّى حد الائتمان", body: detail +
      `<p class="muted">سياسة المحل بتمنع البيع الآجل فوق الحد. حصّل مبلغ من العميل أو ارفع حده من شاشة العميل.</p>`,
      footer: `<button class="btn btn-primary" data-close>تمام</button>` });
    return { ok: false };
  }
  if (policy === "pin") {
    const pin = await new Promise(resolve => {
      const m = modal({
        title: "موافقة مدير مطلوبة — تعدّى حد الائتمان",
        body: detail + `<label class="field"><span>PIN المدير</span>
          <input id="cc-pin" type="password" inputmode="numeric" dir="ltr" autocomplete="off"></label>`,
        footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="cc-pin-ok">موافقة</button>`
      });
      const inp = m.body.querySelector("#cc-pin");
      if (inp) setTimeout(() => inp.focus(), 100);
      m.foot.querySelector("#cc-pin-ok").onclick = () => { const v = (inp.value || "").trim(); m.close(); resolve(v); };
      m.body.querySelector("[data-close]").onclick = () => { m.close(); resolve(""); };
    });
    if (!pin) { toast("اتلغى — محتاج موافقة مدير", "warn"); return { ok: false }; }
    try {
      const v = await rpc("api_verify_pin", { p_pin: pin });
      if (!v || !v.ok) { toast((v && v.message) || "PIN غلط", "err"); return { ok: false }; }
    } catch (e) { toast("تعذر التحقق من الـPIN", "err"); return { ok: false }; }
    return { ok: true };
  }
  // تنبيه ويكمّل: نعرض التنبيه (مرة كل مدة التذكير) وبعدها نكمّل
  if (r.should_alert === false) return { ok: true };
  const go = await new Promise(resolve => {
    const m = modal({
      title: "تنبيه حد ائتمان — تقدر تكمّل",
      body: detail + `<p class="muted">التنبيه ده بيتكرر كل ${Number(r.remind_hours) || 72} ساعة للعميل ده، مش مع كل فاتورة.</p>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="cc-go">كمّل البيع</button>`
    });
    m.foot.querySelector("#cc-go").onclick = () => { m.close(); resolve(true); };
    m.foot.querySelector("[data-close]").onclick = () => { m.close(); resolve(false); };
  });
  if (!go) return { ok: false };
  try { await rpc("api_credit_alert_log", { p_customer_id: customerId, p_amount: dueAmt, p_over_by: r.over_by }); } catch (e) {}
  return { ok: true };
}

async function checkout(mount) {
  // ضغطة تانية على «دفع» أثناء الترحيل كانت بتعمل فاتورة مكررة
  if (POS.busy) return;
  POS.busy = true;
  const payBtn = document.getElementById("pos-pay");
  if (payBtn) { payBtn.disabled = true; payBtn.dataset.label = payBtn.textContent; payBtn.textContent = "جارٍ الترحيل…"; }
  try {
    await checkoutInner(mount);
  } finally {
    POS.busy = false;
    const b2 = document.getElementById("pos-pay");
    if (b2) { b2.disabled = false; if (b2.dataset.label) b2.textContent = b2.dataset.label; }
  }
}

async function checkoutInner(mount) {
  if (!CART.lines.length) { toast("السلة فاضية", "err"); return; }
  const t = cartTotals();
  t.total = roundCash(t.total).total;
  const cashAmt = Number((mount.querySelector("#pay-cash") || {}).value || 0);
  const cardAmt = Number((mount.querySelector("#pay-card") || {}).value || 0);
  const covered = Math.round((cashAmt + cardAmt) * 100) / 100;
  const dueAmt = Math.max(0, Math.round((t.total - covered) * 100) / 100);
  const accId = (mount.querySelector("#pos-acc") || {}).value || null;
  if (dueAmt > 0 && !CART.customerId) { toast("البيع الآجل محتاج اختيار العميل", "err"); return; }
  // حد الائتمان: منع / موافقة مدير / تنبيه ويكمّل (حسب إعدادات المحل)
  if (dueAmt > 0 && CART.customerId) {
    const cc = await creditGate(CART.customerId, dueAmt);
    if (!cc.ok) return;
  }
  const payments = [];
  if (cashAmt > 0) payments.push({ method: "cash", amount: Math.min(cashAmt, t.total), account_id: accId });
  if (cardAmt > 0) payments.push({ method: "card", amount: Math.min(cardAmt, Math.max(0, t.total - Math.min(cashAmt, t.total))), account_id: accId });
  if (dueAmt > 0) payments.push({ method: "credit", amount: dueAmt });
  const payload = {
    // معرّف ثابت للسلة: لو اتبعت مرتين (شبكة بطيئة) السيرفر بيرفض التكرار بنفس الـid
    id: CART.opId || (CART.opId = uid()),
    warehouse_id: S.warehouseId,
    shift_id: (S.shift && S.shift.id) || (SHIFT && SHIFT.id) || null,
    customer_id: CART.customerId,
    payment_method: dueAmt > 0 ? (covered > 0 ? "mixed" : "credit") : (cardAmt > 0 && cashAmt > 0 ? "mixed" : (cardAmt > 0 ? "card" : "cash")),
    discount: Number(CART.discount || 0),
    discount_type: CART.adjKind === "addition" ? "amount" : (CART.discountType || "amount"),
    discount_value: CART.adjKind === "addition" ? 0 : Number(CART.discountValue || 0),
    addition_type: CART.adjKind === "addition" ? (CART.additionType || "amount") : "amount",
    addition_value: CART.adjKind === "addition" ? Number(CART.additionValue || 0) : 0,
    account_id: accId,
    price_list_id: currentPriceList(),
    redeem_points: Number(POS.redeem || 0),
    payments,
    paid: covered,
    items: CART.lines.map(l => {
      const line = {
        item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, factor: l.factor,
        unit_price: l.unit_price, discount: l.discount, total: Math.round((l.qty * l.unit_price - l.discount) * 100) / 100
      };
      if (l.serials && l.serials.length) line.serials = l.serials;
      return line;
    })
  };
  const snapshot = { ...payload, lines: JSON.parse(JSON.stringify(CART.lines)), total: t.total, sub: t.sub, at: new Date().toISOString() };

  try {
    if (!S.online) throw new Error("offline");
    let r = await rpc("api_post_sale", { p: payload });
    if (r && !r.ok && r.error === "no_shift") {
      const opened = await openShiftDialog(mount);
      if (!opened) return;
      r = await rpc("api_post_sale", { p: payload });
    }
    if (r && !r.ok && r.error === "need_approval") {
      const pin = await askPin(r.message);
      if (!pin) return;
      payload.approval_pin = pin;
      r = await rpc("api_post_sale", { p: payload });
    }
    // رفض من السيرفر: نعرض السبب ونخرج من غير طابور ومن غير إيصال
    if (!r || !r.ok) {
      const msg = (r && (r.message || r.error)) || "تعذر ترحيل الفاتورة";
      toast("الفاتورة ما اترحلتش: " + msg, "err");
      if (r && r.error === "insufficient_stock" && r.items) LS.set("sm.conflict", (LS.get("sm.conflict", []) || []).concat([{ at: Date.now(), message: msg, items: r.items }]));
      return;
    }
    snapshot.invoice_no = r.invoice_no;
    if (POS.fromDoc && r.sale_id) {
      rpc("api_sales_doc_invoiced", { p_id: POS.fromDoc, p_sale_id: r.sale_id })
        .then(() => refreshAll(["sales_docs"]).catch(() => {}))
        .catch(() => {});
      toast("اتحوّل " + (POS.fromDocNo || "أمر البيع") + " لفاتورة " + r.invoice_no + " ✅");
      POS.fromDoc = null; POS.fromDocNo = null;
    }
    toast("تم البيع — فاتورة " + r.invoice_no);
    posClear(); POS.paidOverride = null;
    drawCart();
    if (screenCfg("pos").auto_print !== false) printReceipt(snapshot);
    refreshAll(["items", "item_stock", "sales"]).then(() => route());
  } catch (e) {
    // رفض السيرفر (مخزون/صلاحية/خطأ قاعدة بيانات) مش انقطاع نت: نعرض السبب ومفيش إيصال ولا طابور
    if (S.online && !isNetError(e)) { toast("الفاتورة ما اترحلتش: " + (e.message || "خطأ من السيرفر"), "err"); return; }
    // أوفلاين حقيقي: نحفظ في طابور
    queueOp({ kind: "sale", payload });
    snapshot.invoice_no = "محلي-" + String(Date.now()).slice(-6);
    toast("النت قطع — الفاتورة اتحفظت وهتترحّل لوحدها", "warn");
    posClear();
    drawCart();
    if (screenCfg("pos").auto_print !== false) printReceipt(snapshot);
  }
}

/* نحدّث إعدادات الطباعة والمحل عند فتح الكاشير عشان أول إيصال يطلع بالإعدادات الصح */
function refreshPrintSettingsSoon() {
  try { refreshAll(["screen_settings", "store_settings"]).then(() => { try { printApply(); } catch (e) {} }).catch(() => {}); } catch (e) {}
}

function printReceipt(sale) {
  const pc = (typeof printCfg === "function" ? (printCfg().receipt || {}) : {});
  const now = new Date();
  const dayName = now.toLocaleDateString("ar-EG", { weekday: "long" });
  const dateStr = now.toLocaleDateString("en-GB");
  const timeStr = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const me = (S.session && S.session.user) || {};
  const cashier = me.full_name || me.username || "";
  let custName = "";
  if (sale.customer_id) {
    const c = (cacheGet("customers") || []).find(x => x.id === sale.customer_id);
    custName = (c && c.name) || "";
  }
  const row = (label, val, ltr) => `<div class="row-between"><span>${label}</span><b${ltr ? ' dir="ltr"' : ""}>${esc(val)}</b></div>`;
  const meta = [
    pc.show_day !== false ? row("اليوم", dayName) : "",
    pc.show_date !== false ? row("التاريخ", dateStr, true) : "",
    pc.show_time !== false ? row("الساعة", timeStr, true) : "",
    pc.show_invoice_no !== false && sale.invoice_no ? row("فاتورة", sale.invoice_no, true) : "",
    pc.show_customer !== false && custName ? row("العميل", custName) : "",
    pc.show_cashier !== false && cashier ? row("الكاشير", cashier) : ""
  ].join("");
  const lines = (sale.lines || []).map(l => `<tr><td>${esc(l.name)}</td><td>${num(l.qty, 3)}</td><td>${money(l.qty * l.unit_price - l.discount)}</td></tr>`).join("");
  const html = `<div id="receipt" class="receipt">
      ${meta}
      <table><thead><tr><th>الصنف</th><th>كمية</th><th>إجمالي</th></tr></thead><tbody>${lines}</tbody></table>
      <div class="row-between"><span>قبل الخصم</span><b>${money(sale.sub || 0)}</b></div>
      <div class="row-between"><span>خصم</span><b>${money(sale.discount || 0)}</b></div>
      <div class="row-between total"><span>الإجمالي</span><b>${money(sale.total || 0)}</b></div>
    </div>`;
  // الدرج بيفتح لو الفاتورة فيها كاش
  const cashPaid = Array.isArray(sale.payments)
    ? sale.payments.filter(x => x && x.method === "cash").reduce((a, x) => a + Number(x.amount || 0), 0)
    : (sale.payment_method === "cash" || sale.payment_method === "mixed" ? Number(sale.paid || 0) : 0);
  printDoc("receipt", html, { title: "فاتورة بيع", invoice_no: sale.invoice_no || "", total: sale.total || 0, cash: cashPaid > 0 });
}

/* حاسبة سريعة جوه الكاشير */
function openCalculator() {
  let expr = "";
  const m = modal({
    title: "حاسبة",
    body: `<div class="calc">
      <input id="calc-disp" readonly value="0" dir="ltr" style="width:100%;font-size:22px;text-align:left;padding:10px;border-radius:10px;border:1.5px solid var(--line)">
      <div class="calc-keys" style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:10px">
        ${["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "=", "+"].map(k => `<button class="btn btn-ghost" data-k="${k}">${k}</button>`).join("")}
        <button class="btn btn-ghost" data-k="C" style="grid-column:1/3">مسح</button>
        <button class="btn btn-ghost" data-k="⌫" style="grid-column:3/5">حذف</button>
      </div></div>`,
    footer: `<button class="btn btn-primary" data-close>تم</button>`
  });
  const disp = m.body.querySelector("#calc-disp");
  m.body.querySelectorAll("[data-k]").forEach(b => b.onclick = () => {
    const k = b.dataset.k;
    if (k === "C") expr = "";
    else if (k === "⌫") expr = expr.slice(0, -1);
    else if (k === "=") { try { expr = String(Function("return (" + (expr || "0") + ")")()); } catch (e) { expr = "خطأ"; } }
    else expr += k;
    disp.value = expr || "0";
  });
}

/* ===== الورديات ===== */
let SHIFT = null;

async function ensureShift(mount) {
  const bar = document.querySelector("#pos-shift-bar") || (mount && mount.querySelector("#pos-shift-bar"));
  if (!bar) return;
  let r = null;
  try { r = await rpc("api_shift_current", {}); } catch (e) { return; }
  SHIFT = r && r.ok ? r.shift : null;
  if (SHIFT) LS.set("sm.shift", SHIFT); else LS.del("sm.shift");
  S.shift = SHIFT;   // كان بيتسجل في SHIFT بس، فشريط الوردية فوق كان دايمًا "مقفولة"
  const ptShift = document.getElementById("pt-shift");
  if (ptShift) ptShift.textContent = SHIFT ? "مفتوحة" : "مقفولة";
  const dot = document.querySelector("#pt-shift") && document.querySelector("#pt-shift").closest(".pos-top-item")?.querySelector(".dot");
  if (dot) dot.className = "dot " + (SHIFT ? "on" : "off");
  const me = (S.session && S.session.user) || {};
  if (SHIFT) {
    const hoursOpen = (Date.now() - new Date(SHIFT.opened_at).getTime()) / 36e5;
    const stale = hoursOpen >= 12;
    bar.innerHTML = `<span class="badge ${stale ? "badge-red" : "badge-green"}">وردية مفتوحة${stale ? " — من فترة طويلة" : ""}</span>
      <span class="muted">عهدة ${money(SHIFT.opening_float)} — بدأت ${new Date(SHIFT.opened_at).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}${stale ? " — نسيتم تقفيلها؟" : ""}</span>
      <button class="btn btn-ghost btn-sm" id="shift-close">تقفيل الوردية</button>`;
    bar.querySelector("#shift-close").onclick = () => closeShiftDialog(mount);
  } else {
    bar.innerHTML = `<span class="badge badge-amber">مفيش وردية مفتوحة</span>
      ${me.role === "cashier" ? `<span class="muted">افتح وردية قبل البيع</span>` : ""}
      <button class="btn btn-ghost btn-sm" id="shift-open">فتح وردية</button>`;
    bar.querySelector("#shift-open").onclick = () => openShiftDialog(mount);
  }
}

async function openShiftDialog() {
  return new Promise((resolve) => {
    const m = modal({
      title: "فتح وردية",
      body: `<p class="muted">العهدة الافتتاحية هي الكاش اللي في الدرج دلوقتي — <b>اختيارية</b>: سيبها صفر لو الدرج فاضي.</p>
        <label class="field"><span>العهدة الافتتاحية (اختياري)</span>
          <input id="sh-float" type="number" step="0.01" inputmode="decimal" value="0" placeholder="0.00"></label>
        <div class="alert alert-green" style="margin-top:10px">العهدة بتتسجل حركة دخول على الخزينة + قيد محاسبي (مدين نقدية / دائن عهدة الكاشير)، وبتتحسب في المتوقع وقت التقفيل.</div>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-ok>فتح الوردية</button>`
    });
    // لو الكاشير قفل النافذة، لازم الـPromise تتحل بـfalse — وإلا زر «دفع» يعلّق للأبد
    const cancel = m.foot.querySelector("[data-close]");
    if (cancel) cancel.onclick = () => { m.close(); resolve(false); };
    m.el.addEventListener("click", (e) => { if (e.target === m.el) resolve(false); });
    m.foot.querySelector("[data-ok]").onclick = async () => {
      const val = Number(m.body.querySelector("#sh-float").value || 0);
      try {
        const r = await rpc("api_shift_open", { p_opening_float: val, p_warehouse_id: S.warehouseId });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر فتح الوردية");
        toast("الوردية اتفتحت ✅");
        m.close();
        ensureShift();
        resolve(true);
      } catch (e) { toast(e.message, "err"); resolve(false); }
    };
  });
}

/* بيع بالمبلغ: العميل يقول «بـ٥٠ جنيه جبنة» → البرنامج يحسب الكمية من سعر الوحدة */
const WEIGHTY = ["كيلو", "كجم", "كيلوجرام", "جرام", "لتر", "مل", "متر"];
function unitIsWeighty(unitId, item) {
  const u = (cacheGet("units") || []).find(x => x.id === unitId);
  const nm = (u && u.name) || "";
  if (WEIGHTY.some(w => nm.includes(w))) return true;
  const base = (cacheGet("units") || []).find(x => x.id === (item && item.base_unit_id));
  return !!(base && WEIGHTY.some(w => (base.name || "").includes(w)));
}

function openSellByAmount() {
  const items = (cacheGet("items") || []).filter(i => i.active !== false);
  if (!items.length) { toast("مفيش أصناف محمّلة", "warn"); return; }
  const m = modal({
    title: "بيع بالمبلغ",
    wide: true,
    body: `<div class="grid2">
        <label class="field"><span>الصنف</span>
          <input id="sba-find" placeholder="اكتب اسم أو كود الصنف…" autocomplete="off">
          <select id="sba-item" size="1" style="margin-top:6px">
            ${items.slice(0, 300).map(i => `<option value="${esc(i.id)}">${esc(i.name)} — ${money(i.sale_price)}</option>`).join("")}
          </select></label>
        <label class="field"><span>المبلغ المطلوب (جنيه)</span>
          <input id="sba-amount" type="number" step="0.01" inputmode="decimal" placeholder="50"></label>
        <label class="field"><span>الوحدة</span><select id="sba-unit"></select></label>
      </div>
      <div id="sba-preview" class="alert alert-green" style="margin-top:12px">اكتب المبلغ عشان تشوف الكمية المحسوبة قبل الإضافة.</div>
      <div class="alert alert-amber" style="margin-top:8px">الكمية المحسوبة بتظهر قبل الإضافة، والإجمالي بيتظبط على المبلغ بالظبط (أي كسور تقريب بتتحسب في الخصم/الزيادة على السطر).</div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="sba-add">أضف للسلة</button>`
  });
  const find = m.body.querySelector("#sba-find");
  const sel = m.body.querySelector("#sba-item");
  const amountEl = m.body.querySelector("#sba-amount");
  const unitSel = m.body.querySelector("#sba-unit");
  const prev = m.body.querySelector("#sba-preview");
  let calc = null;

  const fillUnits = () => {
    const item = items.find(i => i.id === sel.value);
    if (!item) return;
    const units = (cacheGet("item_units") || []).filter(u => u.item_id === item.id);
    const base = units.find(u => u.is_default_sale) || units.find(u => u.is_base) || units[0];
    unitSel.innerHTML = units.length
      ? units.map(u => `<option value="${esc(u.unit_id)}" ${base && u.id === base.id ? "selected" : ""}>${esc(refName("units", u.unit_id))}${Number(u.factor) > 1 ? " ×" + num(u.factor, 3) : ""} — ${money(priceFor(item, u.unit_id))}</option>`).join("")
      : `<option value="">${esc(refName("units", item.base_unit_id) || "وحدة")}</option>`;
    compute();
  };

  const compute = () => {
    const item = items.find(i => i.id === sel.value);
    const amount = Number(amountEl.value || 0);
    calc = null;
    if (!item) { prev.textContent = "اختار صنف."; return; }
    if (!(amount > 0)) { prev.textContent = "اكتب المبلغ عشان تشوف الكمية المحسوبة قبل الإضافة."; prev.className = "alert alert-green"; return; }
    const unitId = unitSel.value || item.base_unit_id;
    const price = priceFor(item, unitId);
    if (!(price > 0)) { prev.textContent = "الصنف مالوش سعر بيع محدد — ظبط السعر الأول."; prev.className = "alert alert-amber"; return; }
    const weighty = unitIsWeighty(unitId, item);
    if (weighty) {
      // بنقرّب الكمية لفوق ٣ خانات، وبعدين بنخصم الفرق على السطر — كده الإجمالي = المبلغ بالظبط
      const qty = Math.ceil((amount / price) * 1000 - 1e-9) / 1000;
      const lineTotal = Math.round(qty * price * 100) / 100;
      const diff = Math.round((lineTotal - amount) * 100) / 100;
      calc = { item, unitId, price, qty, lineTotal, diff, amount, weighty };
      prev.className = "alert alert-green";
      prev.innerHTML = `الكمية المحسوبة: <b>${num(qty, 3)} ${esc(refName("units", unitId) || "")}</b> × ${money(price)} = <b>${money(lineTotal)}</b>`
        + (diff > 0.004 ? ` · هيتم خصم <b>${money(diff)}</b> من السطر عشان الإجمالي يساوي ${money(amount)} بالظبط` : "");
    } else {
      const qty = Math.floor((amount / price) * 1000) / 1000;
      const whole = Math.floor(qty);
      const lineTotal = Math.round(whole * price * 100) / 100;
      const left = Math.round((amount - lineTotal) * 100) / 100;
      calc = { item, unitId, price, qty: whole, lineTotal, diff: left, amount, weighty: false };
      prev.className = "alert alert-amber";
      prev.innerHTML = `الكمية المحسوبة: <b>${num(whole, 0)} ${esc(refName("units", unitId) || "وحدة")}</b> × ${money(price)} = <b>${money(lineTotal)}</b>`
        + (left > 0.004 ? ` · الباقي <b>${money(left)}</b> مش مكمّل وحدة كاملة — هيفضل على العميل أو تحوّله لصنف تاني` : "");
    }
  };

  find.oninput = () => {
    const q = find.value.trim().toLowerCase();
    if (!q) return;
    const found = items.filter(i => (i.name || "").toLowerCase().includes(q) || String(i.code || "").includes(q)).slice(0, 50);
    sel.innerHTML = found.map(i => `<option value="${esc(i.id)}">${esc(i.name)} — ${money(i.sale_price)}</option>`).join("");
    if (found.length) fillUnits();
  };
  sel.onchange = fillUnits;
  unitSel.onchange = compute;
  amountEl.oninput = compute;
  fillUnits();
  setTimeout(() => find.focus(), 80);

  m.foot.querySelector("#sba-add").onclick = () => {
    if (!calc || !(calc.qty > 0)) { toast("اختار صنف واكتب مبلغ صحيح", "err"); return; }
    addToCart(calc.item.id, calc.unitId, calc.qty);
    const line = CART.lines.find(l => l.item_id === calc.item.id && l.unit_id === calc.unitId);
    if (line) {
      line.unit_price = calc.price;
      // نظبط إجمالي السطر على المبلغ المطلوب بالظبط (خصم فرق التقريب)
      const raw = Math.round(line.qty * line.unit_price * 100) / 100;
      const target = Math.round(Number(calc.amount || 0) * 100) / 100;
      const delta = Math.round((raw - target) * 100) / 100;
      line.discount = delta > 0.004 ? delta : 0;
      drawCart();
    }
    toast("اتضاف: " + calc.item.name + " — " + num(calc.qty, 3));
    m.close();
  };
}

/* إرسال آخر فاتورة على واتساب */
async function waSendLastSale() {
  try {
    const rows = await rest("sales", { filters: "store_id=eq." + storeId() + "&status=eq.posted", order: "created_at.desc", limit: 1 });
    const last = (rows || [])[0];
    if (!last) { toast("مفيش فواتير لسه", "warn"); return; }
    if (!last.customer_id) {
      const custs = (cacheGet("customers") || []).filter(c => c.phone);
      if (!custs.length) { toast("مفيش عميل برقم مسجل — اختار عميل على الفاتورة الأول", "warn"); return; }
      const pick = prompt("فاتورة بدون عميل — اكتب رقم واتساب:", "");
      if (!pick) return;
      const r = await rpc("api_sale_receipt", { p_sale_id: last.id });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر جلب الفاتورة");
      waOpen(pick, waReceiptText(r));
      return;
    }
    waSendSale(last.id);
  } catch (e) { toast(errMsg(e, "محتاج نت لجلب الفاتورة"), "err"); }
}

/* تسجيل مصروف من الكاشير (بيخصم من المتوقع وبيتعمل له قيد) */
function openExpenseDialog() {
  const reasons = ["بضاعة ناقصة", "مصاريف نقل", "كهربا / مياه", "إيجار", "مرتبات / يوميات", "مواصلات", "صيانة", "نظافة", "مصروف نثري", "أخرى"];
  const m = modal({
    title: "تسجيل مصروف",
    body: `<div class="grid2">
        <label class="field"><span>سبب المصروف</span>
          <select id="ex-reason">${reasons.map((r, i) => `<option value="${esc(r)}" ${i === 0 ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></label>
        <label class="field"><span>المبلغ</span>
          <input id="ex-amount" type="number" step="0.01" inputmode="decimal" placeholder="0.00"></label>
        <label class="field"><span>طريقة الدفع</span>
          <select id="ex-method">
            <option value="drawer" selected>كاش من الدرج</option>
            <option value="safe">من الخزنة</option>
            <option value="card">فيزا / تحويل</option>
          </select></label>
        <label class="field"><span>سبب تاني (لو «أخرى»)</span><input id="ex-other" placeholder="اكتب السبب"></label>
      </div>
      <label class="field" style="margin-top:8px"><span>ملاحظات (اختياري)</span><input id="ex-note"></label>
      <div class="alert alert-amber" style="margin-top:10px">المصروف بيتخصم من المتوقع في الوردية فورًا، وبيتعمل له قيد (مدين مصروف / دائن نقدية).</div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="ex-save">تسجيل المصروف</button>`
  });
  const amount = m.body.querySelector("#ex-amount");
  setTimeout(() => amount && amount.focus(), 100);
  m.foot.querySelector("#ex-save").onclick = async () => {
    const reason = (m.body.querySelector("#ex-reason").value === "أخرى"
      ? (m.body.querySelector("#ex-other").value || "").trim()
      : m.body.querySelector("#ex-reason").value);
    const val = Number(amount.value || 0);
    if (!reason) { toast("اكتب سبب المصروف", "err"); return; }
    if (!(val > 0)) { toast("اكتب مبلغ أكبر من صفر", "err"); return; }
    const payload = {
      reason, amount: val, method: m.body.querySelector("#ex-method").value,
      note: m.body.querySelector("#ex-note").value || null,
      shift_id: (S.shift && S.shift.id) || (SHIFT && SHIFT.id) || null
    };
    try {
      const r = await rpc("api_expense_create", { p: payload });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر تسجيل المصروف");
      m.close();
      toast("اتسجل المصروف " + money(val) + " — اتخصم من الوردية ✅");
      refreshAll(["cash_movements"]).catch(() => {});
      if (typeof drawTotals === "function") { try { drawTotals(); } catch (e) {} }
    } catch (e) { toast(errMsg(e, "تعذر تسجيل المصروف"), "err"); }
  };
}

async function closeShiftDialog() {
  if (!SHIFT) return;
  let sum = null, offlineSum = false;
  if (S.online) {
    try { sum = await rpc("api_shift_summary", { p_shift_id: SHIFT.id }); }
    catch (e) { if (!isNetError(e)) { toast(errMsg(e, "تعذر جلب ملخص الوردية"), "err"); return; } offlineSum = true; }
  } else offlineSum = true;
  if (offlineSum) {
    if (typeof shiftSummaryLocal !== "function") { toast("محتاج نت لعرض ملخص الوردية", "err"); return; }
    sum = shiftSummaryLocal(SHIFT.id);
  }
  if (!sum || !sum.ok) { toast((sum && sum.message) || "تعذر جلب ملخص الوردية", "err"); return; }
  const blind = sum.blind != null ? !!sum.blind : blindCountOn();
  const expD = Number((sum.expected_drawer != null ? sum.expected_drawer : sum.expected_cash) || 0);
  const expS = Number(sum.expected_safe || 0);
  const cashTotal = sum.sales_cash != null ? Number(sum.sales_cash) : null;
  const cardTotal = sum.sales_card != null ? Number(sum.sales_card) : null;
  const m = modal({
    title: "تقفيل وردية",
    wide: true,
    body: `<div class="grid2">
        <div class="row-between"><span>عدد الفواتير</span><b>${num(sum.sales_count, 0)}</b></div>
        <div class="row-between"><span>إجمالي المبيعات</span><b>${money(sum.sales_total)}</b></div>
        <div class="row-between"><span>مبيعات نقدية</span><b>${cashTotal == null ? "—" : money(cashTotal)}</b></div>
        <div class="row-between"><span>مبيعات فيزا / محفظة</span><b>${cardTotal == null ? "—" : money(cardTotal)}</b></div>
        <div class="row-between"><span>مبيعات آجلة</span><b>${money(sum.credit_total)}</b></div>
        <div class="row-between"><span>المرتجعات</span><b>${money(sum.returns_total)}</b></div>
        <div class="row-between"><span>عهدة افتتاحية</span><b>${money(sum.shift.opening_float)}</b></div>
        <div class="row-between"><span>مصروفات الوردية</span><b>${money(sum.expenses_total || 0)}${sum.expenses_count ? ` <span class="muted">(${num(sum.expenses_count, 0)})</span>` : ""}</b></div>
      </div>
      ${blind
        ? `<div class="alert alert-amber" style="margin-top:10px">عدّ أعمى: اكتب المبلغ اللي عديته في الدرج بنفسك. الفرق هيظهرلك بعد ما تدوس «تقفيل».</div>`
        : `<div class="grid2" style="margin-top:10px">
        <div class="row-between"><span>المتوقع في الدرج</span><b id="sh-exp-d">${money(expD)}</b></div>
        <div class="row-between"><span>المتوقع في الخزنة</span><b id="sh-exp-s">${money(expS)}</b></div>
      </div>`}
      <div class="grid2" style="margin-top:10px">
        <label class="field"><span>الكاش الموجود في الدرج</span>
          <input id="sh-counted-d" type="number" step="0.01" inputmode="decimal" placeholder="اكتب المبلغ اللي عديته" value=""></label>
        <label class="field"><span>الكاش الموجود في الخزنة</span>
          <input id="sh-counted-s" type="number" step="0.01" inputmode="decimal" placeholder="اختياري" value=""></label>
      </div>
      ${blind ? "" : `<div class="grid3" style="margin-top:6px">
        <div class="row-between"><span>فرق الدرج</span><b id="sh-diff-d">0.00</b></div>
        <div class="row-between"><span>فرق الخزنة</span><b id="sh-diff-s">0.00</b></div>
        <div class="row-between"><span>إجمالي الفرق</span><b id="sh-diff-t">0.00</b></div>
      </div>`}
      ${sum.local ? `<div class="alert alert-amber" style="margin-top:10px">الملخص محسوب على الجهاز (أوفلاين)${sum.queued_sales ? ` — فيه ${num(sum.queued_sales, 0)} فاتورة لسه بتتزامن` : ""}. هيتطابق مع السيرفر لما النت يرجع.</div>` : ""}
      <label class="field" style="margin-top:10px"><span>ملاحظات</span><input id="sh-notes" placeholder="اختياري"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-ok>تقفيل</button>`
  });
  const counted = m.body.querySelector("#sh-counted-d");
  const countedS = m.body.querySelector("#sh-counted-s");
  const paintDiff = (el, v) => {
    if (!el) return;
    if (v == null) { el.textContent = "—"; el.style.color = ""; el.style.fontWeight = ""; return; }
    el.textContent = (v > 0 ? "+" : "") + money(v);
    el.style.color = v < 0 ? "#B91C1C" : (v > 0 ? "#1D4ED8" : "#0F766E");
    el.style.fontWeight = v ? "800" : "";
  };
  const upd = () => {
    if (blind) return;   // الأعمى: مفيش فرق ظاهر قبل التقفيل
    const typed = String(counted.value).trim() !== "";
    const d = Math.round((Number(counted.value || 0) - expD) * 100) / 100;
    const sv = Math.round((Number(countedS.value || 0) - expS) * 100) / 100;
    paintDiff(m.body.querySelector("#sh-diff-d"), typed ? d : null);
    paintDiff(m.body.querySelector("#sh-diff-s"), typed ? sv : null);
    paintDiff(m.body.querySelector("#sh-diff-t"), typed ? Math.round((d + sv) * 100) / 100 : null);
  };
  counted.oninput = upd; countedS.oninput = upd; upd();
  m.foot.querySelector("[data-ok]").onclick = async () => {
    if (String(counted.value).trim() === "") { toast("اكتب المبلغ اللي عديته في الدرج الأول", "warn"); counted.focus(); return; }
    const countedVal = Number(counted.value || 0);
    const countedSafe = Number(countedS.value || 0);
    const notesVal = m.body.querySelector("#sh-notes").value || null;
    const goOffline = async () => {
      const localExp = Number(sum.expected_drawer != null ? sum.expected_drawer : (sum.expected_cash || 0));
      queueOp({ kind: "rpc", fn: "api_shift_close", args: { p_shift_id: SHIFT.id, p_counted_cash: countedVal, p_notes: notesVal, p_counted_safe: countedSafe } });
      LS.del("sm.shift");
      m.close();
      toast("الوردية اتقفلت على الجهاز — هتتسجل على السيرفر لما النت يرجع", "warn");
      printShiftReceipt(Object.assign({}, sum, { expected_safe: expS, counted_safe: countedSafe }),
        countedVal, Math.round((countedVal - localExp) * 100) / 100);
      showShiftResult({
        expected_drawer: localExp, counted_drawer: countedVal,
        diff_drawer: Math.round((countedVal - localExp) * 100) / 100,
        diff_safe: Math.round((countedSafe - expS) * 100) / 100,
        sales_cash: sum.sales_cash, sales_card: sum.sales_card, sales_credit: sum.credit_total,
        offline: true
      });
      SHIFT = null; S.shift = null;
      ensureShift();
    };
    if (!S.online) { await goOffline(); return; }
    try {
      const r = await rpc("api_shift_close", { p_shift_id: SHIFT.id, p_counted_cash: countedVal, p_notes: notesVal, p_counted_safe: countedSafe });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر تقفيل الوردية");
      m.close();
      printShiftReceipt(Object.assign({}, sum, { expected_safe: r.expected_safe, counted_safe: r.counted_safe }),
        countedVal, r.difference);
      showShiftResult(r);
      LS.del("sm.shift");
      SHIFT = null;
      ensureShift();
    } catch (e) {
      if (isNetError(e)) { await goOffline(); return; }
      toast(e.message, "err");
    }
  };
}

/* المفتاح: عدّ أعمى للكاشير (المدير والمالك بيشوفوا كل حاجة دايمًا) */
function blindCountOn() {
  const st = (cacheGet("store_settings") || [])[0] || {};
  const role = (S.session && S.session.user && S.session.user.role) || "";
  return role === "cashier" && st.blind_shift_count !== false;
}

/* نتيجة التقفيل: عجز أحمر بالسالب، متطابق أخضر، زيادة خضراء بالموجب */
function showShiftResult(r) {
  const d = Number(r.diff_drawer != null ? r.diff_drawer : (r.difference || 0));
  const ds = Number(r.diff_safe || 0);
  const label = d < 0 ? "عجز" : (d > 0 ? "زيادة" : "متطابق");
  const color = d < 0 ? "#B91C1C" : (d > 0 ? "#1D4ED8" : "#0F766E");
  const signed = (v) => (v > 0 ? "+" : "") + money(v);
  const m = modal({
    title: "نتيجة تقفيل الوردية",
    body: `<div style="text-align:center;padding:6px 0 12px">
        <div class="muted">فرق الدرج</div>
        <div style="font-size:30px;font-weight:800;color:${color};direction:ltr">${signed(d)}</div>
        <div style="font-weight:800;color:${color}">${label}</div>
      </div>
      <div class="grid2">
        <div class="row-between"><span>المتوقع في الدرج</span><b>${money(r.expected_drawer != null ? r.expected_drawer : r.expected_cash)}</b></div>
        <div class="row-between"><span>المعدود في الدرج</span><b>${money(r.counted_drawer != null ? r.counted_drawer : r.counted_cash)}</b></div>
        ${r.diff_safe != null ? `<div class="row-between"><span>فرق الخزنة</span><b style="color:${ds < 0 ? "#B91C1C" : (ds > 0 ? "#1D4ED8" : "#0F766E")}">${signed(ds)}</b></div>` : ""}
        ${r.sales_cash != null ? `<div class="row-between"><span>مبيعات نقدية</span><b>${money(r.sales_cash)}</b></div>` : ""}
        ${r.sales_card != null ? `<div class="row-between"><span>مبيعات فيزا / محفظة</span><b>${money(r.sales_card)}</b></div>` : ""}
        ${r.sales_credit != null ? `<div class="row-between"><span>مبيعات آجلة</span><b>${money(r.sales_credit)}</b></div>` : ""}
      </div>
      ${r.offline ? `<div class="alert alert-amber" style="margin-top:10px">النت مقطوع — التقفيل محفوظ على الجهاز وهيتسجل لما النت يرجع.</div>` : ""}`,
    footer: `<button class="btn btn-primary" data-close>تم</button>`
  });
  return m;
}

function printShiftReceipt(sum, counted, difference) {
  const d = Number(difference || 0);
  const label = d < 0 ? "عجز" : (d > 0 ? "زيادة" : "متطابق");
  const html = `<div id="receipt" class="receipt">
      <p class="muted">تقفيل وردية — ${esc(fmtDT(new Date().toISOString()))}</p>
      <div class="row-between"><span>عدد الفواتير</span><b>${num(sum.sales_count, 0)}</b></div>
      <div class="row-between"><span>إجمالي المبيعات</span><b>${money(sum.sales_total)}</b></div>
      ${sum.sales_cash != null ? `<div class="row-between"><span>مبيعات نقدية</span><b>${money(sum.sales_cash)}</b></div>` : ""}
      ${sum.sales_card != null ? `<div class="row-between"><span>مبيعات فيزا / محفظة</span><b>${money(sum.sales_card)}</b></div>` : ""}
      <div class="row-between"><span>مبيعات آجلة</span><b>${money(sum.credit_total || sum.sales_credit || 0)}</b></div>
      <div class="row-between"><span>المرتجعات</span><b>${money(sum.returns_total)}</b></div>
      <div class="row-between"><span>عهدة افتتاحية</span><b>${money(sum.shift.opening_float)}</b></div>
      <div class="row-between"><span>الكاش المتوقع</span><b>${money(sum.expected_cash)}</b></div>
      <div class="row-between"><span>الكاش المعدود</span><b>${money(counted)}</b></div>
      <div class="row-between total"><span>الفرق (${label})</span><b>${(d > 0 ? "+" : "") + money(d)}</b></div>
      <p class="muted">توقيع الكاشير: ____________</p>
    </div>`;
  printDoc("receipt", html, { title: "تقفيل وردية", total: sum.sales_total });
}

/* ===== تعليق واستئناف ===== */
async function holdSale(mount) {
  if (!CART.lines.length) { toast("السلة فاضية", "err"); return; }
  const label = prompt("اسم أو ملاحظة للفاتورة المعلّقة:", "عميل " + new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
  if (label === null) return;
  const payload = { lines: CART.lines, customerId: CART.customerId, discount: CART.discount, total: cartTotals().total };
  try {
    const r = await rpc("api_hold_save", { p_label: label, p_payload: payload });
    if (!r || !r.ok) throw new Error("تعذر التعليق");
    posClear(); POS.paidOverride = null; drawCart();
    toast("الفاتورة اتعُلقت");
  } catch (e) {
    const list = LS.get("sm.holds", []);
    list.push({ id: uid(), label, payload, at: Date.now() });
    LS.set("sm.holds", list);
    posClear(); POS.paidOverride = null; drawCart();
    toast("اتعلقت محليًا — هتتزامن لما النت يرجع", "warn");
  }
}

async function resumeSale(mount) {
  const PAGE = 50;
  let rows = [];
  let more = true;
  let loading = false;

  const fetchPage = async (beforeTs) => {
    const base = "store_id=eq." + (S.session.store ? S.session.store.id : "");
    const filters = base + (beforeTs ? "&created_at=lt." + encodeURIComponent(beforeTs) : "");
    const data = await rest("holds", { filters, order: "created_at.desc", limit: PAGE });
    return (data || []).map(r => ({ id: r.id, label: r.label, payload: r.payload, at: r.created_at, remote: true }));
  };

  const m = modal({
    title: "فواتير معلقة",
    wide: true,
    body: `<div class="toolbar" style="margin-bottom:10px">
        <input id="hd-q" placeholder="ابحث في الملاحظة أو الإجمالي…" style="flex:1;min-width:180px">
        <span class="muted" id="hd-count" style="font-size:12px">—</span>
      </div>
      <div id="hd-list"><div class="empty">جارٍ التحميل…</div></div>
      <div style="text-align:center;margin-top:10px"><button class="btn btn-ghost btn-sm hidden" id="hd-more">تحميل المزيد</button></div>`
  });

  const draw = () => {
    const q = (m.body.querySelector("#hd-q").value || "").trim().toLowerCase();
    const list = q ? rows.filter(r => String(r.label || "").toLowerCase().includes(q) || String((r.payload && r.payload.total) || "").includes(q)) : rows;
    m.body.querySelector("#hd-count").textContent = `${num(list.length, 0)} من ${num(rows.length, 0)} معلقة`;
    m.body.querySelector("#hd-list").innerHTML = `<div class="table-wrap" style="max-height:52vh"><table>
        <thead><tr><th>الملاحظة</th><th>الإجمالي</th><th>الوقت</th><th></th></tr></thead><tbody>
        ${list.map(r => `<tr data-id="${esc(r.id)}" data-remote="${r.remote ? 1 : 0}">
          <td>${esc(r.label || "—")}</td><td>${money((r.payload && r.payload.total) || 0)}</td>
          <td class="muted">${esc(new Date(r.at).toLocaleString("en-GB"))}</td>
          <td><button class="btn btn-primary btn-sm" data-load>استئناف</button>
              <button class="icon-btn" data-del>${ic("trash", 14)}</button></td></tr>`).join("")
          || `<tr><td colspan="4"><div class="empty">مفيش فواتير معلقة</div></td></tr>`}
        </tbody></table></div>`;
    m.body.querySelectorAll("[data-load]").forEach(b => b.onclick = () => {
      const row = rows.find(r => r.id === b.closest("tr").dataset.id);
      if (!row) return;
      CART.lines = (row.payload.lines || []).map(l => ({ ...l }));
      CART.customerId = row.payload.customerId || null;
      CART.discount = row.payload.discount || 0;
      POS.paidOverride = null;
      m.close(); drawCart(); toast("الفاتورة رجعت للسلة");
    });
    m.body.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      const tr = b.closest("tr");
      if (tr.dataset.remote === "1") { try { await rpc("api_hold_delete", { p_id: tr.dataset.id }); } catch (e) {} }
      else { LS.set("sm.holds", LS.get("sm.holds", []).filter(x => x.id !== tr.dataset.id)); }
      rows = rows.filter(r => r.id !== tr.dataset.id);
      draw();
    });
    m.body.querySelector("#hd-more").classList.toggle("hidden", !more);
  };

  const loadMore = async () => {
    if (loading) return;
    loading = true;
    const btn = m.body.querySelector("#hd-more");
    btn.textContent = "بيحمّل…";
    try {
      const last = rows.length ? rows[rows.length - 1].at : null;
      const page = await fetchPage(last);
      rows = rows.concat(page);
      more = page.length === PAGE;
    } catch (e) {
      rows = rows.length ? rows : LS.get("sm.holds", []);
      more = false;
    } finally {
      loading = false;
      btn.textContent = "تحميل المزيد";
      draw();
    }
  };

  m.body.querySelector("#hd-q").oninput = draw;
  m.body.querySelector("#hd-more").onclick = loadMore;
  await loadMore();
  if (!rows.length) toast("مفيش فواتير معلقة", "warn");
}

/* ===== شاشة فحص السعر ===== */
function renderPriceCheck(mount) {
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>فحص سعر</h3><span class="muted">امسح باركود أو اكتب كود/اسم الصنف</span></div>
      <div class="panel-body">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="pc-input" class="pos-search" style="flex:1;min-width:240px" placeholder="باركود أو اسم الصنف…" autocomplete="off">
          <button class="btn btn-primary" id="pc-go">فحص</button>
        </div>
        <div id="pc-suggest" class="suggest" style="margin-top:8px"></div>
        <div id="pc-result" style="margin-top:16px"></div>
      </div>
    </div>`;
  const input = mount.querySelector("#pc-input"), box = mount.querySelector("#pc-result");
  const sug = mount.querySelector("#pc-suggest");

  const show = (r) => {
    const it = r.item;
    const units = (it.units || []).map(u => `<tr>
        <td>${esc(u.name)}${u.is_base ? ' <span class="badge badge-green">أساسية</span>' : ""}</td>
        <td>${num(u.factor, 3)}</td>
        <td><b>${money(u.sale_price || 0)}</b></td>
        <td>${u.purchase_price ? money(u.purchase_price) : "—"}</td></tr>`).join("");
    const whs = (it.warehouses || []).map(w => `<span class="pill" style="margin:2px">${esc(w.name)}: <b>${num(w.qty, 2)}</b></span>`).join("");
    box.innerHTML = `<div class="panel" style="background:#fff">
        <div class="panel-body">
          <div class="muted" style="font-size:12.5px">كود ${esc(it.code || "—")}${(it.barcodes || []).length ? " · باركود " + esc((it.barcodes || []).join(" / ")) : ""}</div>
          <h2 style="margin:4px 0 10px;font-size:24px">${esc(it.name)}</h2>
          <div style="display:flex;gap:28px;flex-wrap:wrap;align-items:flex-end">
            <div><div class="muted">سعر البيع</div><b style="font-size:38px;color:#0F5132;line-height:1.1">${money(it.sale_price)}</b></div>
            <div><div class="muted">المتاح في المخازن</div><b style="font-size:26px">${num(it.stock, 2)}</b></div>
            <div><div class="muted">آخر سعر بيع</div><b style="font-size:18px">${it.last_sale_price ? money(it.last_sale_price) : "—"}</b>
              <div class="muted" style="font-size:11px">${it.last_sale_date ? esc(fmtDT(it.last_sale_date)) : ""}</div></div>
            <div><div class="muted">متوسط التكلفة</div><b style="font-size:18px">${money(it.avg_cost || 0)}</b></div>
            <div><div class="muted">حد الطلب</div><b style="font-size:18px">${num(it.min_qty, 0)}</b></div>
          </div>
          ${whs ? `<div style="margin-top:12px">${whs}</div>` : ""}
          ${(it.units || []).length > 1 ? `<div class="table-wrap" style="margin-top:14px"><table>
            <thead><tr><th>الوحدة</th><th>المعامل</th><th>سعر البيع</th><th>سعر الشراء</th></tr></thead>
            <tbody>${units}</tbody></table></div>` : ""}
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
            <button class="btn btn-primary" id="pc-add">أضف للسلة (كاشير)</button>
            <button class="btn btn-ghost" id="pc-again">فحص صنف تاني</button>
          </div>
        </div></div>`;
    const addBtn = box.querySelector("#pc-add");
    if (addBtn) addBtn.onclick = () => {
      addToCart(it.id, null, 1);
      toast("اتضاف للسلة: " + it.name);
      location.hash = "#/pos";
    };
    const again = box.querySelector("#pc-again");
    if (again) again.onclick = () => { box.innerHTML = ""; input.value = ""; input.focus(); };
  };

  const run = async (codeArg) => {
    const code = String(codeArg == null ? input.value : codeArg).trim();
    if (!code) return;
    sug.innerHTML = "";
    box.innerHTML = `<p class="muted">بيدوّر…</p>`;
    try {
      const r = await rpc("api_price_check", { p_code: code });
      if (!r || !r.ok) { box.innerHTML = `<div class="alert alert-red">${esc((r && r.message) || "الصنف مش موجود")}</div>`; return; }
      show(r);
      input.value = "";
    } catch (e) { box.innerHTML = `<div class="alert alert-amber">${esc(errMsg(e,"محتاج نت لفحص السعر"))}</div>`; }
  };

  // بحث بالاسم وأنت بتكتب
  input.oninput = () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) { sug.innerHTML = ""; return; }
    const found = (cacheGet("items") || []).filter(i => i.active !== false)
      .filter(i => (i.name || "").toLowerCase().includes(q) || String(i.code || "").includes(q)).slice(0, 6);
    sug.innerHTML = found.map(i => `<button class="chip" data-pick="${esc(i.id)}">${esc(i.name)} — ${money(i.sale_price)}</button>`).join("");
    sug.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => {
      const it = (cacheGet("items") || []).find(x => x.id === b.dataset.pick);
      if (it) run(it.code || it.name);
    });
  };
  mount.querySelector("#pc-go").onclick = () => run();
  input.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const first = sug.querySelector("[data-pick]");
    if (first) { first.click(); return; }
    run();
  };
  setTimeout(() => input.focus(), 50);
}

/* إعادة طباعة آخر فاتورة من غير ما تسيب الكاشير */
async function reprintLastSale() {
  try {
    const rows = await rest("sales", { filters: "store_id=eq." + (S.session.store ? S.session.store.id : "") + "&status=eq.posted", order: "created_at.desc", limit: 1 });
    const last = (rows || [])[0];
    if (!last) { toast("مفيش فواتير بعد", "warn"); return; }
    const r = await rpc("api_sale_receipt", { p_sale_id: last.id });
    if (!r || !r.ok) throw new Error((r && r.message) || "تعذر جلب الفاتورة");
    printReceipt({
      invoice_no: r.sale.invoice_no,
      lines: (r.items || []).map(i => ({ name: i.name, qty: i.qty, unit_price: i.unit_price, discount: i.discount || 0 })),
      sub: r.sale.subtotal, discount: r.sale.discount, total: r.sale.total
    });
  } catch (e) { toast(e.message, "err"); }
}

/* أصناف بديلة لما الصنف يخلص */
function openSubstitutes(item) {
  const items = cacheGet("items").filter(i => i.active !== false);
  const manual = (item.substitute_ids || []).map(id => items.find(i => i.id === id)).filter(Boolean);
  const auto = items.filter(i => i.id !== item.id && i.category_id && i.category_id === item.category_id && stockOf(i.id) > 0);
  const list = manual.length ? manual : auto;
  const m = modal({
    title: "الصنف ده خلص — بدائل متاحة",
    body: `<p class="muted">${esc(item.name)} رصيده صفر. دي أصناف بديلة ${manual.length ? "محددة" : "من نفس القسم"} وعندها رصيد:</p>
      <div class="table-wrap"><table><thead><tr><th>الصنف</th><th>السعر</th><th>المتاح</th><th></th></tr></thead>
      <tbody>${list.map(i => `<tr><td class="wrap">${esc(i.name)}</td><td>${money(i.sale_price)}</td><td>${num(stockOf(i.id), 2)}</td>
        <td><button class="btn btn-primary btn-sm" data-add="${esc(i.id)}">أضف</button></td></tr>`).join("")
        || `<tr><td colspan="4"><div class="empty">مفيش بدائل متاحة</div></td></tr>`}</tbody></table></div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>`
  });
  m.body.querySelectorAll("[data-add]").forEach(b => b.onclick = () => { addToCart(b.dataset.add); m.close(); });
}
