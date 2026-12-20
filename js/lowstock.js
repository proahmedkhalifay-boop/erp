/* lowstock.js — النواقص وقائمة طلب الشراء */
async function renderLowStock(mount) {
  mount.innerHTML = `
    <div class="panel"><div class="panel-head"><h3>${ic("alert")} النواقص</h3><span class="badge badge-amber" id="ls-count">—</span>
      <div class="spacer"></div><div class="toolbar">
        <button class="btn btn-ghost btn-sm" id="ls-print">طباعة الطلب</button>
        <button class="btn btn-ghost btn-sm" id="ls-excel">Excel</button>
        <button class="btn btn-primary btn-sm" id="ls-reload">تحديث</button>
      </div></div>
      <div class="panel-body" style="padding:16px">
        <div class="rep-head">
          <div class="rep-store" id="ls-store">${esc((S.session.store || {}).name || "")}</div>
          <div class="rep-title">قائمة طلب شراء</div>
          <div class="rep-meta" id="ls-meta"></div>
        </div>
        <div class="table-wrap" style="max-height:none"><table id="ls-table">
          <thead><tr><th>الصنف</th><th>المخزن</th><th>الكمية الحالية</th><th>حد الطلب</th><th>الناقص</th><th>الكمية المطلوبة</th><th></th></tr></thead>
          <tbody id="ls-rows"><tr><td colspan="6"><div class="empty">جارٍ التحميل…</div></td></tr></tbody></table></div>
      </div></div>`;

  let rows = [];
  const load = async () => {
    try {
      const r = await rpc("api_report_stock", { p_warehouse: null });
      const raw = (r && r.rows) || [];
      const byName = new Map();
      raw.forEach(x => {
        const key = x.name;
        const cur = byName.get(key) || { ...x, qty: 0, warehouse: "كل المخازن" };
        cur.qty = Number(cur.qty || 0) + Number(x.qty || 0);
        byName.set(key, cur);
      });
      const all = Array.from(byName.values());
      rows = all.filter(x => Number(x.below_min) === true || Number(x.qty) <= Number(x.min_qty || 0))
        .map(x => ({ ...x, short: Math.max(0, Number(x.min_qty || 0) - Number(x.qty || 0)),
          suggest: Math.max(Number(x.min_qty || 0) - Number(x.qty || 0), Number(x.min_qty || 0) || 1) }));
      mount.querySelector("#ls-count").textContent = rows.length + " صنف";
      mount.querySelector("#ls-meta").textContent = `المخزن: ${warehouseName() || "الكل"} · ${fmtDT(new Date().toISOString())}`;
      mount.querySelector("#ls-rows").innerHTML = rows.map((x, i) => `<tr>
          <td class="wrap">${esc(x.name)}</td><td>${esc(x.warehouse || "—")}</td>
          <td>${num(x.qty, 2)}</td><td>${num(x.min_qty, 2)}</td><td>${num(x.short, 2)}</td>
          <td><input type="number" step="1" min="0" value="${x.suggest}" data-ord="${i}" style="width:90px"></td>
          <td><button class="icon-btn" data-exclude="${i}" title="استبعاد من التنبيه">${ic("trash", 14)}</button></td></tr>`).join("")
        || `<tr><td colspan="6"><div class="empty">مفيش نواقص — كل الأصناف فوق حد الطلب 👌</div></td></tr>`;
      mount.querySelectorAll("[data-ord]").forEach(inp => inp.oninput = () => { rows[+inp.dataset.ord].suggest = Number(inp.value || 0); });
      mount.querySelectorAll("[data-exclude]").forEach(b => b.onclick = () => {
        const name = rows[+b.dataset.exclude].name;
        const item = cacheGet("items").find(i => i.name === name);
        if (!item) return;
        const ex = JSON.parse(localStorage.getItem("sm.lowExcluded") || "[]");
        if (!ex.includes(item.id)) ex.push(item.id);
        localStorage.setItem("sm.lowExcluded", JSON.stringify(ex));
        toast("تم استبعاد الصنف من التنبيه");
        if (typeof renderLowBell === "function") renderLowBell();
        load();
      });
    } catch (e) {
      mount.querySelector("#ls-rows").innerHTML = `<tr><td colspan="6"><div class="empty">${esc(errMsg(e, "محتاج نت لجلب النواقص"))}</div></td></tr>`;
    }
  };

  mount.querySelector("#ls-reload").onclick = load;
  mount.querySelector("#ls-print").onclick = () => printPage("doc");
  mount.querySelector("#ls-excel").onclick = () => {
    if (!rows.length) { toast("مفيش نواقص", "warn"); return; }
    const head = ["الصنف", "المخزن", "الكمية الحالية", "حد الطلب", "الناقص", "الكمية المطلوبة"].map(h => `<th>${esc(h)}</th>`).join("");
    const body = rows.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.warehouse || "")}</td><td>${x.qty}</td><td>${x.min_qty}</td><td>${x.short}</td><td>${x.suggest}</td></tr>`).join("");
    const html = `<html dir="rtl"><head><meta charset="utf-8"></head><body>
      <h3>${esc((S.session.store || {}).name || "")} — قائمة طلب شراء</h3><p>${esc(mount.querySelector("#ls-meta").textContent)}</p>
      <table border="1" dir="rtl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`;
    const blob = new Blob(["\ufeff" + html], { type: "application/vnd.ms-excel;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "purchase-request-" + today() + ".xls";
    document.body.appendChild(a); a.click(); a.remove();
    toast("تم تنزيل قائمة الطلب");
  };

  await load();
}
