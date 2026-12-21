/* expiry.js — الباتشات وتواريخ الصلاحية + اقتراح إعادة الطلب */
async function renderExpiry(mount) {
  drawExpiry(mount);
  try { await refreshAll(["item_batches"]); } catch (e) {}
  if (document.querySelector("#ex-days")) drawExpiry(mount);
}

function drawExpiry(mount) {
  const days = Number(LS.get("sm.expiryDays", 30));
  let rows = [], summary = {};
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>تواريخ الصلاحية (الباتشات)</h3><div class="spacer"></div>
        <select id="ex-days" style="width:auto">
          ${[7, 15, 30, 60, 90, 180].map(d => `<option value="${d}" ${d === days ? "selected" : ""}>خلال ${d} يوم</option>`).join("")}
        </select>
        <button class="btn btn-ghost btn-sm" id="ex-add">+ إضافة باتش</button>
      </div>
      <div class="panel-body" style="padding:16px">
        <div id="ex-sum" class="grid3" style="margin-bottom:12px"></div>
        <div id="ex-table"><p class="muted">بيدوّر…</p></div>
      </div></div>`;
  mount.querySelector("#ex-days").onchange = (e) => { LS.set("sm.expiryDays", Number(e.target.value)); drawExpiry(mount); };
  mount.querySelector("#ex-add").onclick = () => openBatchAdd(mount);

  rpc("api_report_expiry", { p_days: days }).then(r => {
    if (!r || !r.ok) return;
    rows = r.rows || []; summary = r.summary || {};
    const sum = mount.querySelector("#ex-sum");
    if (sum) sum.innerHTML = `
      <div class="panel"><div class="panel-body"><div class="muted">باتشات</div><b style="font-size:22px">${num(summary.batches, 0)}</b></div></div>
      <div class="panel"><div class="panel-body"><div class="muted">قيمة البضاعة</div><b style="font-size:22px">${money(summary.value)}</b></div></div>
      <div class="panel"><div class="panel-body"><div class="muted">منتهية بالفعل</div><b style="font-size:22px;color:#B91C1C">${num(summary.expired, 0)}</b></div></div>`;
    const box = mount.querySelector("#ex-table");
    if (!box) return;
    box.innerHTML = rows.length ? `<div class="table-wrap"><table>
        <thead><tr><th>الصنف</th><th>المخزن</th><th>الباتش</th><th>الصلاحية</th><th>باقي أيام</th><th>الكمية</th><th>القيمة</th></tr></thead>
        <tbody>${rows.map(x => `<tr>
          <td class="wrap">${esc(x.name)}</td><td>${esc(x.warehouse)}</td><td dir="ltr">${esc(x.batch_no || "—")}</td>
          <td>${esc(x.expiry_date)}</td>
          <td><span class="badge ${x.days_left < 0 ? "badge-red" : x.days_left <= 7 ? "badge-amber" : "badge-green"}">${x.days_left < 0 ? "منتهي" : num(x.days_left, 0)}</span></td>
          <td>${num(x.qty, 2)}</td><td>${money(x.value)}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="alert alert-green">مفيش باتشات قرب تنتهي في الفترة دي 👍</div>`;
  }).catch((e) => {
    const box = mount.querySelector("#ex-table");
    if (box) box.innerHTML = `<div class="alert alert-amber">${esc(errMsg(e, "محتاج نت لعرض الصلاحيات"))}</div>`;
  });
}

function openBatchAdd(mount) {
  const items = (cacheGet("items") || []).filter(i => i.active !== false);
  const whs = cacheGet("warehouses") || [];
  const m = modal({
    title: "إضافة باتش",
    body: `<div class="grid2">
        <label class="field"><span>الصنف</span><select id="bt-item">${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
        <label class="field"><span>المخزن</span><select id="bt-wh">${whs.map(w => `<option value="${esc(w.id)}" ${w.id === S.warehouseId ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></label>
        <label class="field"><span>رقم الباتش</span><input id="bt-no" dir="ltr" placeholder="B-001"></label>
        <label class="field"><span>تاريخ الصلاحية</span><input id="bt-exp" type="date" lang="ar-EG"></label>
        <label class="field"><span>الكمية</span><input id="bt-qty" type="number" step="0.001" value="0"></label>
        <label class="field"><span>سعر التكلفة</span><input id="bt-cost" type="number" step="0.01" value="0"></label>
      </div>
      <p class="muted">الباتش بيسجل كمية الصلاحية فقط — الكمية بتدخل المخزون من فاتورة الشراء أو الاستلام.</p>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-go>حفظ الباتش</button>`
  });
  m.foot.querySelector("[data-go]").onclick = async () => {
    try {
      const r = await rpc("api_batch_add", { p: {
        item_id: m.body.querySelector("#bt-item").value,
        warehouse_id: m.body.querySelector("#bt-wh").value,
        batch_no: m.body.querySelector("#bt-no").value || null,
        expiry_date: m.body.querySelector("#bt-exp").value || null,
        qty: Number(m.body.querySelector("#bt-qty").value || 0),
        unit_cost: Number(m.body.querySelector("#bt-cost").value || 0)
      } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      m.close(); toast("الباتش اتضاف ✅");
      await refreshAll(["item_batches"]);
      drawExpiry(mount);
    } catch (e) { toast(e.message, "err"); }
  };
}

/* اقتراح إعادة الطلب من حركة البيع */
async function renderReorder(mount) {
  mount.innerHTML = `<div class="panel"><div class="panel-head"><h3>اقتراح إعادة طلب</h3>
      <div class="spacer"></div><select id="ro-days" style="width:auto">
        <option value="30">آخر ٣٠ يوم</option><option value="60">آخر ٦٠ يوم</option><option value="90">آخر ٩٠ يوم</option>
      </select></div>
      <div class="panel-body" style="padding:16px">
        <p class="muted">الاقتراح بيحسب متوسط البيع اليومي لكل صنف، ويقارنه بالرصيد وحد الطلب، ويقترح كمية تغطي الفترة القادمة.</p>
        <div id="ro-body"><p class="muted">بيدوّر…</p></div>
      </div></div>`;
  const run = async () => {
    const days = Number(mount.querySelector("#ro-days").value || 30);
    const box = mount.querySelector("#ro-body");
    try {
      const sales = await rest("sales", { filters: "store_id=eq." + storeId() + "&status=eq.posted&sale_date=gte." + new Date(Date.now() - days * 864e5).toISOString().slice(0, 10), limit: 2000 });
      const ids = (sales || []).map(s => s.id);
      let lines = [];
      if (ids.length) {
        lines = await rest("sale_items", { filters: "sale_id=in.(" + ids.join(",") + ")", limit: 5000 });
      }
      const items = cacheGet("items") || [];
      const stock = cacheGet("item_stock") || [];
      const byItem = {};
      (lines || []).forEach(l => {
        byItem[l.item_id] = byItem[l.item_id] || { qty: 0 };
        byItem[l.item_id].qty += Number(l.qty || 0) * Number(l.factor || 1);
      });
      const rows = items.filter(i => i.active !== false).map(i => {
        const sold = (byItem[i.id] || {}).qty || 0;
        const qty = stock.filter(s => s.item_id === i.id).reduce((a, s) => a + Number(s.qty || 0), 0);
        const perDay = sold / days;
        const minQty = Number(i.min_qty || 0);
        const cover = perDay * 30;
        const suggest = Math.max(0, Math.ceil(cover + minQty - qty));
        return { name: i.name, sold, qty, perDay, minQty, suggest, days_left: perDay > 0 ? Math.round(qty / perDay) : null };
      }).filter(r => r.suggest > 0 && (r.sold > 0 || r.qty <= r.minQty))
        .sort((a, b) => (a.days_left === null ? 9999 : a.days_left) - (b.days_left === null ? 9999 : b.days_left));
      box.innerHTML = rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>الصنف</th><th>مبيعات الفترة</th><th>الرصيد</th><th>يوميًا</th><th>يكفي كام يوم</th><th>حد الطلب</th><th>الكمية المقترحة</th></tr></thead>
          <tbody>${rows.map(r => `<tr>
            <td class="wrap">${esc(r.name)}</td><td>${num(r.sold, 2)}</td><td>${num(r.qty, 2)}</td>
            <td>${num(r.perDay, 3)}</td>
            <td>${r.days_left === null ? "—" : num(r.days_left, 0)}</td><td>${num(r.minQty, 2)}</td>
            <td><b style="color:#0F5132">${num(r.suggest, 0)}</b></td></tr>`).join("")}</tbody></table></div>
        <p class="muted" style="margin-top:10px">الكمية المقترحة = تغطية ٣٠ يوم من متوسط البيع + حد الطلب − الرصيد الحالي.</p>`
        : `<div class="alert alert-green">كل الأصناف مغطّية كفاية في الفترة دي</div>`;
    } catch (e) { box.innerHTML = `<div class="alert alert-amber">${esc(errMsg(e,"محتاج نت لحساب الاقتراح"))}</div>`; }
  };
  mount.querySelector("#ro-days").onchange = run;
  run();
}
