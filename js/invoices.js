/* invoices.js — فاتورة مشتريات + مرتجع بيع/شراء (محرر أصناف مشترك) */
const INV = { lines: [], kind: "purchase", supplierId: null, customerId: null, discount: 0, paid: 0, saleId: null, reason: "" };

function invClear(kind) { INV.lines = []; INV.discount = 0; INV.paid = 0; INV.saleId = null; INV.reason = ""; INV.kind = kind; }

function invTotals() {
  const sub = INV.lines.reduce((a, l) => a + l.qty * l.unit_price, 0);
  const total = Math.max(0, sub - Number(INV.discount || 0));
  return { sub: Math.round(sub * 100) / 100, total: Math.round(total * 100) / 100 };
}

function renderInvoiceScreen(mount, kind) {
  if (INV.kind !== kind) invClear(kind);
  const isPurchase = kind === "purchase";
  const isReturn = kind !== "purchase";
  const items = cacheGet("items").filter(i => i.active !== false);
  const parties = isPurchase ? cacheGet("suppliers") : cacheGet("customers");
  const titles = { purchase: "فاتورة مشتريات", return_sale: "مرتجع بيع", return_purchase: "مرتجع شراء" };

  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>${ic(isPurchase ? "truck" : "receipt")} ${titles[kind]}</h3>
        <div class="spacer"></div>
        <span class="badge ${S.online ? "badge-green" : "badge-amber"}">${S.online ? "متصل" : "أوفلاين"}</span>
      </div>
      <div style="padding:16px;display:flex;flex-direction:column;gap:12px">
        <div class="grid3">
          <label class="field"><span>المخزن</span>
            <select id="inv-wh">${cacheGet("warehouses").map(w => `<option value="${esc(w.id)}" ${w.id === S.warehouseId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
          ${isPurchase ? `<label class="field"><span>الخزينة / الحساب</span>
            <select id="inv-acc">${cacheGet("accounts").filter(a => a.active !== false).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>` : `<div></div>`}
          <label class="field"><span>تاريخ المستند</span><input id="inv-date" type="date" value="${today()}"></label>
          <label class="field"><span>القسم</span>
            <select id="inv-cat"><option value="">كل الأقسام</option>${cacheGet("categories").map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label>
        </div>
        <div class="grid2">
          <label class="field"><span>${isPurchase ? "المورد" : "العميل"}</span>
            <select id="inv-party"><option value="">— بدون —</option>
              ${parties.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label>
          ${isReturn ? `<label class="field"><span>فاتورة أصلية (اختياري)</span><input id="inv-ref" dir="ltr" placeholder="رقم الفاتورة"></label>` : ""}
        </div>
        <div class="grid2">
          <label class="field"><span>بحث / باركود</span><input id="inv-search" placeholder="امسح أو اكتب اسم الصنف" autocomplete="off"></label>
          <label class="field"><span>${isReturn ? "سبب المرتجع" : "ملاحظات"}</span><input id="inv-reason"></label>
        </div>
        <div id="inv-suggest" class="suggest"></div>
        <div class="table-wrap" style="max-height:40vh"><table>
          <thead><tr><th>الصنف</th><th>الوحدة</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th><th></th></tr></thead>
          <tbody id="inv-lines"></tbody></table></div>
        <div class="grid3">
          <label class="field"><span>خصم</span><input id="inv-discount" type="number" step="0.01" value="0"></label>
          ${isPurchase ? `<label class="field"><span>المدفوع</span><input id="inv-paid" type="number" step="0.01" value="0"></label>` : `<div></div>`}
          <div class="field"><span>الإجمالي</span><div id="inv-total" class="big-num">0.00</div></div>
          ${isPurchase ? `<div class="field"><span>المتبقي / الفكة</span><div id="inv-change" class="big-num">0.00</div></div>` : `<div></div>`}
        </div>
        <button class="btn btn-primary" id="inv-save">${isPurchase ? "ترحيل فاتورة الشراء" : "ترحيل المرتجع"}</button>
      </div>
    </div>
    <div class="panel">
      <div class="panel-head"><h3>${isPurchase ? "آخر المشتريات" : "آخر المرتجعات"}</h3></div>
      <div class="table-wrap"><table><thead><tr><th>رقم</th><th>التاريخ</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th></tr></thead>
        <tbody id="inv-list"><tr><td colspan="5"><div class="empty">—</div></td></tr></tbody></table></div>
    </div>`;

  const suggest = mount.querySelector("#inv-suggest");
  const search = mount.querySelector("#inv-search");
  search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    if (!q) { suggest.innerHTML = ""; return; }
    const catId = (mount.querySelector("#inv-cat") || {}).value || "";
    const bcs = cacheGet("item_barcodes");
    const found = items.filter(i => !catId || i.category_id === catId)
      .filter(i => i.name.toLowerCase().includes(q) || (i.code || "").includes(q)
        || bcs.some(b => b.item_id === i.id && (b.barcode || "").includes(q))).slice(0, 8);
    suggest.innerHTML = found.map(i => `<button class="chip" data-add="${esc(i.id)}">${esc(i.name)} — ${money(isPurchase ? i.purchase_price : i.sale_price)}</button>`).join("");
    suggest.querySelectorAll("[data-add]").forEach(b => b.onclick = () => { invAdd(b.dataset.add, isPurchase); search.value = ""; suggest.innerHTML = ""; });
  };
  search.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const code = search.value.trim();
    const bc = cacheGet("item_barcodes").find(b => b.barcode === code);
    const it = bc ? items.find(i => i.id === bc.item_id) : items.find(i => (i.code || "") === code);
    if (it) { invAdd(it.id, isPurchase); search.value = ""; suggest.innerHTML = ""; }
    else if (suggest.querySelector("[data-add]")) suggest.querySelector("[data-add]").click();
  };

  mount.querySelector("#inv-party").onchange = (e) => { if (isPurchase) INV.supplierId = e.target.value || null; else INV.customerId = e.target.value || null; };
  mount.querySelector("#inv-discount").oninput = (e) => { INV.discount = Number(e.target.value || 0); drawInv(); };
  const paidEl = mount.querySelector("#inv-paid");
  if (paidEl) paidEl.oninput = (e) => { INV.paid = Number(e.target.value || 0); drawInv(); };

  mount.querySelector("#inv-save").onclick = async () => {
    if (!INV.lines.length) { toast("أضف أصناف أولاً", "err"); return; }
    const t = invTotals();
    const payload = {
      id: uid(), warehouse_id: (mount.querySelector("#inv-wh") || {}).value || S.warehouseId,
      account_id: (mount.querySelector("#inv-acc") || {}).value || null,
      discount: Number(INV.discount || 0),
      notes: mount.querySelector("#inv-reason").value || null,
      items: INV.lines.map(l => ({ item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, factor: l.factor, unit_price: l.unit_price }))
    };
    try {
      let r;
      if (isPurchase) {
        payload.supplier_id = INV.supplierId;
        payload.paid = paidEl ? Number(paidEl.value || 0) : t.total;
        r = await rpc("api_post_purchase", { p: payload });
      } else {
        payload.kind = kind === "return_sale" ? "sale" : "purchase";
        payload.party_id = kind === "return_sale" ? INV.customerId : INV.supplierId;
        payload.reason = payload.notes;
        r = await rpc("api_post_return", { p: payload });
      }
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الترحيل", "err"); return; }
      const dEl = mount.querySelector("#inv-date");
      if (dEl && dEl.value && dEl.value !== today()) {
        const type = isPurchase ? "purchases" : "returns";
        const docId = isPurchase ? r.purchase_id : r.return_id;
        try { await rpc("api_set_doc_date", { p_type: type, p_id: docId, p_date: dEl.value }); } catch (e) { toast("اترحلت بس التاريخ ما اتظبطش", "warn"); }
      }
      toast("تم الترحيل ✅ " + (r.invoice_no || ""));
      invClear(kind); route();
      refreshAll(["items", "item_stock", "suppliers", "customers"]);
    } catch (e) { toast("محتاج نت لترحيل الفاتورة: " + e.message, "err"); }
  };

  drawInv();
  loadInvList(mount, kind);
}

function invAdd(itemId, isPurchase) {
  const item = cacheGet("items").find(i => i.id === itemId);
  if (!item) return;
  const units = cacheGet("item_units").filter(u => u.item_id === itemId);
  const base = units.find(u => u.is_base) || units[0];
  const price = Number(isPurchase ? (item.purchase_price || 0) : (item.sale_price || 0));
  const ex = INV.lines.find(l => l.item_id === itemId);
  if (ex) ex.qty += 1;
  else INV.lines.push({ item_id: itemId, name: item.name, unit_id: base ? base.unit_id : item.base_unit_id,
    factor: base ? Number(base.factor || 1) : 1, qty: 1, unit_price: price });
  drawInv();
}

function drawInv() {
  const tb = document.getElementById("inv-lines");
  if (!tb) return;
  tb.innerHTML = INV.lines.map((l, i) => `<tr>
      <td class="wrap">${esc(l.name)}</td>
      <td>${esc(unitName(l.unit_id))}</td>
      <td><input type="number" step="0.001" value="${l.qty}" data-q="${i}" style="width:80px"></td>
      <td><input type="number" step="0.01" value="${l.unit_price}" data-p="${i}" style="width:90px"></td>
      <td><b>${money(l.qty * l.unit_price)}</b></td>
      <td><button class="icon-btn" data-x="${i}">${ic("trash", 14)}</button></td>
    </tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش أصناف — استخدم البحث فوق</div></td></tr>`;
  const paint = () => {
    tb.querySelectorAll("[data-q]").forEach(inp => {
      const l = INV.lines[+inp.dataset.q]; if (!l) return;
      const cell = inp.closest("tr").children[4];
      if (cell) cell.innerHTML = `<b>${money(l.qty * l.unit_price)}</b>`;
    });
    const tt = invTotals(); const el2 = document.getElementById("inv-total");
    if (el2) el2.textContent = money(tt.total);
  };
  tb.querySelectorAll("[data-q]").forEach(inp => {
    inp.oninput = () => { INV.lines[+inp.dataset.q].qty = Number(inp.value || 0); paint(); };
    inp.onchange = () => { INV.lines[+inp.dataset.q].qty = Number(inp.value || 0); drawInv(); };
  });
  tb.querySelectorAll("[data-p]").forEach(inp => {
    inp.oninput = () => { INV.lines[+inp.dataset.p].unit_price = Number(inp.value || 0); paint(); };
    inp.onchange = () => { INV.lines[+inp.dataset.p].unit_price = Number(inp.value || 0); drawInv(); };
  });
  tb.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { INV.lines.splice(+b.dataset.x, 1); drawInv(); });
  const t = invTotals();
  const el = document.getElementById("inv-total");
  if (el) el.textContent = money(t.total);
  const chEl = document.getElementById("inv-change");
  if (chEl) {
    const paid = Number((document.getElementById("inv-paid") || {}).value || 0);
    const diff = Math.round((paid - t.total) * 100) / 100;
    chEl.textContent = diff === 0 ? "مطابق" : (diff > 0 ? "فكة " + money(diff) : "ناقص " + money(Math.abs(diff)));
    chEl.style.color = diff < 0 ? "#B91C1C" : (diff > 0 ? "#0F766E" : "");
  }
  if (screenCfg("invoices").default_paid_full === true && INV.lines.length) {
    const paidEl = document.getElementById("inv-paid");
    if (paidEl && Number(paidEl.value || 0) === 0) { INV.paid = t.total; paidEl.value = t.total; }
  }
}

async function loadInvList(mount, kind) {
  const box = mount.querySelector("#inv-list");
  const isPurchase = kind === "purchase";
  try {
    const rows = await rest(isPurchase ? "purchases" : "returns", {
      filters: "store_id=eq." + storeId() + (isPurchase ? "" : "&kind=eq." + (kind === "return_sale" ? "sale" : "purchase")),
      order: (isPurchase ? "purchase_date" : "return_date") + ".desc", limit: 15
    });
    box.innerHTML = rows.map(r => `<tr>
        <td dir="ltr">${esc(r.invoice_no || r.id.slice(0, 8))}</td>
        <td>${esc(fmtDT(isPurchase ? r.purchase_date : r.return_date))}</td>
        <td><b>${money(r.total)}</b></td>
        <td>${money(r.paid || 0)}</td>
        <td>${money(r.due || 0)}</td></tr>`).join("") || `<tr><td colspan="5"><div class="empty">مفيش فواتير</div></td></tr>`;
  } catch (e) { box.innerHTML = `<tr><td colspan="5"><div class="empty">محتاج نت لعرض الفواتير</div></td></tr>`; }
}
