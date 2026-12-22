/* invoices.js — فاتورة مشتريات + مرتجع بيع/شراء (محرر أصناف مشترك) */
const INV = { lines: [], kind: "purchase", supplierId: null, customerId: null, discount: 0, paid: 0, saleId: null, reason: "",
  // ربط المرتجع بالفاتورة الأصلية: الحد المتبقي لكل صنف (بالوحدة الأساسية)
  refNo: null, refDocId: null, maxByItem: null };

function invClear(kind) {
  INV.lines = []; INV.discount = 0; INV.paid = 0; INV.saleId = null; INV.reason = ""; INV.kind = kind;
  INV.discountType = "amount"; INV.discountValue = 0; INV.additionType = "amount"; INV.additionValue = 0;
  INV.fromDoc = null; INV.fromDocNo = null; INV.warehouseId = null;
  INV.refNo = null; INV.refDocId = null; INV.maxByItem = null;
}

function invTotals() {
  const addLine = (l) => (INV.kind === "sale" ? 0 : Number(l.addition || 0));
  const sub = INV.lines.reduce((a, l) => a + (l.qty * l.unit_price - Number(l.discount || 0) + addLine(l)), 0);
  const disc = invCalc(sub, INV.discountType, INV.discountValue);
  const add = invCalc(sub, INV.additionType, INV.additionValue);
  const total = Math.max(0, Math.round((sub - disc + add) * 100) / 100);
  return { sub: Math.round(sub * 100) / 100, disc, add, total };
}

function invCalc(base, type, value) {
  const v = Number(value || 0);
  if (!v) return 0;
  return Math.round((type === "percent" ? base * v / 100 : v) * 100) / 100;
}

function renderInvoiceScreen(mount, kind) {
  if (INV.kind !== kind) invClear(kind);
  const isPurchase = kind === "purchase";
  const isSale = kind === "sale";
  const isReturn = !isPurchase && !isSale;
  const items = cacheGet("items").filter(i => i.active !== false);
  const parties = isPurchase || kind === "return_purchase" ? cacheGet("suppliers") : cacheGet("customers");
  const accs = cacheGet("accounts").filter(a => a.active !== false);
  const titles = { purchase: "فاتورة مشتريات", sale: "فاتورة مبيعات", return_sale: "مرتجع بيع", return_purchase: "مرتجع شراء" };
  const partyLabel = (isPurchase || kind === "return_purchase") ? "المورد" : "العميل";
  const canPrice = (typeof can !== "function") || can("items.price");
  // أمر بيع جاي من شاشة عروض وأوامر البيع
  if (isSale) {
    const pre = LS.get("sm.prefillInvoice");
    if (pre && pre.lines && Date.now() - (pre.at || 0) < 3600000) {
      INV.lines = pre.lines.map(l => ({ ...l }));
      INV.customerId = pre.customer_id || null;
      INV.fromDoc = pre.doc_id; INV.fromDocNo = pre.doc_no;
      INV.warehouseId = pre.warehouse_id || null;
      LS.del("sm.prefillInvoice");
    }
  }

  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>${ic(isPurchase ? "truck" : "receipt")} ${titles[kind]}</h3>
        <div class="spacer"></div>
        ${isSale && INV.fromDoc ? `<span class="badge badge-amber">من أمر بيع ${esc(INV.fromDocNo || "")}</span>` : ""}
        <span class="badge ${S.online ? "badge-green" : "badge-amber"}" data-net-badge>${S.online ? "متصل" : "أوفلاين"}</span>
      </div>
      <div style="padding:16px;display:flex;flex-direction:column;gap:12px">
        <div class="grid3">
          <label class="field"><span>${partyLabel}</span>
            <select id="inv-party"><option value="">— بدون —</option>
              ${parties.map(p => `<option value="${esc(p.id)}" ${(isSale ? INV.customerId : (isPurchase || kind === "return_purchase" ? INV.supplierId : INV.customerId)) === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
          <label class="field"><span>المخزن</span>
            <select id="inv-wh">${cacheGet("warehouses").map(w => `<option value="${esc(w.id)}" ${w.id === (INV.warehouseId || S.warehouseId) ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
          <label class="field"><span>الخزينة / البنك</span>
            <select id="inv-acc">${accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
          <label class="field"><span>تاريخ المستند</span><input id="inv-date" type="date" lang="ar-EG" value="${today()}"></label>
          <label class="field"><span>القسم</span>
            <select id="inv-cat"><option value="">كل الأقسام</option>${cacheGet("categories").map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label>
          <label class="field"><span>${isReturn ? "سبب المرتجع" : "ملاحظات"}</span><input id="inv-reason"></label>
        </div>
        <div class="grid2">
          <label class="field"><span>بحث / باركود</span><input id="inv-search" placeholder="امسح أو اكتب اسم الصنف" autocomplete="off"></label>
          ${isReturn ? `<label class="field"><span>فاتورة أصلية (اختياري)</span><input id="inv-ref" dir="ltr" placeholder="رقم الفاتورة"></label>` : `<div></div>`}
        </div>
        <div id="inv-suggest" class="suggest"></div>
        <div class="table-wrap inv-lines-mobile" style="max-height:40vh"><table>
          <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>خصم</th>${isSale ? "" : "<th>الإضافة</th>"}<th>الإجمالي</th><th></th></tr></thead>
          <tbody id="inv-lines"></tbody></table></div>
        <div class="inv-sum">
          <div class="inv-sum-col">
            <div class="row-between"><span>إجمالي قبل الخصم</span><b id="inv-sub">0.00</b></div>
            <div class="row-between"><span>خصم السطور</span><b id="inv-linedisc">0.00</b></div>
            <div class="row-between"><span>الإضافة على السطور</span><b id="inv-lineadd">0.00</b></div>
          </div>
          <div class="inv-sum-col">
            <label class="field" style="margin:0"><span>تسوية على الفاتورة</span>
              <div class="type-row">
                <select id="inv-adj-kind">
                  <option value="discount" ${Number(INV.additionValue || 0) > 0 ? "" : "selected"}>خصم</option>
                  <option value="addition" ${Number(INV.additionValue || 0) > 0 ? "selected" : ""}>إضافة</option>
                </select>
                <select id="inv-adj-type"><option value="amount">مبلغ</option><option value="percent">نسبة %</option></select>
                <input id="inv-adj" type="number" step="0.01" value="${Number(INV.additionValue || 0) > 0 ? Number(INV.additionValue) : Number(INV.discountValue || 0)}">
              </div></label>
            <div class="row-between" id="inv-adj-row" style="display:none"><span id="inv-adj-label">خصم</span><b id="inv-adj-val">0.00</b></div>
          </div>
          <div class="inv-sum-col">
            <div class="row-between total"><span>الإجمالي النهائي</span><b id="inv-total">0.00</b></div>
            ${isReturn ? "" : `<label class="field" style="margin:8px 0 0"><span>المدفوع</span><input id="inv-paid" type="number" step="0.01" value="0"></label>
            <div class="row-between"><span>المتبقي (على حساب ${partyLabel})</span><b id="inv-due">0.00</b></div>
            <div class="row-between" id="inv-change-row" style="display:none"><span>الباقي للعميل</span><b id="inv-change">0.00</b></div>`}
          </div>
        </div>
        ${isSale && !canPrice ? `<div class="alert alert-amber">مالكش صلاحية تعديل الأسعار — السعر بيتحدد من الصنف/قائمة الأسعار ومينفعش يتعدل هنا.</div>` : ""}
        <button class="btn btn-primary" id="inv-save">${isPurchase ? "ترحيل فاتورة الشراء" : (isSale ? "ترحيل فاتورة المبيعات" : "ترحيل المرتجع")}</button>
      </div>
    </div>
    <div class="panel">
      <div class="panel-head"><h3>${isPurchase ? "آخر المشتريات" : (isSale ? "آخر فواتير المبيعات" : "آخر المرتجعات")}</h3></div>
      <div class="table-wrap"><table><thead><tr><th>رقم</th><th>التاريخ</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead>
        <tbody id="inv-list"><tr><td colspan="6"><div class="empty">—</div></td></tr></tbody></table></div>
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

  // إضافة سريعة للعميل/المورد والمخزن
  try {
    const partySel = mount.querySelector("#inv-party");
    addQuickBtn(partySel, isPurchase || kind === "return_purchase" ? "suppliers" : "customers", (row) => {
      if (isPurchase || kind === "return_purchase") INV.supplierId = row.id; else INV.customerId = row.id;
    });
    addQuickBtn(mount.querySelector("#inv-wh"), "warehouses");
    const catSel = mount.querySelector("#inv-cat");
    if (catSel) addQuickBtn(catSel, "categories", () => { drawInv(); });
  } catch (e) {}

  mount.querySelector("#inv-party").onchange = (e) => {
    if (isPurchase || kind === "return_purchase") INV.supplierId = e.target.value || null;
    else INV.customerId = e.target.value || null;
  };
  // ===== ربط المرتجع بالفاتورة الأصلية (بيع/شراء) =====
  const refEl = mount.querySelector("#inv-ref");
  if (refEl && isReturn) {
    const loadRef = async () => {
      const raw = refEl.value.trim();
      if (!raw) { INV.refNo = null; INV.refDocId = null; INV.maxByItem = null; return; }
      const isSaleRef = kind === "return_sale";
      const tbl = isSaleRef ? "sales" : "purchases";
      const lineTbl = isSaleRef ? "sale_items" : "purchase_items";
      const refTbl = isSaleRef ? "sale_id" : "purchase_id";
      try {
        const found = await rest(tbl, { filters: "store_id=eq." + storeId() + "&invoice_no=eq." + encodeURIComponent(raw), limit: 1 });
        const doc = (found || [])[0];
        if (!doc) { toast("مفيش فاتورة بالرقم ده — اتأكد من الرقم", "err"); return; }
        const lines = await rest(lineTbl, { filters: refTbl + "=eq." + doc.id, limit: 500 });
        const rets = await rest("returns", { filters: "store_id=eq." + storeId() + "&" + refTbl + "=eq." + doc.id, limit: 200 });
        let retLines = [];
        if ((rets || []).length) {
          const ids = rets.map(r => r.id).join(",");
          retLines = await rest("return_items", { filters: "return_id=in.(" + ids + ")", limit: 1000 });
        }
        const returned = {};
        (retLines || []).forEach(r => { returned[r.item_id] = (returned[r.item_id] || 0) + Number(r.base_qty || 0); });
        const maxBy = {}, newLines = [];
        (lines || []).forEach(li => {
          const sold = Number(li.base_qty || li.qty || 0);
          const left = Math.round((sold - (returned[li.item_id] || 0)) * 1000) / 1000;
          if (left <= 0) return;
          maxBy[li.item_id] = (maxBy[li.item_id] || 0) + left;
          const item = cacheGet("items").find(i => i.id === li.item_id) || {};
          newLines.push({ item_id: li.item_id, name: item.name || "—", unit_id: li.unit_id,
            factor: Number(li.factor || 1), qty: left / Number(li.factor || 1), unit_price: Number(li.unit_price || 0),
            maxBase: left });
        });
        if (!newLines.length) { toast("كل أصناف الفاتورة دي اترجعت خلاص", "warn"); return; }
        INV.refNo = doc.invoice_no; INV.refDocId = doc.id; INV.maxByItem = maxBy;
        if (isSaleRef && doc.customer_id) INV.customerId = doc.customer_id;
        INV.lines = newLines;
        drawInv();
        toast("اتحمّلت " + newLines.length + " صنف من الفاتورة " + doc.invoice_no);
      } catch (e) { toast(errMsg(e, "تعذر جلب الفاتورة"), "err"); }
    };
    refEl.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); loadRef(); } };
    refEl.onblur = () => { if (refEl.value.trim() && refEl.value.trim() !== INV.refNo) loadRef(); };
  }

  // خانة واحدة: النوع (خصم/إضافة) + مبلغ أو نسبة — النوع هو اللي بيحدد الإشارة
  const adjKind = mount.querySelector("#inv-adj-kind");
  const adjType = mount.querySelector("#inv-adj-type");
  const adjVal = mount.querySelector("#inv-adj");
  const applyAdj = () => {
    const kind = adjKind.value, type = adjType.value, val = Number(adjVal.value || 0);
    if (kind === "addition") {
      INV.additionValue = val; INV.additionType = type; INV.discountValue = 0; INV.discountType = "amount";
    } else {
      INV.discountValue = val; INV.discountType = type; INV.additionValue = 0; INV.additionType = "amount";
    }
    drawInv();
  };
  adjType.value = (Number(INV.additionValue || 0) > 0 ? INV.additionType : INV.discountType) || "amount";
  adjKind.onchange = applyAdj; adjType.onchange = applyAdj; adjVal.oninput = applyAdj;
  const paidEl = mount.querySelector("#inv-paid");
  if (paidEl) paidEl.oninput = () => drawInv();

  mount.querySelector("#inv-save").onclick = async () => {
    if (!INV.lines.length) { toast("أضف أصناف أولاً", "err"); return; }
    const t = invTotals();
    const payload = {
      id: uid(), warehouse_id: (mount.querySelector("#inv-wh") || {}).value || S.warehouseId,
      account_id: (mount.querySelector("#inv-acc") || {}).value || null,
      discount: t.disc, discount_type: INV.discountType, discount_value: Number(INV.discountValue || 0),
      addition_type: INV.additionType || "amount", addition_value: Number(INV.additionValue || 0),
      notes: mount.querySelector("#inv-reason").value || null,
      items: INV.lines.map(l => {
        const line = { item_id: l.item_id, unit_id: l.unit_id, qty: l.qty, factor: l.factor,
          unit_price: l.unit_price, discount: Number(l.discount || 0), addition: isSale ? 0 : Number(l.addition || 0) };
        if (l.serials && l.serials.length) line.serials = l.serials;
        return line;
      })
    };
    try {
      let r;
      if (isSale) {
        const paidNow = Math.min(paidEl ? Number(paidEl.value || 0) : t.total, t.total);
        const rest2 = Math.round((t.total - paidNow) * 100) / 100;
        payload.customer_id = INV.customerId;
        payload.payment_method = paidNow <= 0 ? "credit" : (rest2 > 0 ? "mixed" : "cash");
        payload.paid = paidNow;
        payload.payments = [];
        if (paidNow > 0) payload.payments.push({ method: "cash", amount: paidNow, account_id: payload.account_id });
        if (rest2 > 0) payload.payments.push({ method: "credit", amount: rest2 });
        r = await rpc("api_post_sale", { p: payload });
      } else if (isPurchase) {
        payload.supplier_id = INV.supplierId;
        payload.payment_method = (Number((paidEl || {}).value || 0) >= t.total) ? "cash" : "credit";
        payload.paid = paidEl ? Number(paidEl.value || 0) : t.total;
        r = await rpc("api_post_purchase", { p: payload });
      } else {
        payload.kind = kind === "return_sale" ? "sale" : "purchase";
        if (INV.refDocId) { if (kind === "return_sale") payload.sale_id = INV.refDocId; else payload.purchase_id = INV.refDocId; }
        payload.party_id = kind === "return_sale" ? INV.customerId : INV.supplierId;
        payload.reason = payload.notes;
        r = await rpc("api_post_return", { p: payload });
      }
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الترحيل", "err"); return; }
      const dEl = mount.querySelector("#inv-date");
      if (dEl && dEl.value && dEl.value !== today()) {
        const type = isSale ? "sales" : (isPurchase ? "purchases" : "returns");
        const docId = isSale ? r.sale_id : (isPurchase ? r.purchase_id : r.return_id);
        try { await rpc("api_set_doc_date", { p_type: type, p_id: docId, p_date: dEl.value }); } catch (e) { toast("اترحلت بس التاريخ ما اتظبطش", "warn"); }
      }
      if (isSale && INV.fromDoc) {
        try { await rpc("api_sales_doc_invoiced", { p_id: INV.fromDoc, p_sale_id: r.sale_id }); }
        catch (e) { toast("الفاتورة اترحلت بس أمر البيع ما اتعلّمش كمحوّل", "warn"); }
      }
      toast("تم الترحيل ✅ " + (r.invoice_no || r.return_no || ""));
      invClear(kind); route();
      refreshAll(isSale
        ? ["items", "item_stock", "customers", "sales", "sales_docs", "cash_movements"]
        : ["items", "item_stock", "suppliers", "customers"]);
    } catch (e) { toast(errMsg(e, "محتاج نت لترحيل الفاتورة"), "err"); }
  };

  drawInv();
  loadInvList(mount, kind);
}

function invAdd(itemId, isPurchase) {
  const isSaleKind = INV.kind === "sale";
  isPurchase = isPurchase && !isSaleKind;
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

function paintSummary() {
  const t = invTotals();
  const lineDisc = INV.lines.reduce((a, l) => a + Number(l.discount || 0), 0);
  const lineAdd = INV.lines.reduce((a, l) => a + (INV.kind === "sale" ? 0 : Number(l.addition || 0)), 0);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set("inv-sub", money(t.sub));
  set("inv-linedisc", money(lineDisc));
  set("inv-lineadd", money(lineAdd));
  set("inv-total", money(t.total));
  // سطر التسوية: بيوضح النوع والمبلغ بوضوح
  const adjRow = document.getElementById("inv-adj-row");
  const adjLabel = document.getElementById("inv-adj-label");
  const adjValEl = document.getElementById("inv-adj-val");
  const isAdd = Number(INV.additionValue || 0) > 0;
  const adjAmt = isAdd ? Number(INV.additionValue || 0) : Number(INV.discountValue || 0);
  if (adjRow && adjLabel && adjValEl) {
    adjLabel.textContent = isAdd ? "إضافة" : "خصم";
    adjValEl.textContent = money(adjAmt);
    adjValEl.style.color = isAdd ? "#0F766E" : "#B91C1C";
    adjRow.style.display = adjAmt ? "" : "none";
  }
  const paidEl = document.getElementById("inv-paid");
  if (paidEl) {
    const paid = Number(paidEl.value || 0);
    const due = Math.max(0, Math.round((t.total - paid) * 100) / 100);
    const dueEl = document.getElementById("inv-due");
    if (dueEl) { dueEl.textContent = money(due); dueEl.style.color = due ? "#B91C1C" : ""; }
    // الباقي للعميل = المدفوع − الإجمالي
    const chg = Math.round((paid - t.total) * 100) / 100;
    const chgEl = document.getElementById("inv-change");
    if (chgEl) chgEl.textContent = money(chg > 0 ? chg : 0);
    const chgRow = document.getElementById("inv-change-row");
    if (chgRow) chgRow.style.display = chg > 0 ? "" : "none";
  }
  if (screenCfg("invoices").default_paid_full === true && INV.lines.length && paidEl && Number(paidEl.value || 0) === 0) {
    paidEl.value = t.total; INV.paid = t.total;
    const dueEl = document.getElementById("inv-due"); if (dueEl) dueEl.textContent = money(0);
    const chRow = document.getElementById("inv-change-row"); if (chRow) chRow.style.display = "none";
    const chEl2 = document.getElementById("inv-change"); if (chEl2) chEl2.textContent = money(0);
  }
}

function drawInv() {
  const tb = document.getElementById("inv-lines");
  if (!tb) return;
  tb.innerHTML = INV.lines.map((l, i) => {
    const lineTotal = l.qty * l.unit_price - Number(l.discount || 0) + Number(l.addition || 0);
    // سعر بيع أقل من السعر المعلن → أحمر (عرض فقط، مش للشراء أو المرتجع)
    const lowPrice = INV.kind === "sale" && belowListPrice(cacheGet("items").find(x => x.id === l.item_id) || {}, l.unit_id, l.factor, l.unit_price);
    return `<tr class="inv-line">
      <td class="wrap" data-label="الصنف">${esc(l.name)}
        ${lowPrice ? `<div class="price-low price-hint">سعر أقل من المعلن — ${money(declaredPrice(cacheGet("items").find(x => x.id === l.item_id) || {}, l.unit_id, l.factor))}</div>` : ""}<div style="margin-top:2px">${(() => {
        const us = (cacheGet("item_units") || []).filter(u => u.item_id === l.item_id);
        if (us.length < 2) return `<span class="muted" style="font-size:11px">${esc(unitName(l.unit_id))}</span>`;
        return `<select data-u="${i}" style="font-size:11px;padding:3px 6px;border-radius:8px;max-width:110px">
          ${us.map(u => `<option value="${esc(u.id)}" ${u.unit_id === l.unit_id ? "selected" : ""}>${esc(refName("units", u.unit_id))}${Number(u.factor) > 1 ? " ×" + num(u.factor, 3) : ""}</option>`).join("")}
        </select>`;
      })()}</div></td>
      <td data-label="الكمية"><input type="number" step="0.001" value="${l.qty}" data-q="${i}" style="width:72px"${l.maxBase ? ` max="${Math.round((l.maxBase / Number(l.factor || 1)) * 1000) / 1000}"` : ""}>${l.maxBase ? `<div class="muted" style="font-size:10px">المتبقي ${Math.round((l.maxBase / Number(l.factor || 1)) * 1000) / 1000}</div>` : ""}</td>
      <td data-label="السعر"><input type="number" step="0.01" value="${l.unit_price}" data-p="${i}" class="${lowPrice ? "price-low" : ""}" style="width:86px" ${((typeof can !== "function") || can("items.price")) ? "" : "readonly"}></td>
      <td data-label="خصم"><input type="number" step="0.01" value="${Number(l.discount || 0)}" data-ld="${i}" style="width:76px"></td>
      ${INV.kind === "sale" ? "" : `<td data-label="الإضافة"><input type="number" step="0.01" value="${Number(l.addition || 0)}" data-la="${i}" style="width:76px"></td>`}
      <td data-label="الإجمالي"><b>${money(lineTotal)}</b><div class="muted" style="font-size:10.5px">${esc(unitBreakdown(l.item_id, l.qty * l.factor))}</div>
        ${(() => {
          const iu = (cacheGet("item_units") || []).find(u => u.item_id === l.item_id && u.unit_id === l.unit_id);
          const saved = iu ? Number((INV.kind === "purchase" || INV.kind === "return_purchase") ? (iu.purchase_price || 0) : (iu.sale_price || 0)) : 0;
          const canP = (typeof can !== "function") || can("items.price");
          return (canP && iu && saved > 0 && Math.abs(saved - Number(l.unit_price)) > 0.009)
            ? `<button class="btn btn-ghost btn-sm" data-upd="${i}" style="font-size:10px;padding:2px 6px">حدّث سعر الوحدة</button>` : "";
        })()}</td>
      <td data-label=""><div class="inv-line-actions">${(cacheGet("items").find(x => x.id === l.item_id) || {}).track_serials && INV.kind === "purchase"
        ? `<button class="btn btn-ghost btn-sm" data-ser="${i}">سيريال ${(l.serials || []).length}/${Math.ceil(l.qty)}</button>` : ""}
        <button class="icon-btn" data-x="${i}">${ic("trash", 14)}</button></div></td>
    </tr>`;
  }).join("") || `<tr><td colspan="7"><div class="empty">مفيش أصناف — استخدم البحث فوق</div></td></tr>`;
  const paint = () => {
    tb.querySelectorAll("tr").forEach((tr, idx) => {
      const l = INV.lines[idx]; if (!l) return;
      const cell = tr.children[INV.kind === "sale" ? 4 : 5];
      if (cell) cell.innerHTML = `<b>${money(l.qty * l.unit_price - Number(l.discount || 0) + Number(l.addition || 0))}</b>`;
    });
    paintSummary();
  };
  tb.querySelectorAll("[data-u]").forEach(sel => {
    sel.onchange = () => {
      const i = +sel.dataset.u, l = INV.lines[i];
      const iu = (cacheGet("item_units") || []).find(u => u.id === sel.value);
      if (!l || !iu) return;
      const item = (cacheGet("items") || []).find(x => x.id === l.item_id) || {};
      const isPurchase = INV.kind === "purchase" || INV.kind === "return_purchase";
      const basePrice = Number(isPurchase ? (item.purchase_price || 0) : (item.sale_price || 0));
      const unitPrice = isPurchase ? iu.purchase_price : iu.sale_price;
      l.unit_id = iu.unit_id; l.factor = Number(iu.factor || 1);
      l.unit_price = unitPrice != null ? Number(unitPrice) : Math.round(basePrice * Number(iu.factor || 1) * 100) / 100;
      drawInv();
    };
  });
  tb.querySelectorAll("[data-q]").forEach(inp => {
    inp.oninput = () => { INV.lines[+inp.dataset.q].qty = Number(inp.value || 0); paint(); };
    inp.onchange = () => {
      const l = INV.lines[+inp.dataset.q];
      let q = Number(inp.value || 0);
      // سقف الكمية المتبقية من الفاتورة الأصلية
      if (l && l.maxBase) {
        const cap = Math.round((l.maxBase / Number(l.factor || 1)) * 1000) / 1000;
        if (q > cap) { q = cap; toast("الكمية أكبر من المتبقي في الفاتورة — اتظبطت على " + cap, "warn"); }
      }
      if (l) l.qty = q;
      drawInv();
    };
  });
  tb.querySelectorAll("[data-p]").forEach(inp => {
    inp.oninput = () => { INV.lines[+inp.dataset.p].unit_price = Number(inp.value || 0); paint(); };
    inp.onchange = () => { INV.lines[+inp.dataset.p].unit_price = Number(inp.value || 0); drawInv(); };
  });
  tb.querySelectorAll("[data-ld]").forEach(inp => {
    inp.oninput = () => { INV.lines[+inp.dataset.ld].discount = Number(inp.value || 0); paint(); };
    inp.onchange = () => { INV.lines[+inp.dataset.ld].discount = Number(inp.value || 0); drawInv(); };
  });
  tb.querySelectorAll("[data-la]").forEach(inp => {
    inp.oninput = () => { INV.lines[+inp.dataset.la].addition = Number(inp.value || 0); paint(); };
    inp.onchange = () => { INV.lines[+inp.dataset.la].addition = Number(inp.value || 0); drawInv(); };
  });
  tb.querySelectorAll("[data-upd]").forEach(b => b.onclick = async () => {
    const l = INV.lines[+b.dataset.upd];
    const iu = (cacheGet("item_units") || []).find(u => u.item_id === l.item_id && u.unit_id === l.unit_id);
    if (!iu) return;
    const isP = INV.kind === "purchase" || INV.kind === "return_purchase";
    try {
      await saveRow("item_units", isP ? { id: iu.id, purchase_price: Number(l.unit_price) } : { id: iu.id, sale_price: Number(l.unit_price) }, false);
      toast("اتحدّث سعر الوحدة في الصنف ✅");
    } catch (e) { toast(e.message, "err"); }
  });
  tb.querySelectorAll("[data-ser]").forEach(b => b.onclick = () => invPickSerials(+b.dataset.ser));
  tb.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { INV.lines.splice(+b.dataset.x, 1); drawInv(); });
  paintSummary();
}

async function loadInvList(mount, kind) {
  const box = mount.querySelector("#inv-list");
  const isPurchase = kind === "purchase";
  const isSale = kind === "sale";
  try {
    const rows = await rest(isPurchase ? "purchases" : (isSale ? "sales" : "returns"), {
      filters: "store_id=eq." + storeId() + (isPurchase || isSale ? "" : "&kind=eq." + (kind === "return_sale" ? "sale" : "purchase")),
      order: (isPurchase ? "purchase_date" : (isSale ? "sale_date" : "return_date")) + ".desc", limit: 15
    });
    box.innerHTML = rows.map(r => `<tr>
        <td dir="ltr">${esc(r.invoice_no || r.return_no || r.id.slice(0, 8))}</td>
        <td>${esc(fmtDT(isPurchase ? r.purchase_date : (isSale ? r.sale_date : r.return_date)))}</td>
        <td><b>${money(r.total)}</b></td>
        <td>${money(r.paid || 0)}</td>
        <td>${money(r.due || 0)}</td>
        <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" data-pdoc="${esc(r.id)}">${ic("printer", 14)} طباعة</button>
          ${isSale ? `<button class="btn btn-ghost btn-sm" data-wa="${esc(r.id)}" title="إرسال على واتساب">واتساب</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش فواتير</div></td></tr>`;
    box.querySelectorAll("[data-pdoc]").forEach(b => b.onclick = () =>
      (isPurchase ? printPurchaseDoc(b.dataset.pdoc) : (isSale ? printSaleDoc(b.dataset.pdoc) : printReturnDoc(b.dataset.pdoc))));
    box.querySelectorAll("[data-wa]").forEach(b => b.onclick = () => waSendSale(b.dataset.wa));
  } catch (e) { box.innerHTML = `<tr><td colspan="6"><div class="empty">${esc(errMsg(e,"محتاج نت لعرض الفواتير"))}</div></td></tr>`; }
}

/* استلام سيريالات لسطر شراء: لصق قائمة بعدد الكمية */
function invPickSerials(idx) {
  const line = INV.lines[idx];
  if (!line) return;
  const need = Math.ceil(Number(line.qty || 0));
  const m = modal({
    title: `سيريالات — ${line.name}`,
    body: `<p class="muted">المطلوب ${need} سيريال (سطر لكل سيريال أو مفصولة بفاصلة).</p>
      <label class="field"><span>السيريالات</span>
        <textarea id="is-list" rows="6" dir="ltr" placeholder="356789012345678">${esc((line.serials || []).join("\n"))}</textarea></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="is-ok">تأكيد</button>`
  });
  m.foot.querySelector("#is-ok").onclick = () => {
    const list = m.body.querySelector("#is-list").value.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
    if (list.length !== need) { toast(`لازم ${need} سيريال بالظبط (كتبت ${list.length})`, "err"); return; }
    INV.lines[idx].serials = list;
    m.close(); drawInv();
  };
}
