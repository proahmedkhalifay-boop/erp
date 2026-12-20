/* transfers.js — تحويل مخزن→مخزن، خزينة→خزينة، تسويات مخزون */
async function renderTransfers(mount) {
  drawTransfers(mount);
  if (!window.__trRefreshing) {
    window.__trRefreshing = true;
    refreshAll(["transfers", "transfer_items"])
      .then(() => { window.__trRefreshing = false; if (document.querySelector("#tr-tabs")) drawTransfers(mount); })
      .catch(() => { window.__trRefreshing = false; });
  }
}

function drawTransfers(mount) {
  mount.innerHTML = `<div class="tabs" id="tr-tabs">
      <button class="tab active" data-tab="wh">تحويل مخازن</button>
      <button class="tab" data-tab="cash">تحويل خزائن</button>
      <button class="tab" data-tab="adj">تسويات مخزون</button>
    </div><div id="tr-body"></div>`;
  const body = mount.querySelector("#tr-body");
  mount.querySelectorAll("#tr-tabs .tab").forEach(b => b.onclick = () => {
    mount.querySelectorAll("#tr-tabs .tab").forEach(x => x.classList.toggle("active", x === b));
    if (b.dataset.tab === "wh") drawWarehouseTab();
    else if (b.dataset.tab === "cash") drawCashTab();
    else drawAdjustTab();
  });
  const whs = cacheGet("warehouses") || [];
  const accs = (cacheGet("accounts") || []).filter(a => a.active !== false);
  const items = (cacheGet("items") || []).filter(i => i.active !== false);

  function drawList(kind) {
    const list = (cacheGet("transfers") || []).filter(t => t.kind === kind)
      .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
    const whName = id => (whs.find(w => w.id === id) || {}).name || "—";
    const accName = id => (accs.find(a => a.id === id) || {}).name || "—";
    return `<div class="panel" style="margin-top:12px"><div class="panel-head"><h3>${kind === "cash" ? "تحويلات الخزائن" : "تحويلات المخازن"}</h3></div>
      <div class="panel-body" style="padding:12px">
      <div class="table-wrap"><table>
        <thead><tr><th>الرقم</th><th>${kind === "cash" ? "من → إلى" : "من مخزن → إلى مخزن"}</th><th>${kind === "cash" ? "المبلغ" : "بنود"}</th><th>استلم</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${list.map(t => {
          const lines = (cacheGet("transfer_items") || []).filter(l => l.transfer_id === t.id);
          return `<tr data-id="${esc(t.id)}">
            <td dir="ltr">${esc(t.transfer_no || "")}</td>
            <td>${kind === "cash" ? esc(accName(t.from_account_id)) + " → " + esc(accName(t.to_account_id))
                                  : esc(whName(t.from_warehouse_id)) + " → " + esc(whName(t.to_warehouse_id))}</td>
            <td>${kind === "cash" ? money(t.amount) : num(lines.length, 0) + " صنف"}</td>
            <td>${esc(t.received_by || "—")}</td>
            <td><span class="badge ${t.status === "posted" ? "badge-green" : t.status === "cancelled" ? "badge-red" : "badge-amber"}">${t.status === "posted" ? "مرحّل" : t.status === "cancelled" ? "ملغي" : "مسودة"}</span></td>
            <td>${t.status === "draft" ? `<button class="btn btn-primary btn-sm" data-post>ترحيل واستلام</button>
                <button class="icon-btn" data-cancel title="إلغاء">✕</button>` : ""}
                <button class="btn btn-ghost btn-sm" data-docprint>${ic("printer", 14)} طباعة</button></td>
          </tr>`;
        }).join("") || `<tr><td colspan="6"><div class="empty">مفيش تحويلات</div></td></tr>`}</tbody></table></div></div></div>`;
  }

  function wireList(container, kind) {
    container.querySelectorAll("[data-post]").forEach(b => b.onclick = async () => {
      const tr = b.closest("tr");
      const recv = prompt("اسم اللي استلم؟", "");
      if (recv === null) return;
      try {
        const r = await rpc("api_transfer_post", { p_id: tr.dataset.id, p_received_by: recv || null });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الترحيل");
        toast("التحويل اترحّل ✅");
        const t = (cacheGet("transfers") || []).find(x => x.id === tr.dataset.id);
        const lines = (cacheGet("transfer_items") || []).filter(l => l.transfer_id === tr.dataset.id);
        await refreshAll(["transfers", "transfer_items", "item_stock"]);
        await renderTransfers(mount);
        setTimeout(() => printTransferReceipt(t, lines, kind, whs, accs, items), 400);
      } catch (e) { toast(e.message, "err"); }
    });
    container.querySelectorAll("[data-cancel]").forEach(b => b.onclick = async () => {
      if (!confirm("إلغاء التحويل؟")) return;
      try { await rpc("api_transfer_cancel", { p_id: b.closest("tr").dataset.id }); toast("اتلغى"); renderTransfers(mount); }
      catch (e) { toast(e.message, "err"); }
    });
    container.querySelectorAll("[data-docprint]").forEach(b => b.onclick = () => printTransferDoc(b.closest("tr").dataset.id));
    container.querySelectorAll("[data-print]").forEach(b => b.onclick = () => {
      const tr = b.closest("tr");
      const t = (cacheGet("transfers") || []).find(x => x.id === tr.dataset.id);
      printTransferReceipt(t, (cacheGet("transfer_items") || []).filter(l => l.transfer_id === tr.dataset.id), kind, whs, accs, items);
    });
  }

  function drawWarehouseTab() {
    body.innerHTML = `<div class="panel"><div class="panel-head"><h3>تحويل بين المخازن</h3></div>
      <div class="panel-body" style="padding:16px">
        <div class="grid3">
          <label class="field"><span>من مخزن</span><select id="tr-from">${whs.map(w => `<option value="${esc(w.id)}" ${w.id === S.warehouseId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
          <label class="field"><span>إلى مخزن</span><select id="tr-to">${whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("")}</select></label>
          <label class="field"><span>استلم (اسم)</span><input id="tr-recv" placeholder="اسم المستلم"></label>
        </div>
        <div class="grid3" style="align-items:end">
          <label class="field" style="margin:0"><span>الصنف</span><select id="tr-item">${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
          <label class="field" style="margin:0"><span>الكمية</span><input id="tr-qty" type="number" step="0.001" value="1"></label>
          <label class="field" style="margin:0"><span>الوحدة</span><select id="tr-unit"></select></label>
          <button class="btn btn-ghost" id="tr-add">+ إضافة بند</button>
          <small class="muted" id="tr-unit-hint"></small>
        </div>
        <div id="tr-lines" style="margin-top:10px"></div>
        <div class="grid2" style="margin-top:10px">
          <label class="field"><span>ملاحظات</span><input id="tr-notes"></label>
          <div style="display:flex;align-items:end"><button class="btn btn-primary" id="tr-save">حفظ وترحيل التحويل</button></div>
        </div>
      </div></div>${drawList("warehouse")}`;
    const rows = [];
    const drawRows = () => {
      const box = body.querySelector("#tr-lines");
      box.innerHTML = rows.length ? `<table><thead><tr><th>الصنف</th><th>الكمية</th><th></th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td>${esc(r.name)}</td><td>${num(r.qty, 3)}</td><td><button class="icon-btn" data-del="${i}">🗑️</button></td></tr>`).join("")}
        </tbody></table>` : `<p class="muted">مفيش بنود</p>`;
      box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { rows.splice(+b.dataset.del, 1); drawRows(); });
    };
    body.querySelector("#tr-add").onclick = () => {
      const it = items.find(i => i.id === body.querySelector("#tr-item").value);
      const fillUnits = () => {
        const sel = body.querySelector("#tr-unit");
        if (!sel) return;
        const itm = items.find(i => i.id === body.querySelector("#tr-item").value);
        const us = (cacheGet("item_units") || []).filter(u => u.item_id === (itm && itm.id));
        sel.innerHTML = us.length
          ? us.map(u => `<option value="${esc(u.id)}">${esc(refName("units", u.unit_id))}${Number(u.factor) > 1 ? " ×" + num(u.factor, 3) : ""}</option>`).join("")
          : `<option value="">الوحدة الأساسية</option>`;
      };
      const itemSel = body.querySelector("#tr-item");
      if (itemSel) { itemSel.onchange = fillUnits; fillUnits(); }
      const qty = Number(body.querySelector("#tr-qty").value || 0);
      if (!it || qty <= 0) { toast("اختر صنف وكمية", "err"); return; }
      const uSel = body.querySelector("#tr-unit");
      const iu = uSel && uSel.value ? (cacheGet("item_units") || []).find(u => u.id === uSel.value) : null;
      rows.push({ item_id: it.id, name: it.name, qty, factor: iu ? Number(iu.factor || 1) : 1, unit_id: iu ? iu.unit_id : null });
      drawRows();
    };
    body.querySelector("#tr-save").onclick = async () => {
      if (!rows.length) { toast("أضف بند", "err"); return; }
      try {
        const saved = await rpc("api_transfer_save", { p: {
          kind: "warehouse",
          from_warehouse_id: body.querySelector("#tr-from").value,
          to_warehouse_id: body.querySelector("#tr-to").value,
          received_by: body.querySelector("#tr-recv").value || null,
          notes: body.querySelector("#tr-notes").value || null,
          items: rows.map(r => ({ item_id: r.item_id, qty: r.qty, factor: r.factor || 1, unit_id: r.unit_id || null }))
        } });
        if (!saved || !saved.ok) throw new Error((saved && saved.message) || "تعذر الحفظ");
        const posted = await rpc("api_transfer_post", { p_id: saved.transfer_id, p_received_by: body.querySelector("#tr-recv").value || null });
        if (!posted || !posted.ok) throw new Error((posted && posted.message) || "تعذر الترحيل");
        toast("التحويل " + saved.transfer_no + " اترحّل ✅");
        await refreshAll(["transfers", "transfer_items", "item_stock"]);
        const receiptData = { transfer_no: saved.transfer_no, received_by: body.querySelector("#tr-recv").value,
          from_warehouse_id: body.querySelector("#tr-from").value, to_warehouse_id: body.querySelector("#tr-to").value,
          created_at: new Date().toISOString() };
        const receiptLines = rows.map(r => ({ item_id: r.item_id, qty: r.qty }));
        await renderTransfers(mount);
        setTimeout(() => printTransferReceipt(receiptData, receiptLines, "warehouse", whs, accs, items), 400);
      } catch (e) { toast(e.message, "err"); }
    };
    drawRows(); wireList(body, "warehouse");
  }

  function drawCashTab() {
    body.innerHTML = `<div class="panel"><div class="panel-head"><h3>تحويل بين الخزائن</h3></div>
      <div class="panel-body" style="padding:16px">
        <div class="grid3">
          <label class="field"><span>من خزينة</span><select id="ct-from">${accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
          <label class="field"><span>إلى خزينة</span><select id="ct-to">${accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
          <label class="field"><span>المبلغ</span><input id="ct-amount" type="number" step="0.01" value="0"></label>
        </div>
        <div class="grid2">
          <label class="field"><span>استلم (اسم)</span><input id="ct-recv"></label>
          <label class="field"><span>ملاحظات</span><input id="ct-notes"></label>
        </div>
        <button class="btn btn-primary" id="ct-save">حفظ وترحيل التحويل</button>
      </div></div>${drawList("cash")}`;
    body.querySelector("#ct-save").onclick = async () => {
      try {
        const saved = await rpc("api_transfer_save", { p: {
          kind: "cash",
          from_account_id: body.querySelector("#ct-from").value,
          to_account_id: body.querySelector("#ct-to").value,
          amount: Number(body.querySelector("#ct-amount").value || 0),
          received_by: body.querySelector("#ct-recv").value || null,
          notes: body.querySelector("#ct-notes").value || null
        } });
        if (!saved || !saved.ok) throw new Error((saved && saved.message) || "تعذر الحفظ");
        const posted = await rpc("api_transfer_post", { p_id: saved.transfer_id, p_received_by: body.querySelector("#ct-recv").value || null });
        if (!posted || !posted.ok) throw new Error((posted && posted.message) || "تعذر الترحيل");
        toast("التحويل " + saved.transfer_no + " اترحّل ✅");
        await refreshAll(["transfers", "accounts"]);
        renderTransfers(mount);
      } catch (e) { toast(e.message, "err"); }
    };
    wireList(body, "cash");
  }

  function drawAdjustTab() {
    body.innerHTML = `<div class="panel"><div class="panel-head"><h3>تسوية مخزون</h3></div>
      <div class="panel-body" style="padding:16px">
        <div class="grid3">
          <label class="field"><span>المخزن</span><select id="aj-wh">${whs.map(w => `<option value="${esc(w.id)}" ${w.id === S.warehouseId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
          <label class="field"><span>نوع التسوية</span><select id="aj-kind">
            <option value="damage">تالف</option><option value="shortage">نقص</option><option value="surplus">زيادة</option></select></label>
          <label class="field"><span>السبب (إلزامي)</span><input id="aj-reason" placeholder="مثال: كسر أثناء الترتيب"></label>
        </div>
        <div class="grid3" style="align-items:end">
          <label class="field" style="margin:0"><span>الصنف</span><select id="aj-item">${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
          <label class="field" style="margin:0"><span>الكمية</span><input id="aj-qty" type="number" step="0.001" value="1"></label>
          <button class="btn btn-ghost" id="aj-add">+ إضافة بند</button>
        </div>
        <div id="aj-lines" style="margin-top:10px"></div>
        <button class="btn btn-primary" id="aj-save" style="margin-top:10px">تنفيذ التسوية</button>
      </div></div>`;
    const rows = [];
    const drawRows = () => {
      const box = body.querySelector("#aj-lines");
      box.innerHTML = rows.length ? `<table><thead><tr><th>الصنف</th><th>الكمية</th><th></th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td>${esc(r.name)}</td><td>${num(r.qty, 3)}</td><td><button class="icon-btn" data-del="${i}">🗑️</button></td></tr>`).join("")}
        </tbody></table>` : `<p class="muted">مفيش بنود</p>`;
      box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { rows.splice(+b.dataset.del, 1); drawRows(); });
    };
    body.querySelector("#aj-add").onclick = () => {
      const it = items.find(i => i.id === body.querySelector("#aj-item").value);
      const qty = Number(body.querySelector("#aj-qty").value || 0);
      if (!it || qty <= 0) { toast("اختر صنف وكمية", "err"); return; }
      rows.push({ item_id: it.id, name: it.name, qty });
      drawRows();
    };
    body.querySelector("#aj-save").onclick = async () => {
      if (!rows.length) { toast("أضف بند", "err"); return; }
      const reason = body.querySelector("#aj-reason").value.trim();
      if (!reason) { toast("السبب إلزامي", "err"); return; }
      try {
        const r = await rpc("api_stock_adjust", { p: {
          warehouse_id: body.querySelector("#aj-wh").value,
          kind: body.querySelector("#aj-kind").value,
          reason,
          items: rows.map(x => ({ item_id: x.item_id, qty: x.qty }))
        } });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التسوية");
        toast("التسوية اتنفذت ✅");
        await refreshAll(["item_stock", "items"]);
        renderTransfers(mount);
        document.querySelectorAll("#tr-tabs .tab").forEach(x => x.classList.toggle("active", x.dataset.tab === "adj"));
        drawAdjustTab();
      } catch (e) { toast(e.message, "err"); }
    };
    drawRows();
  }

  drawWarehouseTab();
}

function printTransferReceipt(t, lines, kind, whs, accs, items) {
  if (!t) return;
  const store = S.session.store ? S.session.store.name : "";
  const whName = id => (whs.find(w => w.id === id) || {}).name || "—";
  const accName = id => (accs.find(a => a.id === id) || {}).name || "—";
  const rows = kind === "cash"
    ? `<tr><td>${esc(accName(t.from_account_id))} → ${esc(accName(t.to_account_id))}</td><td>${money(t.amount)}</td></tr>`
    : lines.map(l => `<tr><td>${esc((items.find(i => i.id === l.item_id) || {}).name || "—")}</td><td>${num(l.qty, 3)}</td></tr>`).join("");
  const html = `<div id="receipt" class="receipt">
      <p class="muted">${kind === "cash" ? "تحويل خزينة" : "تحويل مخزن"} — ${esc(t.transfer_no || "")} — ${esc(new Date(t.created_at || Date.now()).toLocaleString("en-GB"))}</p>
      ${kind === "cash" ? "" : `<p class="muted">من ${esc(whName(t.from_warehouse_id))} إلى ${esc(whName(t.to_warehouse_id))}</p>`}
      <table><thead><tr><th>${kind === "cash" ? "البيان" : "الصنف"}</th><th>${kind === "cash" ? "المبلغ" : "الكمية"}</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="muted">استلم: ${esc(t.received_by || "____________")}</p>
      <p class="muted">توقيع المستلم: ____________</p>
    </div>`;
  printDoc("receipt", html, { title: kind === "cash" ? "سند تحويل خزينة" : "سند تحويل مخزن", invoice_no: t.transfer_no || "", total: t.amount || 0 });
}
