/* audit.js — سجل التعديلات (مع سجل تغيير الأسعار) */
const AUDIT_ACTIONS = { INSERT: "إضافة", UPDATE: "تعديل", DELETE: "حذف" };
const AUDIT_TABLES = { items: "أصناف", sales: "فواتير بيع", purchases: "فواتير شراء", returns: "مرتجعات",
  vouchers: "سندات", app_users: "مستخدمين", transfers: "تحويلات", purchase_orders: "أوامر شراء",
  store_settings: "إعدادات", customers: "عملاء", suppliers: "موردين" };

async function renderAudit(mount) {
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>سجل التعديلات</h3><div class="spacer"></div>
        <select id="au-table" style="width:auto"><option value="">كل الجداول</option>
          ${Object.entries(AUDIT_TABLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
        <select id="au-act" style="width:auto"><option value="">كل العمليات</option>
          ${Object.entries(AUDIT_ACTIONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
      </div>
      <div class="panel-body" style="padding:16px">
        <p class="muted">كل إضافة/تعديل/حذف على المستندات والأصناف والمستخدمين والإعدادات بتتسجل بمين عملها وامتى، مع القيمة قبل وبعد.</p>
        <div id="au-body"><p class="muted">بيدوّر…</p></div>
      </div></div>`;
  const run = async () => {
    const tbl = mount.querySelector("#au-table").value;
    const act = mount.querySelector("#au-act").value;
    const box = mount.querySelector("#au-body");
    let filters = "store_id=eq." + storeId();
    if (tbl) filters += "&table_name=eq." + tbl;
    if (act) filters += "&action=eq." + act;
    try {
      const rows = await rest("audit_log", { filters, order: "at.desc", limit: 200 });
      const users = cacheGet("app_users") || [];
      box.innerHTML = rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>الجدول</th><th>التفاصيل</th></tr></thead>
          <tbody>${rows.map(r => {
            const u = users.find(x => x.id === r.user_id);
            let detail = "";
            if (r.table_name === "items" && r.action === "UPDATE" && r.before && r.after) {
              const diffs = [];
              ["sale_price", "purchase_price", "name", "active", "min_qty"].forEach(k => {
                if (String(r.before[k]) !== String(r.after[k])) diffs.push(`${k}: ${r.before[k]} → ${r.after[k]}`);
              });
              detail = diffs.join(" · ");
            } else if (r.after && r.after.total != null) {
              detail = "إجمالي " + money(r.after.total) + (r.after.invoice_no ? " — " + r.after.invoice_no : "");
            } else if (r.after && r.after.full_name) {
              detail = r.after.full_name;
            }
            return `<tr>
              <td class="muted">${esc(new Date(r.at).toLocaleString("en-GB"))}</td>
              <td>${esc(u ? u.full_name : "—")}</td>
              <td>${AUDIT_ACTIONS[r.action] || r.action}</td>
              <td>${AUDIT_TABLES[r.table_name] || r.table_name}</td>
              <td class="wrap" dir="auto">${esc(detail || "—")}</td></tr>`;
          }).join("")}</tbody></table></div>`
        : `<div class="empty">مفيش سجلات في الفلتر ده</div>`;
    } catch (e) {
      box.innerHTML = `<div class="alert alert-amber">${esc(errMsg(e, "محتاج نت لعرض السجل"))}</div>`;
    }
  };
  mount.querySelector("#au-table").onchange = run;
  mount.querySelector("#au-act").onchange = run;
  run();
}
