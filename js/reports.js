/* reports.js — مركز التقارير: أقسام + صفحة تفاصيل لكل تقرير مع طباعة/Excel/PDF */
const REPORT_DEFS = [
  { key: "sales", section: "المبيعات", title: "تقرير المبيعات", desc: "المبيعات يوم بيوم: عدد الفواتير، كاش، فيزا، آجل", range: true,
    run: async (f, t) => {
      const r = await rpc("api_report_sales", { p_from: f, p_to: t });
      return { cols: [["اليوم", "day"], ["فواتير", "invoices"], ["الإجمالي", "total"], ["كاش", "cash"], ["فيزا", "card"], ["آجل", "credit"]],
        rows: (r && r.rows) || [], money: ["total", "cash", "card", "credit"] };
    } },
  { key: "top", section: "المبيعات", title: "الأكثر مبيعًا", desc: "أعلى الأصناف إيرادًا في الفترة", range: true,
    run: async (f, t) => {
      const r = await rpc("api_report_top", { p_from: f, p_to: t, p_limit: 50 });
      return { cols: [["الصنف", "name"], ["الكمية", "qty"], ["الإيراد", "revenue"]], rows: (r && r.rows) || [], money: ["revenue"] };
    } },
  { key: "return-sales", section: "المبيعات", title: "مرتجعات البيع", desc: "المرتجعات اللي رجعت من العملاء", range: true,
    run: async (f, t) => {
      const rows = await rest("returns", { filters: "store_id=eq." + storeId() + "&kind=eq.sale&return_date=gte." + f + "&return_date=lte." + t + "T23:59:59", order: "return_date.desc", limit: 500 });
      return { cols: [["التاريخ", "return_date", "dt"], ["رقم", "return_no"], ["الإجمالي", "total"], ["السبب", "reason"]], rows, money: ["total"] };
    } },
  { key: "price-changes", section: "المبيعات", title: "تغييرات الأسعار", desc: "مين غيّر سعر إيه في الكاشير — قبل وبعد", range: true,
    run: async (f, t) => {
      const r = await rpc("api_price_changes", { p_from: f, p_to: t });
      return { cols: [["الوقت", "at", "dt"], ["الصنف", "item"], ["الوحدة", "unit"], ["السعر قبل", "old_price"], ["السعر بعد", "new_price"], ["الكمية", "qty"], ["المستخدم", "user"], ["الفاتورة", "invoice"]],
        rows: (r && r.rows) || [], money: ["old_price", "new_price"] };
    } },
  { key: "purchases", section: "المشتريات", title: "تقرير المشتريات", desc: "فواتير الشراء والمتبقي على الموردين", range: true,
    run: async (f, t) => {
      const rows = await rest("purchases", { filters: "store_id=eq." + storeId() + "&purchase_date=gte." + f + "&purchase_date=lte." + t + "T23:59:59", order: "purchase_date.desc", limit: 500 });
      return { cols: [["التاريخ", "purchase_date", "dt"], ["رقم", "invoice_no"], ["الإجمالي", "total"], ["المدفوع", "paid"], ["المتبقي", "due"]], rows, money: ["total", "paid", "due"] };
    } },
  { key: "return-purchases", section: "المشتريات", title: "مرتجعات الشراء", desc: "المرتجعات اللي رجعت للموردين", range: true,
    run: async (f, t) => {
      const rows = await rest("returns", { filters: "store_id=eq." + storeId() + "&kind=eq.purchase&return_date=gte." + f + "&return_date=lte." + t + "T23:59:59", order: "return_date.desc", limit: 500 });
      return { cols: [["التاريخ", "return_date", "dt"], ["رقم", "return_no"], ["الإجمالي", "total"], ["السبب", "reason"]], rows, money: ["total"] };
    } },
  { key: "stock", section: "المخزون", title: "أرصدة المخزون", desc: "كمية وقيمة كل صنف والنواقص", range: false,
    run: async () => {
      const r = await rpc("api_report_stock", { p_warehouse: S.warehouseId });
      return { cols: [["الصنف", "name"], ["المخزن", "warehouse"], ["الكمية", "qty"], ["متوسط التكلفة", "avg_cost"], ["القيمة", "value"], ["حد الطلب", "min_qty"]],
        rows: (r && r.rows) || [], money: ["avg_cost", "value"] };
    } },
  { key: "moves", section: "المخزون", title: "حركة صنف", desc: "كل حركة داخلة وخارجة لصنف معين", range: true, needsItem: true,
    run: async (f, t, itemId) => {
      if (!itemId) return { cols: [], rows: [], note: "اختر صنف الأول" };
      const r = await rpc("api_report_item_moves", { p_item: itemId, p_from: f, p_to: t });
      return { cols: [["التاريخ", "moved_at", "dt"], ["النوع", "kind"], ["الكمية", "qty"], ["التكلفة", "unit_cost"], ["المخزن", "warehouse"], ["ملاحظات", "note"]],
        rows: (r && r.rows) || [], money: ["unit_cost"] };
    } },
  { key: "cash", section: "الخزينة والحسابات", title: "حركة الخزينة", desc: "داخل وخارج الخزينة في الفترة", range: true,
    run: async (f, t) => {
      const rows = await rest("cash_movements", { filters: "store_id=eq." + storeId() + "&move_date=gte." + f + "&move_date=lte." + t + "T23:59:59", order: "move_date.desc", limit: 500 });
      const totalIn = rows.filter(r => r.kind === "in").reduce((a, r) => a + Number(r.amount), 0);
      const totalOut = rows.filter(r => r.kind === "out").reduce((a, r) => a + Number(r.amount), 0);
      return { cols: [["التاريخ", "move_date", "dt"], ["النوع", "kind_txt"], ["الحساب", "account_txt"], ["المبلغ", "amount"], ["البيان", "note"]],
        rows: rows.map(r => ({ ...r, kind_txt: r.kind === "in" ? "داخل" : "خارج", account_txt: r.account === "bank" ? "بنك" : "خزينة" })),
        money: ["amount"], summary: [["داخل", totalIn], ["خارج", totalOut], ["الصافي", totalIn - totalOut]] };
    } },
  { key: "cashflow", section: "الخزينة والحسابات", title: "قائمة التدفقات النقدية", desc: "داخل وخارج الخزينة مقسّم تشغيل/استثمار/تمويل مع رصيد أول وآخر الفترة", range: true,
    run: async (f, t) => {
      const r = await rpc("api_report_cash_flow", { p_from: f, p_to: t });
      if (!r || !r.ok) return { cols: [], rows: [], note: (r && r.message) || "محتاج نت" };
      return {
        cols: [["النشاط", "activity_label"], ["البند", "label"], ["داخل", "inflow"], ["خارج", "outflow"], ["الصافي", "net"]],
        rows: r.rows || [], money: ["inflow", "outflow", "net"],
        summary: [["رصيد أول الفترة", r.opening], ["إجمالي الداخل", r.inflow], ["إجمالي الخارج", r.outflow],
                  ["صافي الحركة", r.net], ["رصيد آخر الفترة", r.closing]]
      };
    } },
  { key: "expenses-cc", section: "الخزينة والحسابات", title: "المصروفات بمركز التكلفة", desc: "إجمالي المصروفات لكل مركز تكلفة في الفترة", range: true,
    run: async (f, t) => {
      const r = await rpc("api_report_expenses_cc", { p_from: f, p_to: t });
      if (!r || !r.ok) return { cols: [], rows: [], note: (r && r.message) || "محتاج نت" };
      return { cols: [["مركز التكلفة", "name"], ["عدد الحركات", "count"], ["الإجمالي", "amount"]],
        rows: r.rows || [], money: ["amount"], summary: [["إجمالي المصروفات", r.total]] };
    } },
  { key: "accounts", section: "الخزينة والحسابات", title: "أرصدة الحسابات", desc: "رصيد كل حساب كاش/بنك", range: false,
    run: async () => {
      const r = await rpc("api_account_balances", {});
      return { cols: [["الحساب", "name"], ["النوع", "kind"], ["الطريقة", "mode"], ["الرصيد", "balance"]], rows: (r && r.rows) || [], money: ["balance"] };
    } },
  { key: "vouchers", section: "الخزينة والحسابات", title: "السندات", desc: "سندات القبض والصرف", range: true,
    run: async (f, t) => {
      const rows = await rest("vouchers", { filters: "store_id=eq." + storeId() + "&voucher_date=gte." + f + "&voucher_date=lte." + t + "T23:59:59", order: "voucher_date.desc", limit: 500 });
      return { cols: [["التاريخ", "voucher_date", "dt"], ["رقم", "voucher_no"], ["النوع", "kind_txt"], ["المبلغ", "amount"], ["الطريقة", "mode"], ["ملاحظات", "note"]],
        rows: rows.map(r => ({ ...r, kind_txt: r.kind === "receipt" ? "قبض" : "صرف" })), money: ["amount"] };
    } },
  { key: "profit", section: "الأرباح", title: "تقرير الأرباح", desc: "الربح بالمتوسط المرجح ومقارنته بالتكلفة الحالية", range: true,
    run: async (f, t) => {
      const r = await rpc("api_report_profit", { p_from: f, p_to: t });
      if (!r || !r.ok) return { cols: [], rows: [] };
      return { cols: [["البند", "label"], ["القيمة", "value"]], money: ["value"], rows: [
        { label: "الإيراد", value: r.revenue },
        { label: "التكلفة (متوسط مرجح)", value: r.cost_avg },
        { label: "الربح (متوسط مرجح)", value: r.profit_avg },
        { label: "التكلفة (السعر الحالي)", value: r.cost_current },
        { label: "الربح (السعر الحالي)", value: r.profit_current }
      ] };
    } },
  { key: "income", section: "الأرباح", title: "قائمة الدخل (أرباح وخسائر)", desc: "الإيراد والتكلفة والمصروفات وصافي الربح في الفترة", range: true,
    run: async (f, t) => {
      const r = await rpc("api_report_income", { p_from: f, p_to: t });
      if (!r || !r.ok) return { cols: [], rows: [], note: (r && r.message) || "محتاج نت" };
      const rows = [
        { label: "إجمالي المبيعات", value: r.sales },
        { label: "− مرتجعات البيع", value: -Number(r.returns || 0) },
        { label: "= صافي الإيراد", value: r.net_revenue },
        { label: "− تكلفة المبيعات (متوسط مرجح)", value: -Number(r.cogs || 0) },
        { label: "= مجمل الربح", value: r.gross_profit }
      ];
      (r.expenses_by || []).forEach(x => rows.push({ label: "− مصروف: " + x.label, value: -Number(x.amount || 0) }));
      rows.push({ label: "إجمالي المصروفات التشغيلية", value: -Number(r.expenses || 0) });
      rows.push({ label: "= صافي الربح", value: r.net_profit });
      rows.push({ label: "هامش الربح الإجمالي", value: num(r.gross_margin_pct, 2) + "%" });
      rows.push({ label: "هامش الربح الصافي", value: num(r.net_margin_pct, 2) + "%" });
      return { cols: [["البند", "label"], ["القيمة", "value"]], rows, money: ["value"] };
    } },
  { key: "dead", section: "المخزون", title: "أصناف راكدة / بطيئة الحركة", desc: "أصناف مخزونها موجود ومباعتش من تاريخ «من» — مرتبة بقيمة المخزون", range: true,
    run: async (f, t) => {
      const days = Math.max(1, Math.round((new Date(today() + "T00:00:00") - new Date(f + "T00:00:00")) / 86400000));
      const r = await rpc("api_report_dead_stock", { p_days: days });
      if (!r || !r.ok) return { cols: [], rows: [], note: (r && r.message) || "محتاج نت" };
      const rows = (r.rows || []).map(x => ({ ...x, last_txt: x.last_sale || "مباعش خالص" }));
      return { cols: [["الصنف", "name"], ["آخر بيع", "last_txt"], ["الكمية الحالية", "qty"], ["قيمة المخزون", "stock_value"], ["مبيع في الفترة", "sold_in_period"], ["حد الطلب", "min_qty"]],
        rows, money: ["stock_value"],
        note: "مفيش أصناف راكدة في الفترة دي — كل المخزون اتحرك." };
    } },
  { key: "aging", section: "الخزينة والحسابات", title: "أعمار الديون — عملاء", desc: "مديونية العملاء موزعة على فترات التأخر", range: false,
    run: async () => {
      const r = await rpc("api_report_aging", { p_kind: "customers" });
      return { cols: [["العميل", "name"], ["٠-٣٠", "d0_30"], ["٣١-٦٠", "d31_60"], ["٦١-٩٠", "d61_90"], ["أكتر من ٩٠", "d90"], ["الإجمالي", "total"]],
        rows: (r && r.rows) || [], money: ["d0_30", "d31_60", "d61_90", "d90", "total"] };
    } },
  { key: "aging-sup", section: "الخزينة والحسابات", title: "أعمار الديون — موردين", desc: "المستحق للموردين موزع على فترات", range: false,
    run: async () => {
      const r = await rpc("api_report_aging", { p_kind: "suppliers" });
      return { cols: [["المورد", "name"], ["٠-٣٠", "d0_30"], ["٣١-٦٠", "d31_60"], ["٦١-٩٠", "d61_90"], ["أكتر من ٩٠", "d90"], ["الإجمالي", "total"]],
        rows: (r && r.rows) || [], money: ["d0_30", "d31_60", "d61_90", "d90", "total"] };
    } },
  { key: "tax", section: "الخزينة والحسابات", title: "تقرير الضريبة", desc: "ضريبة المبيعات يوم بيوم مع الإجمالي", range: true,
    run: async (f, t) => {
      const r = await rpc("api_report_tax", { p_from: f, p_to: t });
      const rows = (r && r.rows) || [];
      return { cols: [["اليوم", "day", "dt"], ["فواتير", "invoices"], ["الإجمالي", "total"], ["الضريبة", "tax"]],
        rows, money: ["total", "tax"],
        summary: r && r.summary ? [["إجمالي المبيعات", r.summary.total], ["إجمالي الضريبة", r.summary.tax]] : null };
    } },
  { key: "shifts", section: "المبيعات", title: "تقرير الورديات", desc: "ورديات الكاشير: العهدة، المتوقع، المعدود، والفرق", range: true,
    run: async (f, t) => {
      const rows = await rest("shifts", { filters: "store_id=eq." + storeId() + "&opened_at=gte." + f + "&opened_at=lte." + t + "T23:59:59", order: "opened_at.desc", limit: 500 });
      const users = cacheGet("app_users");
      const list = rows.map(r => ({ ...r,
        user_name: (users.find(u => u.id === r.user_id) || {}).full_name || "—",
        status_txt: r.status === "open" ? "مفتوحة" : "مقفولة" }));
      const diffSum = list.reduce((a, r) => a + Number(r.difference || 0), 0);
      return { cols: [["الفتح", "opened_at", "dt"], ["الكاشير", "user_name"], ["عهدة", "opening_float"], ["المتوقع", "expected_cash"], ["المعدود", "counted_cash"], ["الفرق", "difference"], ["الحالة", "status_txt"]],
        rows: list, money: ["opening_float", "expected_cash", "counted_cash", "difference"],
        summary: [["عدد الورديات", list.length], ["صافي الفروق", diffSum]] };
    } },
  { key: "cashier-perf", section: "المبيعات", title: "أداء الكاشير", desc: "مبيعات كل كاشير: عدد الفواتير، الإجمالي، الخصومات، متوسط الفاتورة", range: true,
    run: async (f, t) => {
      const rows = await rest("sales", { filters: "store_id=eq." + storeId() + "&sale_date=gte." + f + "&sale_date=lte." + t + "T23:59:59&status=eq.posted", limit: 2000 });
      const users = cacheGet("app_users");
      const by = {};
      rows.forEach(r => {
        const k = r.user_id || "?";
        by[k] = by[k] || { user_name: (users.find(u => u.id === k) || {}).full_name || "—", invoices: 0, total: 0, discount: 0 };
        by[k].invoices += 1;
        by[k].total += Number(r.total || 0);
        by[k].discount += Number(r.discount || 0);
      });
      const out = Object.values(by).map(x => ({ ...x, avg: x.invoices ? Math.round((x.total / x.invoices) * 100) / 100 : 0 }));
      return { cols: [["الكاشير", "user_name"], ["فواتير", "invoices"], ["الإجمالي", "total"], ["الخصومات", "discount"], ["متوسط الفاتورة", "avg"]],
        rows: out, money: ["total", "discount", "avg"] };
    } },
];

const SECTION_ORDER = ["المبيعات", "المشتريات", "المخزون", "الخزينة والحسابات", "الأرباح"];

function repRange() {
  const range = screenCfg("reports").default_range || "month";
  const to = today();
  const from = range === "today" ? to
    : range === "week" ? new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ }).format(new Date(Date.now() - 6 * 864e5))
    : to.slice(0, 8) + "01";
  return { from, to };
}

function renderReportsHub(mount) {
  mount.innerHTML = SECTION_ORDER.map(sec => {
    const defs = REPORT_DEFS.filter(d => d.section === sec);
    return `<div class="panel"><div class="panel-head"><h3>${ic("chart")} ${esc(sec)}</h3><span class="badge badge-gray">${defs.length}</span></div>
      <div class="panel-body" style="padding:14px"><div class="grid3">
        ${defs.map(d => `<button class="btn btn-ghost" data-rep="${esc(d.key)}" style="flex-direction:column;align-items:flex-start;gap:4px;padding:14px;text-align:start">
          <b>${esc(d.title)}</b><span class="muted" style="font-size:12px;font-weight:400">${esc(d.desc)}</span></button>`).join("")}
      </div></div></div>`;
  }).join("");
  mount.querySelectorAll("[data-rep]").forEach(b => b.onclick = () => { location.hash = "#/reports/" + b.dataset.rep; });
}

async function renderReportDetail(mount, key) {
  const def = REPORT_DEFS.find(d => d.key === key);
  if (!def) { mount.innerHTML = `<div class="alert alert-red">تقرير غير معروف</div>`; return; }
  const r0 = repRange();
  const store = (S.session.store || {});
  mount.innerHTML = `
    <div class="panel no-print"><div class="panel-head">
      <button class="btn btn-ghost btn-sm" id="rep-back">→ كل التقارير</button>
      <div class="spacer"></div>
      <div class="toolbar">
        ${def.range ? `<label class="field" style="margin:0"><span>من</span><input id="rep-from" type="date" lang="ar-EG" value="${r0.from}"></label>
        <label class="field" style="margin:0"><span>إلى</span><input id="rep-to" type="date" lang="ar-EG" value="${r0.to}"></label>` : ""}
        ${def.needsItem ? `<select id="rep-item" style="min-width:200px">${cacheGet("items").map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select>` : ""}
        <button class="btn btn-primary btn-sm" id="rep-run">تشغيل</button>
        ${def.range ? `<button class="btn btn-ghost btn-sm" id="rep-compare">مقارنة بالفترة السابقة</button>` : ""}
        <button class="btn btn-ghost btn-sm" id="rep-print">طباعة</button>
        <button class="btn btn-ghost btn-sm" id="rep-excel">Excel</button>
        <button class="btn btn-ghost btn-sm" id="rep-pdf">PDF</button>
      </div></div></div>
    <div class="panel"><div class="panel-body" style="padding:18px">
      <div class="rep-head">
        <div class="rep-store">${esc(store.name || "المحل")}</div>
        <div class="rep-title">${esc(def.title)}</div>
        <div class="rep-meta" id="rep-meta"></div>
      </div>
      <div id="rep-summary"></div>
      <div id="rep-chart"></div>
      <div class="table-wrap" style="max-height:none"><table id="rep-table"></table></div>
    </div></div>`;

  const tableEl = mount.querySelector("#rep-table");
  let current = { cols: [], rows: [], money: [] };

  const draw = () => {
    if (!current.rows || !current.rows.length) {
      tableEl.innerHTML = `<tbody><tr><td><div class="empty">${esc(current.note || "مفيش بيانات في الفترة دي")}</div></td></tr></tbody>`;
      mount.querySelector("#rep-summary").innerHTML = "";
      return;
    }
    tableEl.innerHTML = `<thead><tr>${current.cols.map(c => `<th>${esc(c[0])}</th>`).join("")}</tr></thead>
      <tbody>${current.rows.map(r => `<tr>${current.cols.map(c => {
        const v = r[c[1]];
        const val = c[2] === "dt" ? fmtDT(v)
          : (current.money.includes(c[1]) && typeof v !== "string" ? money(v) : esc(String(v == null ? "—" : v)));
        return `<td>${val}</td>`;
      }).join("")}</tr>`).join("")}</tbody>`;
    mount.querySelector("#rep-summary").innerHTML = (current.summary || []).map(([l, v]) =>
      `<div class="card stat" style="margin-bottom:10px"><span class="label">${esc(l)}</span><span class="value">${money(v)}</span></div>`).join("");
    drawRepChart();
  };

  /* رسم بياني بسيط لأول عمود مبلغ */
  const drawRepChart = () => {
    const host = mount.querySelector("#rep-chart");
    if (!host) return;
    const moneyCol = (current.cols || []).map(c => c[1]).find(k => (current.money || []).includes(k));
    if (!moneyCol || !current.rows || !current.rows.length) { host.innerHTML = ""; return; }
    const labelCol = (current.cols || []).find(c => c[2] === "dt" || c[1] === "day" || c[1] === "name") || (current.cols || [])[0];
    const data = current.rows.slice(0, 40).map(r => ({
      label: String(r[labelCol[1]] == null ? "" : r[labelCol[1]]).slice(0, 12),
      value: Number(r[moneyCol] || 0)
    }));
    const max = Math.max(1, ...data.map(d => Math.abs(d.value)));
    const w = Math.max(320, data.length * 34), h = 150, bw = Math.min(26, (w - 20) / data.length - 6);
    const bars = data.map((d, i) => {
      const bh = Math.round((Math.abs(d.value) / max) * (h - 40));
      const x = 10 + i * ((w - 20) / data.length) + (((w - 20) / data.length) - bw) / 2;
      const y = h - 22 - bh;
      return `<g><rect x="${x.toFixed(1)}" y="${y}" width="${bw.toFixed(1)}" height="${bh}" rx="3" fill="#0F766E" opacity="0.85"></rect>
        <title>${esc(d.label)}: ${esc(money(d.value))}</title>
        <text x="${(x + bw / 2).toFixed(1)}" y="${h - 8}" font-size="9" text-anchor="middle" fill="#5B6B65">${esc(d.label)}</text></g>`;
    }).join("");
    host.innerHTML = `<div class="panel" style="margin-top:12px"><div class="panel-head"><h3>${ic("chart")} ${esc(labelCol[0])} مقابل ${esc((current.cols.find(c => c[1] === moneyCol) || ["القيمة"])[0])}</h3></div>
      <div class="panel-body" style="padding:10px;overflow:auto"><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bars}</svg></div></div>`;
  };

  const meta = () => {
    const f = mount.querySelector("#rep-from"), t = mount.querySelector("#rep-to");
    const sl = (v) => (v && v.length === 10 ? v.slice(8, 10) + "/" + v.slice(5, 7) + "/" + v.slice(0, 4) : v);
    const period = f && t ? `الفترة: ${sl(f.value)} → ${sl(t.value)}` : `تاريخ: ${sl(today())}`;
    mount.querySelector("#rep-meta").textContent = `${period} · طُبع في ${fmtDT(new Date().toISOString())}`;
  };

  const run = async () => {
    const f = (mount.querySelector("#rep-from") || {}).value || repRange().from;
    const t = (mount.querySelector("#rep-to") || {}).value || repRange().to;
    const item = (mount.querySelector("#rep-item") || {}).value || null;
    tableEl.innerHTML = `<tbody><tr><td><div class="empty">جارٍ الحساب…</div></td></tr></tbody>`;
    try { current = await def.run(f, t, item); } catch (e) { current = { cols: [], rows: [], note: errMsg(e, "محتاج نت لجلب التقرير") }; }
    draw(); meta();
  };

  const fileBase = () => `report-${def.key}-${((mount.querySelector("#rep-from") || {}).value || repRange().from)}`;
  mount.querySelector("#rep-back").onclick = () => { location.hash = "#/reports"; };
  const runBtn = mount.querySelector("#rep-run"); if (runBtn) runBtn.onclick = run;
  const cmpBtn = mount.querySelector("#rep-compare");
  if (cmpBtn) cmpBtn.onclick = async () => {
    const f = (mount.querySelector("#rep-from") || {}).value || repRange().from;
    const t = (mount.querySelector("#rep-to") || {}).value || repRange().to;
    const d1 = new Date(f + "T00:00:00"), d2 = new Date(t + "T00:00:00");
    const days = Math.max(1, Math.round((d2 - d1) / 86400000) + 1);
    const prevTo = new Date(d1.getTime() - 86400000);
    const prevFrom = new Date(prevTo.getTime() - (days - 1) * 86400000);
    const iso = d => new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    const moneyCol = (current.cols || []).map(c => c[1]).find(k => (current.money || []).includes(k));
    if (!moneyCol) { toast("التقرير ده مفيهوش عمود مبلغ للمقارنة", "warn"); return; }
    const sumOf = (res) => (res.rows || []).reduce((a, r) => a + Number(r[moneyCol] || 0), 0);
    try {
      const prev = await def.run(iso(prevFrom), iso(prevTo), (mount.querySelector("#rep-item") || {}).value || null);
      const cur = sumOf(current), old = sumOf(prev);
      const diff = cur - old;
      const pct = old ? (diff / Math.abs(old)) * 100 : (cur ? 100 : 0);
      const box = mount.querySelector("#rep-summary");
      box.insertAdjacentHTML("afterbegin", `<div class="alert ${diff >= 0 ? "alert-green" : "alert-red"}" style="grid-column:1/-1">
        مقارنة بالفترة السابقة (${iso(prevFrom)} → ${iso(prevTo)}): كان <b>${money(old)}</b> — دلوقتي <b>${money(cur)}</b> —
        الفرق <b>${money(diff)}</b> (${pct >= 0 ? "+" : ""}${num(pct, 1)}%)</div>`);
    } catch (e) { toast(e.message || "تعذر المقارنة", "err"); }
  };
  mount.querySelector("#rep-print").onclick = () => printPage("doc");
  mount.querySelector("#rep-pdf").onclick = () => printPage("doc");
  mount.querySelector("#rep-excel").onclick = () => {
    if (!current.rows || !current.rows.length) { toast("مفيش بيانات للتصدير", "warn"); return; }
    const head = current.cols.map(c => `<th>${esc(c[0])}</th>`).join("");
    const body = current.rows.map(r => `<tr>${current.cols.map(c => {
      const v = r[c[1]];
      return `<td>${c[2] === "dt" ? esc(fmtDT(v)) : esc(String(v == null ? "" : v))}</td>`;
    }).join("")}</tr>`).join("");
    const html = `<html dir="rtl"><head><meta charset="utf-8"></head><body>
      <h3>${esc((S.session.store || {}).name || "")} — ${esc(def.title)}</h3>
      <p>${esc(mount.querySelector("#rep-meta").textContent)}</p>
      <table border="1" dir="rtl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`;
    const blob = new Blob(["\ufeff" + html], { type: "application/vnd.ms-excel;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileBase() + ".xls";
    document.body.appendChild(a); a.click(); a.remove();
    toast("تم تنزيل ملف Excel");
  };

  await run();
}
