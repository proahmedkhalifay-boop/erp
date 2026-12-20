/* serials.js — الأرقام التسلسلية (IMEI/سيريال) والضمان */
const SERIAL_STATUS = { in_stock: "متاح", sold: "مباع", returned: "مرتجع", damaged: "تالف", reserved: "محجوز" };
const SERIAL_BADGE = { in_stock: "badge-green", sold: "badge-gray", returned: "badge-amber", damaged: "badge-red", reserved: "badge-amber" };

async function renderSerials(mount) {
  mount.innerHTML = `<div class="panel">
    <div class="panel-head"><h3>${ic("box")} الأرقام التسلسلية (IMEI / سيريال)</h3><div class="spacer"></div>
      <div class="toolbar">
        <button class="btn btn-primary btn-sm" id="ser-add">+ استلام سيريالات</button>
        <button class="btn btn-ghost btn-sm" id="ser-find">بحث سريع</button>
      </div></div>
    <div class="panel-body" style="padding:16px">
      <div class="toolbar" style="margin-bottom:10px">
        <input id="ser-q" placeholder="ابحث بالسيريال أو اسم الصنف…" style="min-width:220px">
        <select id="ser-status">
          <option value="">كل الحالات</option>
          ${Object.entries(SERIAL_STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}
        </select>
        <button class="btn btn-primary btn-sm" id="ser-run">تشغيل</button>
      </div>
      <div id="ser-out"><div class="empty">جارٍ التحميل…</div></div>
    </div></div>`;
  const draw = async () => {
    const out = mount.querySelector("#ser-out");
    try {
      const r = await rpc("api_serials_list", {
        p_item: null,
        p_status: mount.querySelector("#ser-status").value || null,
        p_q: mount.querySelector("#ser-q").value.trim() || null
      });
      if (!r || !r.ok) { out.innerHTML = `<div class="empty">${esc((r && r.message) || "تعذر التحميل")}</div>`; return; }
      out.innerHTML = `<div class="table-wrap" style="max-height:none"><table>
        <thead><tr><th>السيريال</th><th>الصنف</th><th>الحالة</th><th class="col-opt">فاتورة البيع</th><th class="col-opt">الضمان</th><th></th></tr></thead>
        <tbody>${r.rows.map(x => `<tr data-id="${esc(x.id)}">
          <td dir="ltr"><b>${esc(x.serial)}</b></td>
          <td>${esc(x.item_name)}</td>
          <td><span class="badge ${SERIAL_BADGE[x.status] || "badge-gray"}">${esc(SERIAL_STATUS[x.status] || x.status)}</span></td>
          <td class="col-opt" dir="ltr">${esc(x.invoice_no || "—")}</td>
          <td class="col-opt" dir="ltr">${x.warranty_end ? esc(x.warranty_end) : "—"}</td>
          <td><button class="icon-btn" data-info title="تفاصيل">${ic("eye", 14)}</button></td>
        </tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش سيريالات — اضغط «استلام سيريالات»</div></td></tr>`}</tbody>
      </table></div>`;
      out.querySelectorAll("[data-info]").forEach(b => b.onclick = async () => {
        const id = b.closest("tr").dataset.id;
        const row = r.rows.find(x => x.id === id);
        const s = await rpc("api_serial_search", { p_serial: row.serial });
        modal({ title: "تفاصيل السيريال", body: `<div class="grid2">
            <div><b>السيريال</b><div dir="ltr">${esc(row.serial)}</div></div>
            <div><b>الصنف</b><div>${esc(row.item_name)}</div></div>
            <div><b>الحالة</b><div>${esc(SERIAL_STATUS[row.status] || row.status)}</div></div>
            <div><b>فاتورة البيع</b><div dir="ltr">${esc((s && s.invoice_no) || "—")}</div></div>
            <div><b>تاريخ البيع</b><div dir="ltr">${esc((s && s.sale_date) || "—")}</div></div>
            <div><b>نهاية الضمان</b><div dir="ltr">${esc((s && s.warranty_end) || "—")}</div></div>
          </div>`, footer: `<button class="btn btn-ghost" data-close>إغلاق</button>` });
      });
    } catch (e) { out.innerHTML = `<div class="empty">تعذر التحميل: ${esc(e.message)}</div>`; }
  };
  mount.querySelector("#ser-run").onclick = draw;
  mount.querySelector("#ser-q").oninput = () => { clearTimeout(window.__serT); window.__serT = setTimeout(draw, 400); };
  mount.querySelector("#ser-status").onchange = draw;
  mount.querySelector("#ser-add").onclick = () => serialsReceive(draw);
  mount.querySelector("#ser-find").onclick = async () => {
    const s = prompt("امسح أو اكتب السيريال:");
    if (!s) return;
    const r = await rpc("api_serial_search", { p_serial: s });
    if (!r || !r.ok) { toast((r && r.message) || "مش موجود", "err"); return; }
    modal({ title: "نتيجة البحث", body: `<div class="grid2">
        <div><b>السيريال</b><div dir="ltr">${esc(r.serial)}</div></div>
        <div><b>الصنف</b><div>${esc(r.item_name)}</div></div>
        <div><b>الحالة</b><div>${esc(SERIAL_STATUS[r.status] || r.status)}</div></div>
        <div><b>الفاتورة</b><div dir="ltr">${esc(r.invoice_no || "—")}</div></div>
        <div><b>العميل</b><div>${esc(r.customer || "—")}</div></div>
        <div><b>نهاية الضمان</b><div dir="ltr">${esc(r.warranty_end || "—")}</div></div>
      </div>`, footer: `<button class="btn btn-ghost" data-close>إغلاق</button>` });
  };
  draw();
}

async function serialsReceive(after) {
  const items = cacheGet("items").filter(i => i.active !== false);
  const whs = cacheGet("warehouses");
  const m = modal({
    title: "استلام أرقام تسلسلية",
    wide: true,
    body: `<div class="grid3">
        <label class="field"><span>الصنف *</span><select id="sr-item">${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
        <label class="field"><span>المخزن</span><select id="sr-wh">${whs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("")}</select></label>
        <label class="field"><span>تكلفة الوحدة</span><input id="sr-cost" type="number" step="0.01" value="0"></label>
        <label class="field"><span>الضمان (شهور)</span><input id="sr-wm" type="number" value="0"></label>
      </div>
      <label class="field"><span>السيريالات (كل سيريال في سطر أو مفصولة بفاصلة)</span>
        <textarea id="sr-list" rows="6" dir="ltr" placeholder="356789012345678&#10;356789012345679"></textarea></label>
      <p class="muted" style="font-size:12px">السيريال المكرر في نفس المحل بيترفض تلقائيًا، والصنف بيتحول لمتتبع سيريالات.</p>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="sr-save">استلام</button>`
  });
  m.body.querySelector("#sr-save").onclick = async () => {
    const list = m.body.querySelector("#sr-list").value.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
    if (!list.length) { toast("اكتب سيريال واحد على الأقل", "err"); return; }
    try {
      const r = await rpc("api_serials_add", {
        p_item: m.body.querySelector("#sr-item").value,
        p_warehouse: m.body.querySelector("#sr-wh").value,
        p_serials: list,
        p_cost: Number(m.body.querySelector("#sr-cost").value || 0),
        p_warranty_months: Number(m.body.querySelector("#sr-wm").value || 0),
        p_purchase_id: null
      });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الاستلام", "err"); return; }
      m.close();
      const dup = (r.duplicates || []).length;
      toast(`اتضاف ${r.added} سيريال${dup ? ` — ${dup} مكرر اترفض` : ""} ✅`);
      after && after();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* اختيار سيريالات لسطر في الكاشير */
async function pickLineSerials(idx) {
  const line = CART.lines[idx];
  if (!line) return;
  const r = await rpc("api_serials_list", { p_item: line.item_id, p_status: "in_stock", p_q: null });
  const rows = (r && r.rows) || [];
  if (!rows.length) { toast("مفيش سيريالات متاحة للصنف ده — استلمها الأول", "warn"); return; }
  const need = Math.ceil(Number(line.qty || 0));
  const m = modal({
    title: `اختيار ${need} سيريال — ${line.name}`,
    wide: true,
    body: `<p class="muted">اختار ${need} سيريال بالظبط (مختار: <b id="ps-count">0</b>).</p>
      <div class="table-wrap" style="max-height:340px"><table><thead><tr><th></th><th>السيريال</th><th>الضمان</th></tr></thead>
      <tbody>${rows.map(x => `<tr><td><input type="checkbox" data-pick value="${esc(x.serial)}"></td>
        <td dir="ltr">${esc(x.serial)}</td><td dir="ltr">${esc(x.warranty_end || "—")}</td></tr>`).join("")}</tbody></table></div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="ps-ok">تأكيد</button>`
  });
  const count = () => m.body.querySelectorAll("[data-pick]:checked").length;
  m.body.querySelectorAll("[data-pick]").forEach(c => c.onchange = () => {
    m.body.querySelector("#ps-count").textContent = count();
    if (count() > need) { c.checked = false; m.body.querySelector("#ps-count").textContent = count(); toast(`المطلوب ${need} بس`, "warn"); }
  });
  m.body.querySelector("#ps-ok").onclick = () => {
    const picked = [...m.body.querySelectorAll("[data-pick]:checked")].map(c => c.value);
    if (picked.length !== need) { toast(`اختار ${need} سيريال`, "err"); return; }
    CART.lines[idx].serials = picked;
    m.close(); drawCart();
  };
}
