/* dues.js — المستحقات: أرصدة العملاء والموردين + كشف حساب + تحصيل */
async function renderDues(mount, tab) {
  const active = tab || "customer";
  mount.innerHTML = `<div class="panel"><div class="panel-head">
      <h3>${ic("wallet")} المستحقات والمتأخرات</h3><div class="spacer"></div>
      <div class="toolbar">
        <button class="btn ${active === "customer" ? "btn-primary" : "btn-ghost"} btn-sm" data-dtab="customer">على العملاء</button>
        <button class="btn ${active === "supplier" ? "btn-primary" : "btn-ghost"} btn-sm" data-dtab="supplier">للموردين</button>
      </div></div>
      <div class="panel-body" style="padding:16px"><div id="dues-out"><div class="empty">جارٍ التحميل…</div></div></div></div>`;
  mount.querySelectorAll("[data-dtab]").forEach(b => b.onclick = () => renderDues(mount, b.dataset.dtab));
  const out = mount.querySelector("#dues-out");
  let r = null;
  try { r = await rpc("api_dues_list", { p_type: active }); }
  catch (e) { qset(mount, "#dues-out", `<div class="empty">${esc(errMsg(e, "اختار محل الأول من شريط المحل فوق"))}</div>`); return; }
  if (!r || !r.ok) { out.innerHTML = `<div class="empty">${esc((r && r.message) || "تعذر التحميل")}</div>`; return; }
  const rows = (r.rows || []).filter(x => Number(x.due) > 0 || Number(x.total) > 0);
  const totalDue = rows.reduce((s, x) => s + Number(x.due), 0);
  out.innerHTML = `<div class="cards" style="margin-bottom:12px">
      <div class="card"><div class="stat"><span class="label">إجمالي المستحق ${active === "customer" ? "على العملاء" : "للموردين"}</span>
        <span class="value">${money(totalDue)}</span></div></div>
      <div class="card"><div class="stat"><span class="label">عدد الحسابات المدينة</span>
        <span class="value">${num(rows.filter(x => Number(x.due) > 0).length, 0)}</span></div></div>
    </div>
    <div class="table-wrap" style="max-height:none"><table>
      <thead><tr><th>${active === "customer" ? "العميل" : "المورد"}</th><th>إجمالي الفواتير</th><th>المدفوع</th><th>المتبقي</th><th>فواتير مفتوحة</th><th></th></tr></thead>
      <tbody>${rows.map(x => `<tr data-id="${esc(x.id)}">
        <td><b style="display:block">${esc(x.name)}</b>
          ${x.over_limit ? `<div style="margin:3px 0"><span class="badge badge-red" title="تعدّى حد الائتمان بـ ${money(x.over_by)}">عدّى الحد بـ ${money(x.over_by)}</span></div>` : ""}
          <div class="muted" style="font-size:11px">${esc(x.phone || "")}${Number(x.credit_limit) > 0 ? ` · حد الائتمان ${money(x.credit_limit)}` : ""}</div></td>
        <td>${money(x.total)}</td><td>${money(x.paid)}</td>
        <td><b style="color:${Number(x.due) > 0 ? "#B91C1C" : "inherit"}">${money(x.due)}</b></td>
        <td>${num(x.docs, 0)}</td>
        <td><button class="btn btn-ghost btn-sm" data-stmt>كشف حساب</button>
            ${Number(x.due) > 0 ? `<button class="btn btn-primary btn-sm" data-settle>${active === "customer" ? "تحصيل" : "سداد"}</button>` : ""}</td>
      </tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش حسابات</div></td></tr>`}</tbody>
    </table></div>`;
  out.querySelectorAll("[data-stmt]").forEach(b => b.onclick = () => {
    const id = b.closest("tr").dataset.id;
    partyStatement(active, id);
  });
  out.querySelectorAll("[data-settle]").forEach(b => b.onclick = () => {
    const tr = b.closest("tr");
    const row = rows.find(x => x.id === tr.dataset.id);
    const amt = prompt(`مبلغ ${active === "customer" ? "التحصيل" : "السداد"} من ${row.name} (المتبقي ${money(row.due)}):`, row.due);
    if (amt === null) return;
    rpc("api_settle_party", { p_party_type: active, p_party_id: row.id, p_amount: Number(amt || 0) })
      .then(res => {
        if (!res || !res.ok) { toast((res && res.message) || "تعذر التسجيل", "err"); return; }
        toast(`اتسجل ${res.voucher_no} — اتطبق ${money(res.applied)}${res.unapplied ? " والباقي " + money(res.unapplied) : ""}`);
        renderDues(mount, active);
      }).catch(e => toast(e.message, "err"));
  });
}

async function partyStatement(type, id) {
  const r = await rpc("api_party_statement", { p_type: type, p_id: id });
  if (!r || !r.ok) { toast((r && r.message) || "تعذر جلب الكشف", "err"); return; }
  modal({
    title: `كشف حساب — ${r.name}`,
    wide: true,
    body: `<div class="cards" style="margin-bottom:10px">
        <div class="card"><div class="stat"><span class="label">إجمالي الفواتير</span><span class="value">${money(r.total)}</span></div></div>
        <div class="card"><div class="stat"><span class="label">المدفوع</span><span class="value">${money(r.paid)}</span></div></div>
        <div class="card"><div class="stat"><span class="label">المتبقي</span><span class="value">${money(r.due)}</span></div></div>
      </div>
      <div class="table-wrap" style="max-height:none"><table>
        <thead><tr><th>التاريخ</th><th>المستند</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th></tr></thead>
        <tbody>${(r.rows || []).map(x => `<tr><td dir="ltr">${esc(String(x.date || "").slice(0, 10))}</td>
          <td dir="ltr">${esc(x.doc || "—")}</td><td>${money(x.total)}</td><td>${money(x.paid)}</td>
          <td><b>${money(x.due)}</b></td></tr>`).join("") || `<tr><td colspan="5"><div class="empty">مفيش حركات</div></td></tr>`}</tbody>
      </table></div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>
             <button class="btn btn-primary" id="stmt-wa">إرسال الكشف على واتساب</button>`
  });
  const waBtn = document.querySelector("#stmt-wa");
  if (waBtn) waBtn.onclick = () => waSendStatement(type, id);
}
