/* expenses.js — سجل المصروفات (فلترة بالوردية والتاريخ) */

const EXPS = { from: "", to: "", shift: "" };

function renderExpenses(mount) {
  const me = (S.session && S.session.user) || {};
  const isCashier = me.role === "cashier";
  const shifts = (cacheGet("shifts") || []).slice().sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at))).slice(0, 30);
  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>${ic("wallet")} سجل المصروفات</h3><div class="spacer"></div>
        <button class="btn btn-primary btn-sm" id="ex-new">+ مصروف</button></div>
      <div class="panel-body" style="padding:14px 16px">
        <div class="grid3">
          <label class="field"><span>من تاريخ</span><input id="ex-from" type="date" lang="ar-EG" value="${esc(EXPS.from || "")}"></label>
          <label class="field"><span>إلى تاريخ</span><input id="ex-to" type="date" lang="ar-EG" value="${esc(EXPS.to || "")}"></label>
          <label class="field"><span>الوردية</span>
            <select id="ex-shift"><option value="">كل الورديات</option>
              ${shifts.map(s => `<option value="${esc(s.id)}" ${EXPS.shift === s.id ? "selected" : ""}>${esc(fmtDT(s.opened_at))} — ${esc((() => { const u = (cacheGet("app_users") || []).find(x => x.id === s.user_id); return (u && u.full_name) || "كاشير"; })())}</option>`).join("")}
            </select></label>
        </div>
        <div id="ex-sum" class="muted" style="margin:10px 0"></div>
        <div class="table-wrap"><table>
          <thead><tr><th>التاريخ</th><th>السبب</th><th>المبلغ</th><th>الدفع من</th><th>المستخدم</th><th>ملاحظات</th></tr></thead>
          <tbody id="ex-rows"><tr><td colspan="6"><div class="empty">جارٍ التحميل…</div></td></tr></tbody></table></div>
        ${isCashier ? `<div class="alert alert-green" style="margin-top:10px">بتشوف مصروفاتك أنت بس — المدير بيشوف كل مصروفات المحل.</div>` : ""}
      </div>
    </div>`;
  const rowsEl = mount.querySelector("#ex-rows");
  const sumEl = mount.querySelector("#ex-sum");
  const methodLabel = (m) => ({ drawer: "درج", safe: "خزنة", card: "فيزا/تحويل" })[m] || m;

  const load = async () => {
    const p = {};
    if (EXPS.from) p.p_from = EXPS.from;
    if (EXPS.to) p.p_to = EXPS.to;
    if (EXPS.shift) p.p_shift = EXPS.shift;
    rowsEl.innerHTML = `<tr><td colspan="6"><div class="empty">جارٍ التحميل…</div></td></tr>`;
    try {
      const r = await rpc("api_expense_list", p);
      if (!r || !r.ok) { rowsEl.innerHTML = `<tr><td colspan="6"><div class="empty">${esc((r && r.message) || "تعذر جلب المصروفات")}</div></td></tr>`; return; }
      const rows = r.rows || [];
      const total = rows.reduce((a, x) => a + Number(x.amount || 0), 0);
      const byMethod = { drawer: 0, safe: 0, card: 0 };
      rows.forEach(x => { byMethod[x.method] = (byMethod[x.method] || 0) + Number(x.amount || 0); });
      sumEl.innerHTML = `<b>${rows.length}</b> مصروف · إجمالي <b>${money(total)}</b> · درج ${money(byMethod.drawer)} · خزنة ${money(byMethod.safe)} · فيزا ${money(byMethod.card)}`;
      rowsEl.innerHTML = rows.length ? rows.map(x => `<tr>
          <td>${esc(fmtDT(x.date))}</td>
          <td class="wrap">${esc(x.reason)}${x.category ? ` <span class="muted">(${esc(x.category)})</span>` : ""}</td>
          <td><b>${money(x.amount)}</b></td>
          <td>${esc(methodLabel(x.method))}</td>
          <td>${esc(x.user || "—")}</td>
          <td class="wrap muted">${esc(x.note || "—")}</td></tr>`).join("")
        : `<tr><td colspan="6"><div class="empty">مفيش مصروفات في الفترة دي</div></td></tr>`;
    } catch (e) { rowsEl.innerHTML = `<tr><td colspan="6"><div class="empty">${esc(errMsg(e, "محتاج نت لعرض المصروفات"))}</div></td></tr>`; }
  };

  mount.querySelector("#ex-from").onchange = (e) => { EXPS.from = e.target.value; load(); };
  mount.querySelector("#ex-to").onchange = (e) => { EXPS.to = e.target.value; load(); };
  mount.querySelector("#ex-shift").onchange = (e) => { EXPS.shift = e.target.value; load(); };
  mount.querySelector("#ex-new").onclick = () => {
    if (typeof openExpenseDialog === "function") openExpenseDialog();
    else location.hash = "#/pos";
  };
  load();
}
