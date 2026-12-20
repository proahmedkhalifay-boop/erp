/* alerts.js — إشعارات الاستحقاقات: عملاء متأخرين، موردين مستحقين، اعتمادات، باتشات */
async function renderAlerts(mount) {
  const days = Number(LS.get("sm.alertDays", 30));
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>${ic("alert")} إشعارات الاستحقاقات</h3><div class="spacer"></div>
        <label class="field" style="margin:0"><span>متأخر أكتر من (يوم)</span><input id="al-days" type="number" min="0" value="${days}" style="width:90px"></label>
        <button class="btn btn-ghost btn-sm" id="al-reload">تحديث</button></div>
      <div class="panel-body" style="padding:16px" id="al-box"><div class="muted">جارٍ التحميل…</div></div>
    </div>`;

  const load = async () => {
    const box = mount.querySelector("#al-box");
    if (!box) return;
    const d = Number(mount.querySelector("#al-days").value || 30);
    LS.set("sm.alertDays", d);
    box.innerHTML = `<div class="muted">جارٍ التحميل…</div>`;
    try {
      const r = await rpc("api_alerts", { p_days: d });
      if (!box.isConnected) return;
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الجلب");
      const sec = (title, rows, cols, money_keys, empty) => `<div class="panel" style="margin-bottom:14px">
          <div class="panel-head"><h3>${esc(title)}</h3><span class="badge badge-gray">${rows.length}</span></div>
          <div class="table-wrap"><table><thead><tr>${cols.map(c => `<th>${esc(c[0])}</th>`).join("")}</tr></thead>
          <tbody>${rows.length ? rows.map(x => `<tr>${cols.map(c => {
            const v = x[c[1]];
            return `<td>${money_keys.includes(c[1]) ? money(v) : esc(String(v == null ? "—" : v))}</td>`;
          }).join("")}</tr>`).join("") : `<tr><td colspan="${cols.length}"><div class="empty">${esc(empty)}</div></td></tr>`}</tbody></table></div>
        </div>`;
      box.innerHTML =
        `<div class="alert alert-amber">إجمالي المتأخر على العملاء: <b>${money(r.customers_total)}</b> — والمستحق للموردين: <b>${money(r.suppliers_total)}</b> — ومستندات بانتظار اعتماد: <b>${(r.approvals || []).length}</b></div>` +
        sec("عملاء متأخرين عن السداد", r.customers || [], [["العميل", "name"], ["تليفون", "phone"], ["المستحق", "due"], ["أقدم فاتورة (يوم)", "days"]], ["due"], "مفيش عملاء متأخرين 👌") +
        sec("موردين مستحق لهم", r.suppliers || [], [["المورد", "name"], ["تليفون", "phone"], ["المستحق", "due"], ["أقدم فاتورة (يوم)", "days"]], ["due"], "مفيش مستحقات للموردين") +
        sec("أوامر شراء بانتظار الاعتماد", r.approvals || [], [["رقم", "po_no"], ["التاريخ", "order_date"], ["المورد", "supplier"], ["الإجمالي", "total"]], ["total"], "مفيش أوامر شراء معلّقة") +
        sec("باتشات قرب انتهاء الصلاحية", r.expiring || [], [["الصنف", "name"], ["الباتش", "batch_no"], ["الانتهاء", "expiry_date"], ["الكمية", "qty"], ["باقي (يوم)", "days_left"]], [], "مفيش باتشات قرب الانتهاء");
    } catch (e) {
      if (box.isConnected) box.innerHTML = `<div class="alert alert-amber">محتاج نت لجلب الإشعارات (${esc(e.message)})</div>`;
    }
  };
  mount.querySelector("#al-reload").onclick = load;
  mount.querySelector("#al-days").onchange = load;
  load();
}

/* ملخص صغير للوحة التحكم */
async function alertSummary() {
  try {
    const r = await rpc("api_alerts", { p_days: Number(LS.get("sm.alertDays", 30)) });
    if (!r || !r.ok) return null;
    return { cust: (r.customers || []).length, sup: (r.suppliers || []).length, appr: (r.approvals || []).length, exp: (r.expiring || []).length, custTotal: r.customers_total, supTotal: r.suppliers_total };
  } catch (e) { return null; }
}
