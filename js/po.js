/* po.js — أوامر الشراء: إنشاء، استلام (مع تالف)، إلغاء، وأسعار الموردين */
const PO_STATUS = { draft: "مسودة", confirmed: "مؤكد", partial: "استلام جزئي", received: "مستلم", cancelled: "ملغي" };

async function renderPurchaseOrders(mount) {
  drawPurchaseOrders(mount);
  if (!window.__poRefreshing) {
    window.__poRefreshing = true;
    refreshAll(["purchase_orders", "purchase_order_items", "supplier_item_prices"])
      .then(() => { window.__poRefreshing = false; if (document.querySelector("#po-new")) drawPurchaseOrders(mount); })
      .catch(() => { window.__poRefreshing = false; });
  }
}

function drawPurchaseOrders(mount) {
  const pos = (cacheGet("purchase_orders") || []).slice().sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  const supName = id => (cacheGet("suppliers").find(s => s.id === id) || {}).name || "—";
  const items = cacheGet("purchase_order_items") || [];

  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>أوامر الشراء</h3><div class="spacer"></div>
        <button class="btn btn-primary btn-sm" id="po-new">+ أمر شراء جديد</button></div>
      <div class="panel-body" style="padding:16px">
        <p class="muted">أمر شراء → استلام (بكميات مستلمة وتالف) → فاتورة مورد بتترحّل تلقائي والمخزون بيزيد بالاستلام.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>الرقم</th><th>المورد</th><th>التاريخ</th><th>الإجمالي</th><th>الاستلام</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${pos.map(p => {
            const lines = items.filter(l => l.po_id === p.id);
            const ordered = lines.reduce((a, l) => a + Number(l.qty || 0), 0);
            const got = lines.reduce((a, l) => a + Number(l.received_qty || 0), 0);
            const pct = ordered ? Math.round((got / ordered) * 100) : 0;
            return `<tr data-id="${esc(p.id)}">
              <td dir="ltr">${esc(p.po_no || "")}</td>
              <td>${esc(supName(p.supplier_id))}</td>
              <td>${esc(p.order_date || "")}</td>
              <td>${money(p.total)}</td>
              <td>${pct}%</td>
              <td><span class="badge ${p.status === "received" ? "badge-green" : p.status === "cancelled" ? "badge-red" : "badge-amber"}">${PO_STATUS[p.status] || p.status}</span></td>
              <td>
                ${p.status !== "received" && p.status !== "cancelled" ? `<button class="btn btn-primary btn-sm" data-recv>استلام</button>` : ""}
                ${p.status === "draft" ? `<button class="btn btn-ghost btn-sm" data-approve>اعتماد</button>` : ""}
                <button class="btn btn-ghost btn-sm" data-view>عرض</button>
                <button class="btn btn-ghost btn-sm" data-podoc>${ic("printer", 14)} طباعة</button>
                ${p.status === "draft" || p.status === "confirmed" ? `<button class="icon-btn" data-cancel title="إلغاء">✕</button>` : ""}
              </td></tr>`;
          }).join("") || `<tr><td colspan="7"><div class="empty">مفيش أوامر شراء — اعمل أمر جديد</div></td></tr>`}
          </tbody></table></div>
      </div></div>`;

  mount.querySelector("#po-new").onclick = () => openPOCreate(mount);
  mount.querySelectorAll("[data-recv]").forEach(b => b.onclick = () => openPOReceive(b.closest("tr").dataset.id, mount));
  mount.querySelectorAll("[data-view]").forEach(b => b.onclick = () => openPOView(b.closest("tr").dataset.id, mount));
  mount.querySelectorAll("[data-podoc]").forEach(b => b.onclick = () => printPODoc(b.closest("tr").dataset.id));
  mount.querySelectorAll("[data-approve]").forEach(b => b.onclick = async () => {
    try {
      const r = await rpc("api_po_approve", { p_id: b.closest("tr").dataset.id });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الاعتماد");
      toast("الأمر اتعتمد ✅"); route();
    } catch (e) { toast(e.message, "err"); }
  });
  mount.querySelectorAll("[data-cancel]").forEach(b => b.onclick = async () => {
    if (!confirm("إلغاء أمر الشراء؟")) return;
    try {
      const r = await rpc("api_po_cancel", { p_id: b.closest("tr").dataset.id });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الإلغاء");
      toast("اتلغى ✅"); route();
    } catch (e) { toast(e.message, "err"); }
  });
}

function openPOCreate(mount, existing) {
  const sups = cacheGet("suppliers") || [];
  const whs = cacheGet("warehouses") || [];
  const items = (cacheGet("items") || []).filter(i => i.active !== false);
  const sip = cacheGet("supplier_item_prices") || [];
  const rows = [];

  const m = modal({
    title: existing ? "تعديل أمر شراء" : "أمر شراء جديد",
    wide: true,
    body: `<div class="grid3">
        <label class="field"><span>المورد</span><select id="po-sup">
          <option value="">— اختر —</option>
          ${sups.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select></label>
        <label class="field"><span>المخزن</span><select id="po-wh">
          ${whs.map(w => `<option value="${esc(w.id)}" ${w.id === S.warehouseId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
        <label class="field"><span>تاريخ الأمر</span><input id="po-date" type="date" lang="ar-EG" value="${new Date().toISOString().slice(0, 10)}"></label>
      </div>
      <div class="grid2">
        <label class="field"><span>تاريخ متوقع للاستلام</span><input id="po-exp" type="date" lang="ar-EG"></label>
        <label class="field"><span>ملاحظات</span><input id="po-notes" placeholder="اختياري"></label>
      </div>
      <div class="panel" style="margin-top:12px"><div class="panel-body" style="padding:12px">
        <div class="grid3" style="align-items:end">
          <label class="field" style="margin:0"><span>الصنف</span><select id="po-item">
            ${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
          <label class="field" style="margin:0"><span>الكمية</span><input id="po-qty" type="number" step="0.001" value="1"></label>
          <label class="field" style="margin:0"><span>سعر الشراء</span><input id="po-price" type="number" step="0.01" value="0"></label>
        </div>
        <button class="btn btn-ghost btn-sm" id="po-addline" style="margin-top:8px">+ إضافة بند</button>
        <div id="po-lines" style="margin-top:10px"></div>
      </div></div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button>
      <button class="btn btn-ghost" data-draft>حفظ كمسودة</button>
      <button class="btn btn-primary" data-save>حفظ وتأكيد</button>`
  });

  const supSel = m.body.querySelector("#po-sup");
  const itemSel = m.body.querySelector("#po-item");
  const priceInput = m.body.querySelector("#po-price");
  const prefill = () => {
    const sup = supSel.value, it = itemSel.value;
    const known = sip.find(x => x.supplier_id === sup && x.item_id === it);
    const item = items.find(i => i.id === it) || {};
    priceInput.value = known ? known.last_price : (item.purchase_price || 0);
  };
  supSel.onchange = prefill;
  itemSel.onchange = prefill;
  prefill();

  const drawLines = () => {
    const box = m.body.querySelector("#po-lines");
    box.innerHTML = rows.length ? `<table><thead><tr><th>الصنف</th><th>كمية</th><th>سعر</th><th>إجمالي</th><th></th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr><td>${esc(r.name)}</td><td>${num(r.qty, 3)}</td><td>${money(r.unit_price)}</td>
        <td>${money(r.qty * r.unit_price)}</td><td><button class="icon-btn" data-del="${i}">🗑️</button></td></tr>`).join("")}</tbody></table>
      <div class="row-between" style="margin-top:8px"><b>الإجمالي</b><b>${money(rows.reduce((a, r) => a + r.qty * r.unit_price, 0))}</b></div>` : `<p class="muted">مفيش بنود بعد</p>`;
    box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { rows.splice(+b.dataset.del, 1); drawLines(); });
  };
  m.body.querySelector("#po-addline").onclick = () => {
    const item = items.find(i => i.id === itemSel.value);
    const qty = Number(m.body.querySelector("#po-qty").value || 0);
    const price = Number(priceInput.value || 0);
    if (!item || qty <= 0) { toast("اختر صنف وكمية", "err"); return; }
    rows.push({ item_id: item.id, name: item.name, qty, unit_price: price, factor: 1 });
    drawLines();
  };

  const save = async (status) => {
    if (!rows.length) { toast("أضف بند واحد على الأقل", "err"); return; }
    try {
      const r = await rpc("api_po_save", { p: {
        supplier_id: supSel.value || null,
        warehouse_id: m.body.querySelector("#po-wh").value,
        order_date: m.body.querySelector("#po-date").value,
        expected_date: m.body.querySelector("#po-exp").value || null,
        notes: m.body.querySelector("#po-notes").value || null,
        status,
        items: rows.map(x => ({ item_id: x.item_id, qty: x.qty, factor: 1, unit_price: x.unit_price }))
      } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      m.close(); toast("أمر الشراء " + r.po_no + " ✅");
      route();
    } catch (e) { toast(e.message, "err"); }
  };
  m.foot.querySelector("[data-save]").onclick = () => save("confirmed");
  m.foot.querySelector("[data-draft]").onclick = () => save("draft");
  drawLines();
}

async function openPOReceive(poId, mount) {
  let lines = [];
  try { lines = await rest("purchase_order_items", { filters: "po_id=eq." + poId, limit: 200 }); } catch (e) { lines = (cacheGet("purchase_order_items") || []).filter(l => l.po_id === poId); }
  const items = cacheGet("items") || [];
  const po = (cacheGet("purchase_orders") || []).find(p => p.id === poId) || {};
  const m = modal({
    title: "استلام " + (po.po_no || ""),
    wide: true,
    body: `<p class="muted">اكتب الكميات المستلمة فعليًا، وأي كمية وصلت تالفة سجّلها في عمود التالف (مش هتدخل المخزون).</p>
      <div class="table-wrap"><table>
        <thead><tr><th>الصنف</th><th>المطلوب</th><th>اتستلم قبل</th><th>مستلم الآن</th><th>تالف</th><th>سعر</th><th>باتش / صلاحية</th></tr></thead>
        <tbody>${lines.map(l => {
          const it = items.find(i => i.id === l.item_id) || {};
          const remaining = Math.max(0, Number(l.qty) - Number(l.received_qty || 0));
          return `<tr data-line="${esc(l.id)}" data-track="${it.track_expiry ? 1 : 0}">
            <td class="wrap">${esc(it.name || "—")}</td>
            <td>${num(l.qty, 3)}</td>
            <td>${num(l.received_qty || 0, 3)}</td>
            <td><input type="number" step="0.001" data-recv value="${remaining}" style="width:100px"></td>
            <td><input type="number" step="0.001" data-dmg value="0" style="width:90px"></td>
            <td>${money(l.unit_price)}</td>
            <td>${it.track_expiry ? `<input data-batch placeholder="باتش" style="width:80px" dir="ltr">
                <input data-expiry type="date" lang="ar-EG" style="width:130px">` : `<span class="muted">—</span>`}</td></tr>`;
        }).join("")}</tbody></table></div>
      <label class="field" style="margin-top:10px"><span>المدفوع للمورد الآن (اختياري)</span><input id="po-paid" type="number" step="0.01" value="0"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-go>استلام وترحيل الفاتورة</button>`
  });
  m.foot.querySelector("[data-go]").onclick = async () => {
    const payload = [...m.body.querySelectorAll("tr[data-line]")].map(tr => {
      const b = tr.querySelector("[data-batch]"), e = tr.querySelector("[data-expiry]");
      return {
        po_item_id: tr.dataset.line,
        received_qty: Number(tr.querySelector("[data-recv]").value || 0),
        damaged_qty: Number(tr.querySelector("[data-dmg]").value || 0),
        batch_no: b ? (b.value || null) : null,
        expiry_date: e ? (e.value || null) : null
      };
    });
    try {
      const r = await rpc("api_po_receive", { p: { po_id: poId, items: payload, paid: Number(m.body.querySelector("#po-paid").value || 0) } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الاستلام");
      m.close();
      toast("اتعملت فاتورة مورد " + r.invoice_no + " ✅");
      await refreshAll(["purchase_orders", "purchase_order_items", "purchases", "items", "item_stock"]);
      route();
    } catch (e) { toast(e.message, "err"); }
  };
}

async function openPOView(poId, mount) {
  let lines = [];
  try { lines = await rest("purchase_order_items", { filters: "po_id=eq." + poId, limit: 200 }); } catch (e) { lines = []; }
  const items = cacheGet("items") || [];
  const po = (cacheGet("purchase_orders") || []).find(p => p.id === poId) || {};
  const sup = (cacheGet("suppliers") || []).find(s => s.id === po.supplier_id) || {};
  modal({
    title: "أمر شراء " + (po.po_no || ""),
    wide: true,
    body: `<p class="muted">${esc(sup.name || "—")} · ${esc(po.order_date || "")} · ${PO_STATUS[po.status] || po.status} · الإجمالي ${money(po.total)}</p>
      <div class="table-wrap"><table><thead><tr><th>الصنف</th><th>مطلوب</th><th>مستلم</th><th>تالف</th><th>سعر</th></tr></thead>
      <tbody>${lines.map(l => { const it = items.find(i => i.id === l.item_id) || {};
        return `<tr><td class="wrap">${esc(it.name || "—")}</td><td>${num(l.qty, 3)}</td><td>${num(l.received_qty || 0, 3)}</td>
          <td>${num(l.damaged_qty || 0, 3)}</td><td>${money(l.unit_price)}</td></tr>`; }).join("")}</tbody></table></div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>`
  });
}
