/* pos.js — الكاشير: بحث/باركود، سلة، خصم، دفع، طباعة، ويعمل أوفلاين */
const CART = { lines: [], discount: 0, customerId: null, method: "cash" };
const POS = { cat: "", paidOverride: null };

function posClear() { CART.lines = []; CART.discount = 0; CART.method = "cash"; }

function stockOf(itemId) {
  const rows = cacheGet("item_stock").filter(s => s.item_id === itemId);
  return rows.reduce((a, r) => a + Number(r.qty || 0), 0);
}

function unitName(id) { const u = cacheGet("units").find(x => x.id === id); return u ? u.name : ""; }

function cartTotals() {
  const sub = CART.lines.reduce((a, l) => a + (l.qty * l.unit_price - l.discount), 0);
  const total = Math.max(0, sub - Number(CART.discount || 0));
  return { sub: Math.round(sub * 100) / 100, total: Math.round(total * 100) / 100 };
}

function renderPOS(mount) {
  const pcfg = screenCfg("pos");
  const items = cacheGet("items").filter(i => i.active !== false);
  const custs = cacheGet("customers");
  const cats = cacheGet("categories");
  const whs = cacheGet("warehouses");
  const accs = cacheGet("accounts").filter(a => a.active !== false);
  POS.cat = POS.cat || "";
  mount.innerHTML = `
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
          <div class="spacer"></div><button class="icon-btn" id="cart-clear" title="تفريغ">${ic("trash")}</button></div>
        <div class="cart-lines" id="cart-lines"></div>
        <div class="cart-foot">
          <div class="grid2" style="gap:8px;margin-bottom:8px">
            <label class="field" style="margin:0"><span>المخزن</span>
              <select id="pos-wh">${whs.map(w => `<option value="${esc(w.id)}" ${w.id === S.warehouseId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
            <label class="field" style="margin:0"><span>الخزينة / الحساب</span>
              <select id="pos-acc">${accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
          </div>
          <label class="field" style="margin:0 0 8px"><span>العميل</span>
            <select id="pos-customer"><option value="">عميل نقدي</option>
              ${custs.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label>
          <div class="row-between"><span>الإجمالي قبل الخصم</span><b id="t-sub">0.00</b></div>
          ${pcfg.allow_discount === false || !can("items.price") ? "" : `<label class="field" style="margin:8px 0"><span>خصم</span>
            <input id="pos-discount" type="number" step="0.01" value="${CART.discount || 0}"></label>`}
          <div class="row-between total"><span>الإجمالي</span><b id="t-total">0.00</b></div>
          <label class="field" style="margin:8px 0"><span>المدفوع</span>
            <input id="pos-paid" type="number" step="0.01" value="0"></label>
          <div class="row-between" id="pos-change-row"><span>الباقي / الفكة</span><b id="t-change">0.00</b></div>
          <div class="pay-row">
            <button class="btn btn-ghost" data-pay="cash">كاش</button>
            <button class="btn btn-ghost" data-pay="card">فيزا</button>
            ${pcfg.allow_credit === false ? "" : `<button class="btn btn-ghost" data-pay="credit">آجل</button>`}
            <button class="btn btn-ghost" id="pos-calc" type="button">حاسبة</button>
          </div>
          <button class="btn btn-primary btn-block" id="pos-pay">دفع وطباعة</button>
          <p class="muted" id="pos-net">${S.online ? "متصل" : "أوفلاين — الفاتورة هتتحفظ وتترحّل لما النت يرجع"}</p>
        </div>
      </div>
    </div>`;

  const grid = mount.querySelector("#pos-grid");
  const hueOf = (name) => { let h = 0; for (let i = 0; i < (name || "").length; i++) h = (h * 31 + name.charCodeAt(i)) % 360; return h; };
  const catName = (id) => { const c = cats.find(x => x.id === id); return c ? c.name : ""; };

  const drawCats = () => {
    const box = mount.querySelector("#pos-cats");
    box.innerHTML = `<button class="cat-chip ${POS.cat === "" ? "active" : ""}" data-cat="">كل الأصناف</button>` +
      cats.map(c => `<button class="cat-chip ${POS.cat === c.id ? "active" : ""}" data-cat="${esc(c.id)}">${esc(c.name)}</button>`).join("");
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
      return `<button class="prod prod-card" data-id="${esc(i.id)}" style="--h:${hue}">
        <span class="prod-avatar">${esc((i.name || "؟").trim().charAt(0))}</span>
        <span class="prod-name">${esc(i.name)}</span>
        <span class="prod-price">${money(i.sale_price)}</span>
        <span class="prod-stock">${num(stockOf(i.id), 2)}</span>
      </button>`;
    }).join("") || `<div class="empty">مفيش أصناف مطابقة</div>`;
    grid.querySelectorAll("[data-id]").forEach(b => b.onclick = () => addToCart(b.dataset.id));
  };

  const search = mount.querySelector("#pos-search");
  search.oninput = () => drawGrid(search.value);
  search.onkeydown = async (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = search.value.trim();
    if (!code) return;
    const bc = cacheGet("item_barcodes").find(b => b.barcode === code);
    if (bc) { addToCart(bc.item_id, bc.unit_id); search.value = ""; drawGrid(""); return; }
    const item = items.find(i => (i.code || "") === code);
    if (item) { addToCart(item.id); search.value = ""; drawGrid(""); return; }
    // ممكن يكون باركود ميزان
    try {
      const r = await rpc("api_scale_parse", { p_barcode: code });
      if (r && r.ok) { addToCart(r.item_id, null, r.qty); search.value = ""; drawGrid(""); return; }
    } catch (err) { /* أوفلاين: نكمل */ }
    toast("الباركود مش معروف: " + code, "err");
  };

  mount.querySelector("#pos-scale").onclick = () => {
    const code = prompt("باركود الميزان:");
    if (!code) return;
    rpc("api_scale_parse", { p_barcode: code.trim() }).then(r => {
      if (r && r.ok) addToCart(r.item_id, null, r.qty);
      else toast("مش قادر أفك الباركود", "err");
    }).catch(() => toast("محتاج نت لفك باركود الميزان", "warn"));
  };

  mount.querySelector("#cart-clear").onclick = () => { posClear(); POS.paidOverride = null; drawCart(); };
  const paidInput = mount.querySelector("#pos-paid");
  if (paidInput) paidInput.oninput = () => { POS.paidOverride = Number(paidInput.value || 0); drawTotals(); };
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
  if (discEl) discEl.oninput = (e) => { CART.discount = Number(e.target.value || 0); drawTotals(); };
  mount.querySelector("#pos-customer").onchange = (e) => { CART.customerId = e.target.value || null; };
  mount.querySelectorAll("[data-pay]").forEach(b => b.onclick = () => {
    CART.method = b.dataset.pay;
    mount.querySelectorAll("[data-pay]").forEach(x => x.classList.toggle("btn-primary", x.dataset.pay === CART.method));
    mount.querySelectorAll("[data-pay]").forEach(x => x.classList.toggle("btn-ghost", x.dataset.pay !== CART.method));
  });
  mount.querySelector("#pos-pay").onclick = () => checkout(mount);

  drawCats();
  drawGrid("");
  drawCart();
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
  const q = Number(qty || 1);
  const existing = CART.lines.find(l => l.item_id === itemId && l.unit_id === (uId || null));
  if (existing) existing.qty = Math.round((existing.qty + q) * 1000) / 1000;
  else CART.lines.push({ item_id: itemId, name: item.name, unit_id: uId, factor, qty: q, unit_price: price, discount: 0 });
  drawCart();
}

function drawCart() {
  const box = document.getElementById("cart-lines");
  if (!box) return;
  box.innerHTML = CART.lines.map((l, idx) => `<div class="cart-line">
      <div class="cl-main">
        <b>${esc(l.name)}</b>
        <span class="muted">${esc(unitName(l.unit_id))} — ${money(l.unit_price)}</span>
      </div>
      <div class="cl-qty">
        <button class="icon-btn" data-dec="${idx}">−</button>
        <input type="number" step="0.001" value="${l.qty}" data-qty="${idx}">
        <button class="icon-btn" data-inc="${idx}">+</button>
      </div>
      <div class="cl-total">${money(l.qty * l.unit_price - l.discount)}</div>
      <button class="icon-btn" data-del="${idx}">${ic("trash", 14)}</button>
    </div>`).join("") || `<div class="empty">السلة فاضية — امسح باركود أو اختار صنف</div>`;
  box.querySelectorAll("[data-inc]").forEach(b => b.onclick = () => { const i = +b.dataset.inc; CART.lines[i].qty = Math.round((CART.lines[i].qty + 1) * 1000) / 1000; drawCart(); });
  box.querySelectorAll("[data-dec]").forEach(b => b.onclick = () => {
    const i = +b.dataset.dec;
    CART.lines[i].qty = Math.round((CART.lines[i].qty - 1) * 1000) / 1000;
    if (CART.lines[i].qty <= 0) CART.lines.splice(i, 1);
    drawCart();
  });
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { CART.lines.splice(+b.dataset.del, 1); drawCart(); });
  box.querySelectorAll("[data-qty]").forEach(inp => inp.onchange = () => {
    const i = +inp.dataset.qty; CART.lines[i].qty = Number(inp.value || 0);
    if (CART.lines[i].qty <= 0) CART.lines.splice(i, 1);
    drawCart();
  });
  drawTotals();
}

function drawTotals() {
  const t = cartTotals();
  const s = document.getElementById("t-sub"), tt = document.getElementById("t-total"), c = document.getElementById("cart-count");
  const paidEl = document.getElementById("pos-paid"), chEl = document.getElementById("t-change");
  if (s) s.textContent = money(t.sub);
  if (tt) tt.textContent = money(t.total);
  if (c) c.textContent = CART.lines.length;
  if (paidEl) {
    if (POS.paidOverride === null) paidEl.value = t.total;
    const paid = Number(paidEl.value || 0);
    if (chEl) {
      const diff = Math.round((paid - t.total) * 100) / 100;
      chEl.textContent = diff === 0 ? "مطابق" : (diff > 0 ? "فكة " + money(diff) : "ناقص " + money(Math.abs(diff)));
      chEl.style.color = diff < 0 ? "#B91C1C" : (diff > 0 ? "#0F766E" : "");
    }
  }
}

async function checkout(mount) {
  if (!CART.lines.length) { toast("السلة فاضية", "err"); return; }
  const t = cartTotals();
  const payload = {
    id: uid(),
    warehouse_id: S.warehouseId,
    customer_id: CART.customerId,
    payment_method: CART.method,
    discount: Number(CART.discount || 0),
    account_id: (mount.querySelector("#pos-acc") || {}).value || null,
    paid: CART.method === "credit" ? 0 : Number((mount.querySelector("#pos-paid") || {}).value || t.total),
    items: CART.lines.map(l => ({
      item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, factor: l.factor,
      unit_price: l.unit_price, discount: l.discount, total: Math.round((l.qty * l.unit_price - l.discount) * 100) / 100
    }))
  };
  const snapshot = { ...payload, lines: JSON.parse(JSON.stringify(CART.lines)), total: t.total, sub: t.sub, at: new Date().toISOString() };

  try {
    if (!S.online) throw new Error("offline");
    const r = await rpc("api_post_sale", { p: payload });
    if (!r || !r.ok) throw new Error((r && r.message) || "تعذر ترحيل الفاتورة");
    snapshot.invoice_no = r.invoice_no;
    toast("تم البيع — فاتورة " + r.invoice_no);
    posClear(); POS.paidOverride = null;
    drawCart();
    if (screenCfg("pos").auto_print !== false) printReceipt(snapshot);
    refreshAll(["items", "item_stock", "sales"]).then(() => route());
  } catch (e) {
    // أوفلاين: نحفظ في طابور
    queueOp({ kind: "sale", payload });
    snapshot.invoice_no = "محلي-" + String(Date.now()).slice(-6);
    toast("النت قطع — الفاتورة اتحفظت وهتترحّل لوحدها", "warn");
    posClear();
    drawCart();
    if (screenCfg("pos").auto_print !== false) printReceipt(snapshot);
  }
}

function printReceipt(sale) {
  const store = S.session.store ? S.session.store.name : "";
  const lines = (sale.lines || []).map(l => `<tr><td>${esc(l.name)}</td><td>${num(l.qty, 3)}</td><td>${money(l.qty * l.unit_price - l.discount)}</td></tr>`).join("");
  const html = `<div id="receipt" class="receipt">
      <h4>${esc(store)}</h4>
      <p class="muted">فاتورة: ${esc(sale.invoice_no || "")} — ${esc(new Date().toLocaleString("en-GB"))}</p>
      <table><thead><tr><th>الصنف</th><th>كمية</th><th>إجمالي</th></tr></thead><tbody>${lines}</tbody></table>
      <div class="row-between"><span>قبل الخصم</span><b>${money(sale.sub || 0)}</b></div>
      <div class="row-between"><span>خصم</span><b>${money(sale.discount || 0)}</b></div>
      <div class="row-between total"><span>الإجمالي</span><b>${money(sale.total || 0)}</b></div>
      <p class="muted">شكرًا لزيارتكم</p>
    </div>`;
  let box = document.getElementById("print-area");
  if (!box) { box = document.createElement("div"); box.id = "print-area"; document.body.appendChild(box); }
  box.innerHTML = html;
  window.print();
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
