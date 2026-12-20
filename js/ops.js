/* ops.js — الجرد، الخزينة والمصروفات، الفترات، التقارير */
/* ================= الجرد ================= */
async function renderStocktake(mount) {
  mount.innerHTML = `<div class="panel"><div class="panel-head"><h3>${ic("chart")} الجرد</h3>
      <div class="spacer"></div><button class="btn btn-primary btn-sm" id="st-new">${ic("plus")} جرد جديد</button></div>
      <div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المخزن</th><th>الحالة</th><th>فرق القيمة</th><th></th></tr></thead>
        <tbody id="st-list"><tr><td colspan="5"><div class="empty">—</div></td></tr></tbody></table></div></div>
    <div id="st-body"></div>`;

  mount.querySelector("#st-new").onclick = () => openStocktakeNew(loadList);

  const loadList = async () => {
    try {
      const rows = await rest("stocktakes", { filters: "store_id=eq." + storeId(), order: "created_at.desc", limit: 15 });
      const whs = cacheGet("warehouses");
      mount.querySelector("#st-list").innerHTML = rows.map(r => {
        const w = whs.find(x => x.id === r.warehouse_id);
        return `<tr><td>${esc(r.take_date)}</td><td>${esc(w ? w.name : "—")}</td>
          <td>${r.status === "approved" ? '<span class="badge badge-green">معتمد</span>' : '<span class="badge badge-amber">مسودة</span>'}</td>
          <td>${money(r.diff_value || 0)}</td><td><button class="btn btn-ghost btn-sm" data-open="${esc(r.id)}">فتح</button></td></tr>`;
      }).join("") || `<tr><td colspan="5"><div class="empty">مفيش جرد لسه</div></td></tr>`;
      mount.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openStocktake(b.dataset.open, loadList));
    } catch (e) { mount.querySelector("#st-list").innerHTML = `<tr><td colspan="5"><div class="empty">${esc(errMsg(e,"محتاج نت"))}</div></td></tr>`; }
  };
  await loadList();
}

async function openStocktake(id, afterChange) {
  const body = document.getElementById("st-body");
  if (!body) return;
  try {
    const st = (await rest("stocktakes", { filters: "id=eq." + id }))[0];
    const lines = await rest("stocktake_items", { filters: "stocktake_id=eq." + id, limit: 500 });
    const items = cacheGet("items");
    const diffVal = lines.reduce((a, l) => a + Number(l.diff_value || 0), 0);
    body.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>جرد ${esc(st.take_date)}</h3>
        <span class="badge ${st.status === "approved" ? "badge-green" : "badge-amber"}">${st.status === "approved" ? "معتمد" : "مسودة"}</span>
        <div class="spacer"></div>
        <span class="pill">فرق القيمة: ${money(diffVal)}</span>
        ${st.status !== "approved" ? `<button class="btn btn-ghost btn-sm" id="st-save">حفظ</button>
        <button class="btn btn-primary btn-sm" id="st-approve">اعتماد</button>` : ""}
      </div>
      <div class="table-wrap" style="max-height:60vh"><table>
        <thead><tr><th>الصنف</th><th>دفتري</th><th>فعلي</th><th>الفرق</th><th>قيمة الفرق</th></tr></thead>
        <tbody>${lines.map(l => {
          const it = items.find(i => i.id === l.item_id);
          return `<tr data-id="${esc(l.id)}">
            <td class="wrap">${esc(it ? it.name : l.item_id.slice(0, 8))}</td>
            <td>${num(l.book_qty, 3)}</td>
            <td>${st.status === "approved" ? num(l.actual_qty, 3)
              : `<input type="number" step="0.001" value="${l.actual_qty}" data-act="${esc(l.id)}" style="width:90px">`}</td>
            <td>${num(l.diff_qty, 3)}</td><td>${money(l.diff_value)}</td></tr>`;
        }).join("")}</tbody></table></div></div>`;

    const collect = () => Array.from(body.querySelectorAll("[data-act]")).map(inp => ({ id: inp.dataset.act, actual_qty: Number(inp.value || 0) }));
    const saveBtn = body.querySelector("#st-save"), apprBtn = body.querySelector("#st-approve");
    if (saveBtn) saveBtn.onclick = async () => {
      const r = await rpc("api_stocktake_save", { p_id: id, p_lines: collect() });
      toast(r && r.ok ? "تم الحفظ ✅" : "تعذر الحفظ", r && r.ok ? "" : "err");
      openStocktake(id, afterChange);
      if (afterChange) afterChange();
    };
    if (apprBtn) apprBtn.onclick = async () => {
      if (!(await confirmBox("اعتماد الجرد؟ الكميات هتتظبط على الفعلي وتتسجل تسوية.", "اعتماد"))) return;
      await rpc("api_stocktake_save", { p_id: id, p_lines: collect() });
      const r = await rpc("api_stocktake_approve", { p_id: id });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الاعتماد", "err"); return; }
      toast("تم اعتماد الجرد ✅"); openStocktake(id, afterChange);
      if (afterChange) afterChange();
      refreshAll(["items", "item_stock"]);
    };
  } catch (e) { body.innerHTML = `<div class="alert alert-red">${esc(e.message)}</div>`; }
}

/* ================= الخزينة والمصروفات ================= */
async function renderCash(mount) {
  mount.innerHTML = `<div class="cards" id="cash-stats"></div>
    <div class="panel"><div class="panel-head"><h3>${ic("wallet")} الخزينة والمصروفات</h3>
      <div class="spacer"></div><button class="btn btn-primary btn-sm" id="cash-add">${ic("plus")} مصروف / إيداع</button></div>
      <div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>النوع</th><th>الحساب</th><th>المبلغ</th><th>البيان</th></tr></thead>
        <tbody id="cash-list"><tr><td colspan="5"><div class="empty">—</div></td></tr></tbody></table></div></div>
    <div class="panel"><div class="panel-head"><h3>تقفيل اليوم</h3><div class="spacer"></div>
      <button class="btn btn-ghost btn-sm" id="day-close">عرض تقفيل اليوم</button></div>
      <div id="day-box" style="padding:16px"><p class="muted">اضغط «عرض تقفيل اليوم» لجمع مبيعات ومرتجعات ومصروفات النهارده.</p></div></div>`;

  const drawStats = async () => {
    try {
      const r = await rpc("api_day_close", { p_day: today() });
      if (!r || !r.ok) return;
      mount.querySelector("#cash-stats").innerHTML = `
        <div class="card stat"><span class="label">مبيعات اليوم</span><span class="value">${money(r.sales_total)}</span><span class="hint">${r.invoices} فاتورة</span></div>
        <div class="card stat"><span class="label">داخل الخزينة</span><span class="value">${money(r.cash_in)}</span><span class="hint">تحصيل</span></div>
        <div class="card stat"><span class="label">خارج الخزينة</span><span class="value">${money(r.cash_out)}</span><span class="hint">مدفوعات ومصروفات</span></div>
        <div class="card stat"><span class="label">صافي الخزينة</span><span class="value">${money(r.cash_net)}</span><span class="hint">اليوم</span></div>`;
    } catch (e) { /* أوفلاين */ }
  };

  try {
    const rows = await rest("cash_movements", { filters: "store_id=eq." + storeId(), order: "move_date.desc", limit: 40 });
    mount.querySelector("#cash-list").innerHTML = rows.map(r => `<tr>
        <td>${esc(fmtDT(r.move_date))}</td>
        <td>${r.kind === "in" ? '<span class="badge badge-green">داخل</span>' : r.kind === "out" ? '<span class="badge badge-red">خارج</span>' : '<span class="badge badge-gray">تحويل</span>'}</td>
        <td>${r.account === "bank" ? "بنك" : "خزينة"}</td>
        <td><b>${money(r.amount)}</b></td><td class="wrap">${esc(r.note || "—")}</td></tr>`).join("")
      || `<tr><td colspan="5"><div class="empty">مفيش حركة</div></td></tr>`;
  } catch (e) { mount.querySelector("#cash-list").innerHTML = `<tr><td colspan="5"><div class="empty">${esc(errMsg(e,"محتاج نت"))}</div></td></tr>`; }

  mount.querySelector("#cash-add").onclick = () => {
    const m = modal({
      title: "حركة خزينة",
      body: `<div class="grid2">
          <label class="field"><span>النوع</span><select id="cm-kind"><option value="out">مصروف (خارج)</option><option value="in">إيداع (داخل)</option></select></label>
          <label class="field"><span>الحساب</span><select id="cm-account"><option value="cash">خزينة</option><option value="bank">بنك</option></select></label>
          <label class="field"><span>المبلغ</span><input id="cm-amount" type="number" step="0.01"></label>
          <label class="field"><span>البيان</span><input id="cm-note" placeholder="مصروف كهربا…"></label>
          <label class="field"><span>مركز التكلفة</span><select id="cm-cc">
            <option value="">بدون</option>
            ${(cacheGet("cost_centers") || []).filter(c => c.active !== false).map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}
          </select></label>
        </div>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="cm-save">حفظ</button>`
    });
    m.foot.querySelector("#cm-save").onclick = async () => {
      const amount = Number(m.body.querySelector("#cm-amount").value || 0);
      if (amount <= 0) { toast("اكتب مبلغ", "err"); return; }
      try {
        const r = await rpc("api_cash_move", { p: { kind: m.body.querySelector("#cm-kind").value, account: m.body.querySelector("#cm-account").value, amount, note: m.body.querySelector("#cm-note").value, cost_center_id: (m.body.querySelector("#cm-cc") || {}).value || null } });
        if (!r || !r.ok) { toast("تعذر الحفظ", "err"); return; }
        m.close(); toast("تم ✅"); route();
      } catch (e) { toast(e.message, "err"); }
    };
  };

  mount.querySelector("#day-close").onclick = async () => {
    const box = mount.querySelector("#day-box");
    try {
      const r = await rpc("api_day_close", { p_day: today() });
      box.innerHTML = `<div class="grid3">
          <div class="stat"><span class="label">فواتير</span><span class="value">${r.invoices}</span></div>
          <div class="stat"><span class="label">مبيعات</span><span class="value">${money(r.sales_total)}</span></div>
          <div class="stat"><span class="label">مرتجع بيع</span><span class="value">${money(r.sale_returns)}</span></div>
          <div class="stat"><span class="label">مشتريات مدفوعة</span><span class="value">${money(r.purchases_paid)}</span></div>
          <div class="stat"><span class="label">مصروفات</span><span class="value">${money(r.expenses)}</span></div>
          <div class="stat"><span class="label">صافي الخزينة</span><span class="value">${money(r.cash_net)}</span></div>
        </div>`;
    } catch (e) { box.innerHTML = `<div class="alert alert-red">${esc(e.message)}</div>`; }
  };

  drawStats();
}

/* ================= الفترات المالية ================= */
async function renderPeriods(mount) {
  mount.innerHTML = `<div class="panel"><div class="panel-head"><h3>${ic("card")} الفترات المالية</h3><div class="spacer"></div>
      <button class="btn btn-ghost btn-sm" id="per-year">تقفيل سنة</button></div>
      <div class="table-wrap"><table><thead><tr><th>الفترة</th><th>من</th><th>إلى</th><th>الحالة</th><th></th></tr></thead>
        <tbody id="per-list"><tr><td colspan="5"><div class="empty">—</div></td></tr></tbody></table></div></div>`;
  try {
    const rows = await rest("periods", { filters: "store_id=eq." + storeId(), order: "start_date.desc", limit: 24 });
    mount.querySelector("#per-list").innerHTML = rows.map(r => `<tr>
        <td>${esc(r.name)}</td><td>${esc(r.start_date)}</td><td>${esc(r.end_date)}</td>
        <td>${r.status === "open" ? '<span class="badge badge-green">مفتوحة</span>' : '<span class="badge badge-gray">مقفلة</span>'}</td>
        <td>${r.status === "open" ? `<button class="btn btn-ghost btn-sm" data-close="${esc(r.id)}">تقفيل</button>` : ""}</td></tr>`).join("")
      || `<tr><td colspan="5"><div class="empty">مفيش فترات</div></td></tr>`;
    mount.querySelectorAll("[data-close]").forEach(b => b.onclick = async () => {
      if (!(await confirmBox("تقفيل الفترة وفتح فترة جديدة؟", "تقفيل"))) return;
      const r = await rpc("api_period_close", { p_id: b.dataset.close });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر التقفيل", "err"); return; }
      toast("تم التقفيل وفتح فترة جديدة ✅"); renderPeriods(mount);
    });
  } catch (e) { mount.querySelector("#per-list").innerHTML = `<tr><td colspan="5"><div class="empty">${esc(errMsg(e,"محتاج نت"))}</div></td></tr>`; }

  const yBtn = mount.querySelector("#per-year");
  if (yBtn) yBtn.onclick = async () => {
    const year = prompt("تقفيل سنة — اكتب السنة (مثال 2026):", String(new Date().getFullYear()));
    if (!year) return;
    if (!(await confirmBox("تقفيل سنة " + year + "؟ الفترات المفتوحة في السنة دي هتتقفل ومش هينفع ترحّل عليها.", "تقفيل السنة"))) return;
    const r = await rpc("api_year_close", { p_year: Number(year) });
    if (!r || !r.ok) { toast((r && r.message) || "تعذر تقفيل السنة", "err"); return; }
    toast("اتقفلت سنة " + year + " — مبيعات " + money(r.sales) + " / مشتريات " + money(r.purchases) + " / فرق " + money(r.profit));
    renderPeriods(mount);
  };
}

/* ================= التقارير ================= */
async function renderReports(mount) {
  const range = screenCfg("reports").default_range || "month";
  const to = today();
  const from = range === "today" ? to
    : range === "week" ? new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ }).format(new Date(Date.now() - 6 * 864e5))
    : to.slice(0, 8) + "01";
  mount.innerHTML = `<div class="panel"><div class="panel-head">
      <h3>${ic("chart")} التقارير</h3><div class="spacer"></div>
      <label class="field" style="margin:0"><span>من</span><input id="rep-from" type="date" lang="ar-EG" value="${esc(from)}"></label>
      <label class="field" style="margin:0"><span>إلى</span><input id="rep-to" type="date" lang="ar-EG" value="${esc(to)}"></label>
      <button class="btn btn-primary btn-sm" id="rep-run">تشغيل</button></div>
      <div class="tabs" id="rep-tabs">
        <button class="tab active" data-t="sales">المبيعات</button>
        <button class="tab" data-t="top">الأكثر مبيعًا</button>
        <button class="tab" data-t="profit">الأرباح</button>
        <button class="tab" data-t="stock">المخزون</button>
        <button class="tab" data-t="moves">حركة صنف</button>
      </div>
      <div id="rep-body" style="padding:16px"></div></div>`;

  const body = mount.querySelector("#rep-body");
  let tab = "sales";
  mount.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
    tab = b.dataset.t;
    mount.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("active", x === b));
    run();
  });
  mount.querySelector("#rep-run").onclick = run;

  async function run() {
    const f = mount.querySelector("#rep-from").value, t2 = mount.querySelector("#rep-to").value;
    LS.set("sm.rep.from", f); LS.set("sm.rep.to", t2);
    body.innerHTML = `<div class="muted">جارٍ الحساب…</div>`;
    try {
      if (tab === "sales") {
        const r = await rpc("api_report_sales", { p_from: f, p_to: t2 });
        const rows = r.rows || [];
        const tot = rows.reduce((a, x) => a + Number(x.total || 0), 0);
        body.innerHTML = `<div class="cards"><div class="card stat"><span class="label">إجمالي المبيعات</span><span class="value">${money(tot)}</span></div>
          <div class="card stat"><span class="label">عدد الفواتير</span><span class="value">${rows.reduce((a, x) => a + Number(x.invoices || 0), 0)}</span></div></div>
          <table><thead><tr><th>اليوم</th><th>فواتير</th><th>إجمالي</th><th>كاش</th><th>فيزا</th><th>آجل</th></tr></thead><tbody>
          ${rows.map(x => `<tr><td>${esc(x.day)}</td><td>${x.invoices}</td><td><b>${money(x.total)}</b></td>
            <td>${money(x.cash)}</td><td>${money(x.card)}</td><td>${money(x.credit)}</td></tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش مبيعات في الفترة</div></td></tr>`}
          </tbody></table>`;
      } else if (tab === "top") {
        const r = await rpc("api_report_top", { p_from: f, p_to: t2, p_limit: 15 });
        body.innerHTML = `<table><thead><tr><th>الصنف</th><th>الكمية</th><th>الإيراد</th></tr></thead><tbody>
          ${(r.rows || []).map(x => `<tr><td class="wrap">${esc(x.name)}</td><td>${num(x.qty, 3)}</td><td><b>${money(x.revenue)}</b></td></tr>`).join("")
          || `<tr><td colspan="3"><div class="empty">مفيش بيانات</div></td></tr>`}</tbody></table>`;
      } else if (tab === "profit") {
        const r = await rpc("api_report_profit", { p_from: f, p_to: t2 });
        body.innerHTML = `<div class="cards">
            <div class="card stat"><span class="label">الإيراد</span><span class="value">${money(r.revenue)}</span></div>
            <div class="card stat"><span class="label">الربح (متوسط مرجح)</span><span class="value">${money(r.profit_avg)}</span></div>
            <div class="card stat"><span class="label">التكلفة (متوسط)</span><span class="value">${money(r.cost_avg)}</span></div>
            <div class="card stat"><span class="label">الربح بالتكلفة الحالية</span><span class="value">${money(r.profit_current)}</span></div>
          </div>
          <p class="muted">المقارنة بتفرق لو أسعار الشراء اتغيرت بعد البيع.</p>`;
      } else if (tab === "stock") {
        const r = await rpc("api_report_stock", { p_warehouse: S.warehouseId });
        const rows = r.rows || [];
        const val = rows.reduce((a, x) => a + Number(x.value || 0), 0);
        body.innerHTML = `<div class="cards"><div class="card stat"><span class="label">قيمة المخزون</span><span class="value">${money(val)}</span></div>
          <div class="card stat"><span class="label">أصناف تحت الحد الأدنى</span><span class="value">${rows.filter(x => x.below_min).length}</span></div></div>
          <table><thead><tr><th>الصنف</th><th>المخزن</th><th>الكمية</th><th>متوسط التكلفة</th><th>القيمة</th><th>حالة</th></tr></thead><tbody>
          ${rows.map(x => `<tr><td class="wrap">${esc(x.name)}</td><td>${esc(x.warehouse || "—")}</td><td>${num(x.qty, 3)}</td>
            <td>${money(x.avg_cost)}</td><td><b>${money(x.value)}</b></td>
            <td>${x.below_min ? '<span class="badge badge-red">تحت الحد</span>' : '<span class="badge badge-green">تمام</span>'}</td></tr>`).join("")
          || `<tr><td colspan="6"><div class="empty">مفيش بيانات</div></td></tr>`}</tbody></table>`;
      } else {
        const items = cacheGet("items");
        body.innerHTML = `<label class="field"><span>الصنف</span><select id="mv-item">
            ${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
          <div id="mv-body"></div>`;
        const sel = body.querySelector("#mv-item");
        const loadMoves = async () => {
          const r = await rpc("api_report_item_moves", { p_item: sel.value, p_from: f, p_to: t2 });
          body.querySelector("#mv-body").innerHTML = `<table><thead><tr><th>التاريخ</th><th>النوع</th><th>الكمية</th><th>المخزن</th></tr></thead><tbody>
            ${(r.rows || []).map(x => `<tr><td>${esc(fmtDT(x.moved_at))}</td>
              <td>${esc(x.kind)}</td><td>${num(x.qty, 3)}</td><td>${esc(x.warehouse || "—")}</td></tr>`).join("")
            || `<tr><td colspan="4"><div class="empty">مفيش حركة</div></td></tr>`}</tbody></table>`;
        };
        sel.onchange = loadMoves;
        loadMoves();
      }
    } catch (e) { body.innerHTML = `<div class="alert alert-red">${esc(e.message)}</div>`; }
  }
  run();
}

/* جرد جديد: كامل أو جزئي (أصناف/قسم/اللي ليه رصيد) */
function openStocktakeNew(after) {
  if (!S.warehouseId) { toast("اختر المخزن الأول", "err"); return; }
  const cats = cacheGet("categories") || [];
  const m = modal({
    title: "جرد جديد",
    body: `<label class="field"><span>نوع الجرد</span><select id="st-mode">
        <option value="all">جرد كامل (كل الأصناف)</option>
        <option value="stock">الأصناف اللي ليها رصيد بس</option>
        <option value="cat">قسم معين</option>
        <option value="pick">أصناف محددة</option>
      </select></label>
      <label class="field" id="st-cat-wrap" style="display:none"><span>القسم</span>
        <select id="st-cat">${cats.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label>
      <div id="st-pick-wrap" style="display:none">
        <label class="field"><span>دوّر على الصنف</span><input id="st-search" placeholder="اسم الصنف…"></label>
        <div id="st-pick-list" style="max-height:240px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:8px"></div>
      </div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-go>إنشاء الجرد</button>`
  });
  const mode = m.body.querySelector("#st-mode");
  const picked = new Set();
  const drawPicks = (term) => {
    const list = (cacheGet("items") || []).filter(i => i.active !== false)
      .filter(i => !term || i.name.includes(term)).slice(0, 80);
    m.body.querySelector("#st-pick-list").innerHTML = list.map(i =>
      `<label style="display:flex;gap:8px;align-items:center;padding:4px 2px;font-size:13px">
        <input type="checkbox" data-pick="${esc(i.id)}" ${picked.has(i.id) ? "checked" : ""}> ${esc(i.name)}</label>`).join("") || `<p class="muted">مفيش نتائج</p>`;
    m.body.querySelectorAll("[data-pick]").forEach(cb => cb.onchange = () => {
      if (cb.checked) picked.add(cb.dataset.pick); else picked.delete(cb.dataset.pick);
    });
  };
  mode.onchange = () => {
    m.body.querySelector("#st-cat-wrap").style.display = mode.value === "cat" ? "" : "none";
    m.body.querySelector("#st-pick-wrap").style.display = mode.value === "pick" ? "" : "none";
    if (mode.value === "pick") drawPicks("");
  };
  m.body.querySelector("#st-search").oninput = (e) => drawPicks(e.target.value.trim());
  m.foot.querySelector("[data-go]").onclick = async () => {
    try {
      let r;
      if (mode.value === "all") r = await rpc("api_stocktake_new", { p_warehouse: S.warehouseId });
      else if (mode.value === "stock") r = await rpc("api_stocktake_new_partial", { p_warehouse: S.warehouseId, p_only_stock: true });
      else if (mode.value === "cat") r = await rpc("api_stocktake_new_partial", { p_warehouse: S.warehouseId, p_category: m.body.querySelector("#st-cat").value });
      else {
        if (!picked.size) { toast("اختر صنف واحد على الأقل", "err"); return; }
        r = await rpc("api_stocktake_new_partial", { p_warehouse: S.warehouseId, p_item_ids: [...picked] });
      }
      if (!r || !r.ok) { toast((r && r.message) || "تعذر إنشاء الجرد", "err"); return; }
      m.close();
      toast("تم إنشاء جرد (" + (r.lines || 0) + " صنف) — اكتب الكميات الفعلية");
      if (after) await after();
      openStocktake(r.stocktake_id, after);
    } catch (e) { toast(e.message, "err"); }
  };
}
