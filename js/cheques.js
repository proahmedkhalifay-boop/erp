/* cheques.js — الشيكات: شيكات واردة (برسم التحصيل) وصادرة (مستحقة) */
const CHQ_STATUS = { hold: "معلّق", collected: "محصّل", returned: "مرتجع", cancelled: "ملغي" };

function renderCheques(mount) {
  let dir = "in", status = "";
  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>${ic("card")} الشيكات</h3><div class="spacer"></div>
        <button class="btn btn-ghost btn-sm" id="chq-in">+ شيك وارد (من عميل)</button>
        <button class="btn btn-primary btn-sm" id="chq-out">+ شيك صادر (لمورد)</button></div>
      <div class="panel-body" style="padding:14px">
        <div class="grid3" id="chq-cards"></div>
        <div class="toolbar" style="margin:12px 0">
          <select id="chq-dir" style="max-width:200px">
            <option value="in">شيكات واردة</option>
            <option value="out">شيكات صادرة</option></select>
          <select id="chq-status" style="max-width:200px">
            <option value="">كل الحالات</option>
            <option value="hold">معلّقة</option>
            <option value="collected">محصّلة</option>
            <option value="returned">مرتجعة</option>
            <option value="cancelled">ملغية</option></select>
          <button class="btn btn-ghost btn-sm" id="chq-run">تحديث</button>
        </div>
        <div class="table-box"><table>
          <thead><tr><th>رقم الشيك</th><th>البنك</th><th>الطرف</th><th>المبلغ</th><th>الاستحقاق</th><th>الحالة</th><th></th></tr></thead>
          <tbody id="chq-rows"><tr><td colspan="7"><div class="empty">جارٍ التحميل…</div></td></tr></tbody>
        </table></div>
      </div></div>`;

  const rowsEl = mount.querySelector("#chq-rows");
  const cardsEl = mount.querySelector("#chq-cards");

  const load = async () => {
    try {
      const r = await rpc("api_cheques_list", { p_direction: dir, p_status: status || null });
      const rows = (r && r.rows) || [];
      const s = (r && r.summary) || {};
      cardsEl.innerHTML = `
        <div class="card"><div class="stat"><span class="label">شيكات واردة معلّقة</span><span class="value">${money(s.in_hold || 0)}</span></div></div>
        <div class="card"><div class="stat"><span class="label">شيكات صادرة معلّقة</span><span class="value">${money(s.out_hold || 0)}</span></div></div>
        <div class="card"><div class="stat"><span class="label">تستحق خلال ٧ أيام / متأخرة</span>
          <span class="value">${num(s.due_soon || 0, 0)} / <b style="color:#B91C1C">${num(s.overdue || 0, 0)}</b></span></div></div>`;
      rowsEl.innerHTML = rows.map(x => {
        const late = x.status === "hold" && Number(x.days_left) < 0;
        const soon = x.status === "hold" && Number(x.days_left) >= 0 && Number(x.days_left) <= 7;
        return `<tr data-id="${esc(x.id)}">
          <td><b dir="ltr">${esc(x.cheque_no)}</b></td>
          <td>${esc(x.bank || "—")}</td>
          <td class="wrap">${esc(x.party_name || "—")}</td>
          <td><b>${money(x.amount)}</b></td>
          <td dir="ltr">${esc(x.due_date)} ${late ? `<span class="badge badge-red">متأخر</span>` : soon ? `<span class="badge badge-amber">قريب</span>` : ""}</td>
          <td><span class="badge ${x.status === "collected" ? "badge-green" : x.status === "returned" ? "badge-red" : x.status === "cancelled" ? "" : "badge-amber"}">${CHQ_STATUS[x.status] || x.status}</span></td>
          <td>${x.status === "hold" ? `
            <button class="btn btn-primary btn-sm" data-set="collected">تحصيل</button>
            <button class="btn btn-ghost btn-sm" data-set="returned">إرجاع</button>
            <button class="icon-btn" data-set="cancelled" title="إلغاء">✕</button>` : "—"}</td></tr>`;
      }).join("") || `<tr><td colspan="7"><div class="empty">مفيش شيكات</div></td></tr>`;

      rowsEl.querySelectorAll("[data-set]").forEach(b => b.onclick = async () => {
        const id = b.closest("tr").dataset.id;
        const to = b.dataset.set;
        const label = to === "collected" ? "تحصيل الشيك" : to === "returned" ? "إرجاع الشيك" : "إلغاء الشيك";
        if (!confirm(label + "؟ هيتم إنشاء قيد محاسبي تلقائي.")) return;
        try {
          const res = await rpc("api_cheque_status", { p_id: id, p_status: to, p_account: null });
          if (!res || !res.ok) throw new Error((res && res.message) || "تعذر التنفيذ");
          toast(label + " ✅");
          load();
        } catch (e) { toast(e.message, "err"); }
      });
    } catch (e) {
      rowsEl.innerHTML = `<tr><td colspan="7"><div class="empty">${esc(errMsg(e, "محتاج نت لعرض الشيكات"))}</div></td></tr>`;
    }
  };

  mount.querySelector("#chq-run").onclick = load;
  mount.querySelector("#chq-dir").onchange = e => { dir = e.target.value; load(); };
  mount.querySelector("#chq-status").onchange = e => { status = e.target.value; load(); };
  mount.querySelector("#chq-in").onclick = () => chequeForm("in", load);
  mount.querySelector("#chq-out").onclick = () => chequeForm("out", load);
  load();
}

function chequeForm(direction, afterDone) {
  const accs = (cacheGet("accounts") || []).filter(a => a.active !== false);
  const custs = cacheGet("customers") || [];
  const sups = cacheGet("suppliers") || [];
  const parties = direction === "in" ? custs : sups;
  const m = modal({
    title: direction === "in" ? "شيك وارد من عميل" : "شيك صادر لمورد",
    body: `<div class="grid2">
        <label class="field"><span>رقم الشيك *</span><input id="chq-no" dir="ltr" autocomplete="off"></label>
        <label class="field"><span>البنك</span><input id="chq-bank"></label>
        <label class="field"><span>${direction === "in" ? "العميل" : "المورد"}</span>
          <select id="chq-party"><option value="">— بدون —</option>
            ${parties.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label>
        <label class="field"><span>اسم الطرف (لو مش في القائمة)</span><input id="chq-name"></label>
        <label class="field"><span>المبلغ *</span><input id="chq-amount" type="number" step="0.01" placeholder="0.00"></label>
        <label class="field"><span>تاريخ الاستحقاق</span><input id="chq-due" type="date" lang="ar-EG" value="${today()}"></label>
        <label class="field"><span>${direction === "in" ? "يُحصّل في" : "يُصرف من"}</span>
          <select id="chq-acc">${accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
        <label class="field"><span>ملاحظات</span><input id="chq-notes"></label>
      </div>
      <p class="muted">${direction === "in"
        ? "الشيك بيتسجل «برسم التحصيل» ويظهر في المحاسبة على حساب شيكات برسم التحصيل، ولما تحصّله بيتحوّل للخزينة/البنك."
        : "الشيك الصادر بيتسجل كمستحق على المورد، ولما يصرف فعليًا بيتحوّل من شيكات صادرة للخزينة/البنك."}</p>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="chq-save">حفظ الشيك</button>`
  });
  m.foot.querySelector("#chq-save").onclick = async () => {
    const no = m.body.querySelector("#chq-no").value.trim();
    const amount = Number(m.body.querySelector("#chq-amount").value || 0);
    if (!no) { toast("رقم الشيك مطلوب", "err"); return; }
    if (!(amount > 0)) { toast("اكتب مبلغ صحيح", "err"); return; }
    const partyId = m.body.querySelector("#chq-party").value;
    const partyName = m.body.querySelector("#chq-name").value.trim()
      || (parties.find(p => p.id === partyId) || {}).name || "";
    try {
      const r = await rpc("api_cheque_save", { p: {
        direction, cheque_no: no, bank: m.body.querySelector("#chq-bank").value.trim(),
        party_type: direction === "in" ? "customer" : "supplier", party_id: partyId || null, party_name: partyName,
        amount, due_date: m.body.querySelector("#chq-due").value,
        account_id: m.body.querySelector("#chq-acc").value, notes: m.body.querySelector("#chq-notes").value.trim()
      } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر حفظ الشيك");
      m.close(); toast("اتسجل الشيك ✅");
      if (afterDone) afterDone();
    } catch (e) { toast(e.message, "err"); }
  };
}
