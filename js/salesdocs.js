/* salesdocs.js — عروض أسعار وأوامر بيع → فاتورة، وحجز الكميات */
const SD = { kind: "quote", rows: [], items: [] };

function sdStatusLabel(s) {
  return ({ draft: "مسودة", confirmed: "مؤكد", invoiced: "اتحوّل لفاتورة", cancelled: "ملغي" })[s] || s;
}
function sdStatusPill(s) {
  const color = s === "confirmed" ? "#0F5132" : s === "invoiced" ? "#1D4ED8" : s === "cancelled" ? "#B91C1C" : "#6B7280";
  return `<span class="pill" style="color:${color};border-color:${color}33;background:${color}12">${sdStatusLabel(s)}</span>`;
}
function sdKindLabel(k) { return k === "order" ? "أمر بيع" : "عرض سعر"; }

async function loadSalesDocs(kind) {
  const all = await rest("sales_docs", { filters: "store_id=eq." + storeId(), order: "created_at.desc", limit: 400 });
  const items = await rest("sales_doc_items", { filters: "store_id=eq." + storeId(), limit: 2000 });
  return { rows: all.filter(d => d.kind === kind), items, all };
}

async function renderSalesDocs(mount) {
  SD.kind = LS.get("sm.sdKind", "quote");
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>${ic("receipt")} عروض الأسعار وأوامر البيع</h3><div class="spacer"></div>
        <button class="btn btn-primary btn-sm" id="sd-new">+ ${SD.kind === "order" ? "أمر بيع" : "عرض سعر"}</button></div>
      <div class="panel-body" style="padding:0">
        <div class="tabs" id="sd-tabs" style="margin:12px 16px 0">
          <button class="tab ${SD.kind === "quote" ? "active" : ""}" data-k="quote">عروض الأسعار</button>
          <button class="tab ${SD.kind === "order" ? "active" : ""}" data-k="order">أوامر البيع</button>
        </div>
        <div id="sd-list" style="padding:14px 16px"></div>
      </div></div>`;

  const draw = async () => {
    const box = mount.querySelector("#sd-list");
    box.innerHTML = `<div class="muted" style="padding:10px">جارٍ التحميل…</div>`;
    try {
      const { rows, items, all } = await loadSalesDocs(SD.kind);
      if (!box.isConnected) return;
      SD.rows = rows; SD.items = items; SD.all = all;
      const convertedIds = new Set((all || []).filter(x => x.kind === "order" && x.source_id).map(x => x.source_id));
      box.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>رقم</th><th>التاريخ</th><th>العميل</th><th>الأصناف</th><th>الإجمالي</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${rows.length ? rows.map(d => {
          const its = items.filter(i => i.doc_id === d.id);
          return `<tr>
            <td dir="ltr"><b>${esc(d.doc_no || "")}</b></td>
            <td>${esc(String(d.doc_date || "").slice(0, 10))}</td>
            <td class="wrap">${esc(refName("customers", d.customer_id) || "عميل نقدي")}</td>
            <td>${its.length}</td>
            <td><b>${money(d.total)}</b></td>
            <td>${sdStatusPill(d.status)}</td>
            <td style="white-space:nowrap">
              ${d.status === "draft" ? `<button class="btn btn-ghost btn-sm" data-edit="${d.id}">تعديل</button>` : ""}
              ${d.status === "draft" ? `<button class="btn btn-ghost btn-sm" data-confirm="${d.id}">تأكيد</button>` : ""}
              ${d.kind === "quote" && d.status !== "invoiced" && d.status !== "cancelled" && !convertedIds.has(d.id) ? `<button class="btn btn-ghost btn-sm" data-toorder="${d.id}">→ أمر بيع</button>` : ""}
              ${d.kind === "quote" && convertedIds.has(d.id) ? `<span class="pill">اتحوّل لأمر بيع</span>` : ""}
              ${d.kind === "order" && d.status === "confirmed" ? `<button class="btn btn-primary btn-sm" data-invoice="${d.id}">→ فاتورة</button>` : ""}
              ${d.status !== "invoiced" && d.status !== "cancelled" ? `<button class="icon-btn" data-cancel="${d.id}" title="إلغاء">✕</button>` : ""}
              <button class="icon-btn" data-print="${d.id}" title="طباعة">🖨</button>
            </td></tr>`;
        }).join("") : `<tr><td colspan="7"><div class="empty">مفيش ${SD.kind === "order" ? "أوامر بيع" : "عروض أسعار"} لسه — اضغط «+ ${SD.kind === "order" ? "أمر بيع" : "عرض سعر"}»</div></td></tr>`}</tbody>
      </table></div>`;
      box.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => sdEditor(mount, SD.kind, rows.find(x => x.id === b.dataset.edit), items.filter(i => i.doc_id === b.dataset.edit), draw));
      box.querySelectorAll("[data-confirm]").forEach(b => b.onclick = async () => {
        try {
          const r = await rpc("api_sales_doc_status", { p_id: b.dataset.confirm, p_status: "confirmed" });
          if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التأكيد");
          toast(SD.kind === "order" ? "تم التأكيد ✅ — الكميات بقت محجوزة" : "تم تأكيد عرض السعر ✅ — الحجز بيتم عند تحويله لأمر بيع"); draw();
        } catch (e) { toast(e.message, "err"); }
      });
      box.querySelectorAll("[data-cancel]").forEach(b => b.onclick = async () => {
        if (!confirm("إلغاء المستند؟ الحجز هيتحرر.")) return;
        try {
          const r = await rpc("api_sales_doc_status", { p_id: b.dataset.cancel, p_status: "cancelled" });
          if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الإلغاء");
          toast("تم الإلغاء — الحجز اتحرر"); draw();
        } catch (e) { toast(e.message, "err"); }
      });
      box.querySelectorAll("[data-toorder]").forEach(b => b.onclick = async () => {
        try {
          const r = await rpc("api_sales_doc_convert", { p_id: b.dataset.toorder });
          if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التحويل");
          toast("اتحول لأمر بيع " + r.doc_no + " ✅");
          SD.kind = "order"; LS.set("sm.sdKind", "order");
          mount.querySelectorAll("#sd-tabs .tab").forEach(t => t.classList.toggle("active", t.dataset.k === "order"));
          draw();
        } catch (e) { toast(e.message, "err"); }
      });
      box.querySelectorAll("[data-invoice]").forEach(b => b.onclick = () => sdToInvoice(b.dataset.invoice, rows.find(x => x.id === b.dataset.invoice), items.filter(i => i.doc_id === b.dataset.invoice)));
      box.querySelectorAll("[data-print]").forEach(b => b.onclick = () => {
        const d = rows.find(x => x.id === b.dataset.print);
        printSalesDoc(d, items.filter(i => i.doc_id === d.id));
      });
    } catch (e) {
      box.innerHTML = `<div class="alert alert-amber">محتاج نت لجلب المستندات (${esc(e.message)})</div>`;
    }
  };

  mount.querySelectorAll("#sd-tabs .tab").forEach(t => t.onclick = () => {
    SD.kind = t.dataset.k; LS.set("sm.sdKind", SD.kind);
    mount.querySelectorAll("#sd-tabs .tab").forEach(x => x.classList.toggle("active", x === t));
    mount.querySelector("#sd-new").textContent = "+ " + (SD.kind === "order" ? "أمر بيع" : "عرض سعر");
    draw();
  });
  mount.querySelector("#sd-new").onclick = () => sdEditor(mount, SD.kind, null, [], draw);
  draw();
}

function sdEditor(mount, kind, doc, lines, after) {
  const items = (cacheGet("items") || []).filter(i => i.active !== false);
  const customers = cacheGet("customers") || [];
  const whs = cacheGet("warehouses") || [];
  const draft = (lines || []).map(l => ({
    item_id: l.item_id, unit_id: l.unit_id, qty: Number(l.qty), factor: Number(l.factor || 1),
    unit_price: Number(l.unit_price), discount: Number(l.discount || 0), tax: Number(l.tax || 0)
  }));
  const m = modal({
    title: (doc ? "تعديل " : "جديد ") + sdKindLabel(kind) + (doc ? " — " + doc.doc_no : ""),
    wide: true,
    body: `<div class="grid3">
        <label class="field"><span>العميل</span><select id="sd-cust">
          <option value="">عميل نقدي</option>
          ${customers.map(c => `<option value="${esc(c.id)}" ${doc && doc.customer_id === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
        </select></label>
        <label class="field"><span>المخزن</span><select id="sd-wh">
          ${whs.map(w => `<option value="${esc(w.id)}" ${((doc && doc.warehouse_id === w.id) || (!doc && S.warehouseId === w.id)) ? "selected" : ""}>${esc(w.name)}</option>`).join("")}
        </select></label>
        <label class="field"><span>التاريخ</span><input id="sd-date" type="date" lang="ar-EG" value="${esc(doc && doc.doc_date ? String(doc.doc_date).slice(0, 10) : today())}"></label>
        ${kind === "quote" ? `<label class="field"><span>صالح لحد</span><input id="sd-until" type="date" lang="ar-EG" value="${esc(doc && doc.valid_until ? String(doc.valid_until).slice(0, 10) : "")}"></label>` : ""}
      </div>
      <div class="grid3" style="align-items:end;margin-top:10px">
        <label class="field" style="grid-column:span 2"><span>الصنف</span><select id="sd-item">
          ${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)} — ${money(i.sale_price)}</option>`).join("")}
        </select></label>
        <label class="field"><span>الكمية</span><input id="sd-qty" type="number" step="0.001" value="1"></label>
        <label class="field"><span>الوحدة</span><select id="sd-unit"></select></label>
      </div>
      <button class="btn btn-ghost btn-sm" id="sd-add" style="margin-top:8px">+ إضافة صنف</button>
      <div class="table-wrap" style="margin-top:12px"><table id="sd-lines"></table></div>
      <label class="field" style="margin-top:10px"><span>ملاحظات</span><input id="sd-notes" value="${esc(doc && doc.notes || "")}"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ ${sdKindLabel(kind)}</button>`
  });

  const drawLines = () => {
    const t = m.body.querySelector("#sd-lines");
    const total = draft.reduce((a, l) => a + (l.qty * l.unit_price - l.discount), 0);
    t.innerHTML = `<thead><tr><th>الصنف</th><th>كمية</th><th>سعر</th><th>خصم</th><th>الإجمالي</th><th></th></tr></thead>
      <tbody>${draft.length ? draft.map((l, i) => {
        const it = items.find(x => x.id === l.item_id) || {};
        return `<tr><td class="wrap">${esc(it.name || "")}</td>
          <td><input data-q="${i}" type="number" step="0.001" value="${l.qty}" style="width:80px"></td>
          <td><input data-p="${i}" type="number" step="0.01" value="${l.unit_price}" style="width:90px"></td>
          <td><input data-d="${i}" type="number" step="0.01" value="${l.discount}" style="width:80px"></td>
          <td><b>${money(l.qty * l.unit_price - l.discount)}</b></td>
          <td><button class="icon-btn" data-rm="${i}">✕</button></td></tr>`;
      }).join("") : `<tr><td colspan="6"><div class="empty">أضف أصناف</div></td></tr>`}</tbody>
      <tfoot><tr><th colspan="4">الإجمالي</th><th colspan="2">${money(total)}</th></tr></tfoot>`;
    t.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { draft.splice(+b.dataset.rm, 1); drawLines(); });
    t.querySelectorAll("[data-q]").forEach(el => el.onchange = () => { draft[+el.dataset.q].qty = Number(el.value || 0); drawLines(); });
    t.querySelectorAll("[data-p]").forEach(el => el.onchange = () => { draft[+el.dataset.p].unit_price = Number(el.value || 0); drawLines(); });
    t.querySelectorAll("[data-d]").forEach(el => el.onchange = () => { draft[+el.dataset.d].discount = Number(el.value || 0); drawLines(); });
  };

  const unitSel = m.body.querySelector("#sd-unit");
  const fillUnits = async () => {
    if (!unitSel) return;
    const id = m.body.querySelector("#sd-item").value;
    let us = (cacheGet("item_units") || []).filter(u => u.item_id === id);
    if (!us.length) {
      try { us = await rest("item_units", { filters: "item_id=eq." + id }); } catch (e) { us = []; }
      if (us.length && S.cache) { S.cache.item_units = (S.cache.item_units || []).concat(us.filter(x => !(S.cache.item_units || []).some(y => y.id === x.id))); }
    }
    unitSel.innerHTML = us.length
      ? us.map(u => `<option value="${esc(u.id)}">${esc(refName("units", u.unit_id))}${Number(u.factor) > 1 ? " ×" + num(u.factor, 3) : ""}</option>`).join("")
      : `<option value="">الوحدة الأساسية</option>`;
  };
  m.body.querySelector("#sd-item").onchange = fillUnits;
  fillUnits();
  m.body.querySelector("#sd-add").onclick = () => {
    const id = m.body.querySelector("#sd-item").value;
    const qty = Number(m.body.querySelector("#sd-qty").value || 1);
    if (!id || qty <= 0) { toast("اختار صنف وكمية", "err"); return; }
    const it = items.find(x => x.id === id) || {};
    const iu = unitSel && unitSel.value ? (cacheGet("item_units") || []).find(u => u.id === unitSel.value) : null;
    const factor = iu ? Number(iu.factor || 1) : 1;
    const price = iu && iu.sale_price != null ? Number(iu.sale_price) : Number(it.sale_price || 0) * factor;
    const ex = draft.find(l => l.item_id === id && (l.unit_id || null) === (iu ? iu.unit_id : null));
    if (ex) ex.qty = Math.round((ex.qty + qty) * 1000) / 1000;
    else draft.push({ item_id: id, unit_id: iu ? iu.unit_id : null, qty, factor, unit_price: price, discount: 0, tax: 0 });
    drawLines();
  };

  m.foot.querySelector("[data-save]").onclick = async () => {
    if (!draft.length) { toast("أضف أصناف الأول", "err"); return; }
    const payload = {
      id: doc ? doc.id : null, kind,
      customer_id: m.body.querySelector("#sd-cust").value || null,
      warehouse_id: m.body.querySelector("#sd-wh").value || null,
      doc_date: m.body.querySelector("#sd-date").value || today(),
      valid_until: (m.body.querySelector("#sd-until") || {}).value || null,
      notes: m.body.querySelector("#sd-notes").value || null,
      items: draft
    };
    try {
      const r = await rpc("api_sales_doc_save", { p: payload });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      toast("اتحفظ " + r.doc_no + " ✅");
      m.close(); after && after();
    } catch (e) { toast(e.message, "err"); }
  };
  drawLines();
}

/* تحويل أمر بيع لفاتورة: نجهّز السلة في الكاشير ونكمّل الدفع هناك */
function sdToInvoice(id, doc, lines) {
  const items = cacheGet("items") || [];
  const cart = (lines || []).map(l => {
    const it = items.find(x => x.id === l.item_id) || {};
    return { item_id: l.item_id, name: it.name || "", unit_id: l.unit_id, factor: Number(l.factor || 1),
      qty: Number(l.qty), unit_price: Number(l.unit_price), discount: Number(l.discount || 0) };
  });
  LS.set("sm.prefillInvoice", { doc_id: id, doc_no: doc.doc_no, customer_id: doc.customer_id,
    warehouse_id: doc.warehouse_id || null, lines: cart, at: Date.now() });
  toast("أمر البيع " + (doc.doc_no || "") + " جاهز في فاتورة المبيعات — راجع وارحّل");
  location.hash = "#/sales-invoice";
}

function printSalesDoc(d, lines) {
  const items = cacheGet("items") || [];
  const rows = (lines || []).map(l => `<tr><td>${esc((items.find(i => i.id === l.item_id) || {}).name || "")}</td>
      <td>${num(l.qty, 3)}</td><td>${money(l.unit_price)}</td><td>${money(l.qty * l.unit_price - l.discount)}</td></tr>`).join("");
  const html = `<div class="receipt" style="display:block">
      <p class="muted" style="text-align:center;margin:0 0 6px">${sdKindLabel(d.kind)} — ${esc(sdStatusLabel(d.status))}</p>
      <p class="muted">رقم: ${esc(d.doc_no || "")} — ${esc(String(d.doc_date || "").slice(0, 10))}</p>
      <p class="muted">العميل: ${esc(refName("customers", d.customer_id) || "عميل نقدي")}</p>
      <table><thead><tr><th>الصنف</th><th>كمية</th><th>سعر</th><th>إجمالي</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row-between"><span>الإجمالي</span><b>${money(d.total)}</b></div>
      ${d.notes ? `<p class="muted">${esc(d.notes)}</p>` : ""}
      <p class="muted">توقيع العميل: ____________</p>
    </div>`;
  printDoc("doc", html, { title: sdKindLabel(d.kind), invoice_no: d.doc_no, total: d.total });
}

/* جدول المتاح = موجود − محجوز */
async function renderAvailability(mount) {
  mount.innerHTML = `<div class="panel"><div class="panel-head"><h3>${ic("box")} المتاح والمحجوز</h3><div class="spacer"></div>
      <button class="btn btn-ghost btn-sm" id="av-reload">تحديث</button></div>
    <div class="panel-body" style="padding:14px"><div id="av-box"><div class="muted">جارٍ التحميل…</div></div></div></div>`;
  const load = async () => {
    const box = mount.querySelector("#av-box");
    if (!box) return;
    try {
      const r = await rpc("api_item_availability", { p_warehouse: S.warehouseId || null });
      if (!box.isConnected) return;
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الجلب");
      const items = cacheGet("items") || [];
      const whs = cacheGet("warehouses") || [];
      const rows = (r.rows || []).filter(x => Number(x.on_hand) !== 0 || Number(x.reserved) !== 0);
      box.innerHTML = rows.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الصنف</th><th>المخزن</th><th>موجود</th><th>محجوز</th><th>متاح</th></tr></thead>
        <tbody>${rows.map(x => {
          const it = items.find(i => i.id === x.item_id) || {};
          const avail = Number(x.available);
          return `<tr><td class="wrap">${esc(it.name || "")}</td>
            <td>${esc((whs.find(w => w.id === x.warehouse_id) || {}).name || "")}</td>
            <td>${num(x.on_hand, 3)}</td>
            <td>${Number(x.reserved) ? `<b style="color:#B45309">${num(x.reserved, 3)}</b>` : "0"}</td>
            <td><b style="color:${avail <= 0 ? "#B91C1C" : "#0F5132"}">${num(avail, 3)}</b></td></tr>`;
        }).join("")}</tbody></table></div>` : `<div class="empty">مفيش مخزون ولا حجوزات</div>`;
    } catch (e) { box.innerHTML = `<div class="alert alert-amber">محتاج نت (${esc(e.message)})</div>`; }
  };
  mount.querySelector("#av-reload").onclick = load;
  load();
}
