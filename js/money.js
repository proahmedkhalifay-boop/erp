/* money.js — الحسابات (كاش/بنك) والسندات (قبض/صرف) */
const ACC_KIND = { cash: "كاش", bank: "بنك" };
const ACC_MODE = { cash: "نقدي", credit: "آجل" };

async function renderAccounts(mount) {
  const canManage = ["super_admin", "store_manager"].includes((S.session.user || {}).role);
  mount.innerHTML = `
    <div class="cards" id="acc-cards"></div>
    <div class="panel"><div class="panel-head"><h3>${ic("wallet")} السندات</h3><div class="spacer"></div>
      <div class="toolbar">
        ${canManage ? `<button class="btn btn-ghost btn-sm" id="acc-new">${ic("plus")} حساب جديد</button>` : ""}
        <button class="btn btn-ghost btn-sm" id="v-settle-cust">تحصيل من عميل</button>
        <button class="btn btn-ghost btn-sm" id="v-settle-sup">دفع لمورد</button>
        <button class="btn btn-primary btn-sm" id="v-receipt">سند قبض</button>
        <button class="btn btn-danger btn-sm" id="v-payment">سند صرف</button>
      </div></div>
      <div class="table-wrap"><table><thead><tr><th>رقم السند</th><th>النوع</th><th>الحساب</th><th>الجهة</th><th>المبلغ</th><th>الطريقة</th><th>التاريخ</th><th>ملاحظات</th></tr></thead>
        <tbody id="v-list"><tr><td colspan="8"><div class="empty">—</div></td></tr></tbody></table></div></div>`;

  let accounts = [];
  const drawCards = (rows) => {
    mount.querySelector("#acc-cards").innerHTML = rows.map(a => `<div class="card stat">
        <span class="label">${esc(a.name)}</span>
        <span class="value">${money(a.balance)}</span>
        <span class="hint">${ACC_KIND[a.kind] || a.kind} · ${ACC_MODE[a.mode] || a.mode}</span></div>`).join("")
      || `<div class="card stat"><span class="label">مفيش حسابات</span><span class="value">—</span></div>`;
  };

  const load = async () => {
    try {
      const r = await rpc("api_account_balances", {});
      if (r && r.ok) drawCards(r.rows || []);
      accounts = await rest("accounts", { filters: "store_id=eq." + storeId() + "&active=eq.true", order: "created_at.asc" });
      const vs = await rest("vouchers", { filters: "store_id=eq." + storeId(), order: "created_at.desc", limit: 30 });
      const custs = cacheGet("customers"), sups = cacheGet("suppliers");
      const accName = id => { const a = accounts.find(x => x.id === id); return a ? a.name : "—"; };
      mount.querySelector("#v-list").innerHTML = vs.map(v => {
        const party = v.party_type === "customer" ? (custs.find(c => c.id === v.party_id) || {}).name
          : v.party_type === "supplier" ? (sups.find(s => s.id === v.party_id) || {}).name : null;
        return `<tr>
          <td><b dir="ltr">${esc(v.voucher_no || "—")}</b></td>
          <td>${v.kind === "receipt" ? '<span class="badge badge-green">قبض</span>' : '<span class="badge badge-red">صرف</span>'}</td>
          <td>${esc(accName(v.account_id))}</td>
          <td class="wrap">${esc(party || v.party_name || "—")}</td>
          <td><b>${money(v.amount)}</b></td>
          <td>${ACC_MODE[v.mode] || v.mode}</td>
          <td>${esc(fmtDT(v.voucher_date))}</td>
          <td class="wrap">${esc(v.note || "—")}</td></tr>`;
      }).join("") || `<tr><td colspan="8"><div class="empty">مفيش سندات لسه</div></td></tr>`;
    } catch (e) {
      mount.querySelector("#v-list").innerHTML = `<tr><td colspan="8"><div class="empty">محتاج نت</div></td></tr>`;
    }
  };

  const openVoucher = (kind) => {
    const custs = cacheGet("customers"), sups = cacheGet("suppliers");
    const m = modal({
      title: kind === "receipt" ? "سند قبض (تحصيل)" : "سند صرف (دفع)",
      body: `<div class="grid2">
          <label class="field"><span>الحساب *</span><select data-k="account_id">
            ${accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)} — ${ACC_KIND[a.kind]}</option>`).join("")}</select></label>
          <label class="field"><span>المبلغ *</span><input data-k="amount" type="number" step="0.01" placeholder="0.00"></label>
          <label class="field"><span>الجهة</span><select data-k="party_type">
            <option value="other">بدون جهة</option><option value="customer">عميل</option><option value="supplier">مورد</option></select></label>
          <label class="field"><span>الطريقة</span><select data-k="mode">
            <option value="cash">نقدي</option><option value="credit">آجل</option></select></label>
          <label class="field" style="grid-column:1/-1"><span>العميل / المورد</span><select data-k="party_id">
            <option value="">— اختر —</option>
            ${custs.map(c => `<option value="${esc(c.id)}" data-pt="customer">${esc(c.name)}</option>`).join("")}
            ${sups.map(s => `<option value="${esc(s.id)}" data-pt="supplier">${esc(s.name)}</option>`).join("")}</select></label>
          <label class="field" style="grid-column:1/-1"><span>ملاحظات</span><input data-k="note"></label>
        </div>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ السند</button>`
    });
    m.body.querySelector('[data-k="party_id"]').onchange = (e) => {
      const opt = e.target.selectedOptions[0];
      const pt = opt ? opt.dataset.pt : "";
      if (pt) m.body.querySelector('[data-k="party_type"]').value = pt;
    };
    m.foot.querySelector("[data-save]").onclick = async () => {
      const g = k => { const el = m.body.querySelector(`[data-k="${k}"]`); return el ? el.value : ""; };
      if (Number(g("amount") || 0) <= 0) { toast("اكتب مبلغ أكبر من صفر", "err"); return; }
      try {
        const r = await rpc("api_post_voucher", {
          p: { kind, account_id: g("account_id"), amount: Number(g("amount")),
               party_type: g("party_type"), party_id: g("party_id") || null, mode: g("mode"), note: g("note") }
        });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر حفظ السند");
        m.close(); toast("تم حفظ السند " + r.voucher_no + " ✅");
        await load();
      } catch (e) { toast(e.message, "err"); }
    };
  };

  const settle = (partyType) => {
    const list = partyType === "customer" ? cacheGet("customers") : cacheGet("suppliers");
    const md = modal({
      title: partyType === "customer" ? "تحصيل من عميل" : "دفع لمورد",
      body: `<label class="field"><span>${partyType === "customer" ? "العميل" : "المورد"}</span>
          <select id="st-party">${list.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("")}</select></label>
        <div class="grid2">
          <label class="field"><span>المبلغ</span><input id="st-amount" type="number" step="0.01" value="0"></label>
          <label class="field"><span>الحساب</span><select id="st-acc">${accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
        </div>
        <label class="field"><span>ملاحظات</span><input id="st-note"></label>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ</button>`
    });
    md.foot.querySelector("[data-save]").onclick = async () => {
      const amount = Number(md.body.querySelector("#st-amount").value || 0);
      if (amount <= 0) { toast("اكتب مبلغ أكبر من صفر", "err"); return; }
      try {
        const r = await rpc("api_settle_party", { p_party_type: partyType, p_party_id: md.body.querySelector("#st-party").value,
          p_amount: amount, p_account_id: md.body.querySelector("#st-acc").value, p_mode: "cash", p_note: md.body.querySelector("#st-note").value });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
        md.close();
        toast(`تم ${partyType === "customer" ? "التحصيل" : "الدفع"} ${money(r.applied)} — سند ${r.voucher_no}` + (r.unapplied > 0 ? ` (متبقي غير موزع ${money(r.unapplied)})` : ""));
        await load();
      } catch (e) { toast(e.message, "err"); }
    };
  };
  mount.querySelector("#v-settle-cust").onclick = () => settle("customer");
  mount.querySelector("#v-settle-sup").onclick = () => settle("supplier");
  mount.querySelector("#v-receipt").onclick = () => openVoucher("receipt");
  mount.querySelector("#v-payment").onclick = () => openVoucher("payment");
  const newBtn = mount.querySelector("#acc-new");
  if (newBtn) newBtn.onclick = () => {
    const m = modal({
      title: "حساب جديد",
      body: `<div class="grid2">
          <label class="field"><span>اسم الحساب *</span><input data-k="name" placeholder="بنك مصر — جاري"></label>
          <label class="field"><span>النوع</span><select data-k="kind"><option value="cash">كاش</option><option value="bank">بنك</option></select></label>
          <label class="field"><span>الطريقة</span><select data-k="mode"><option value="cash">نقدي</option><option value="credit">آجل</option></select></label>
          <label class="field"><span>رصيد افتتاحي</span><input data-k="opening_balance" type="number" step="0.01" value="0"></label>
        </div>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ</button>`
    });
    m.foot.querySelector("[data-save]").onclick = async () => {
      const g = k => m.body.querySelector(`[data-k="${k}"]`).value;
      if (!g("name").trim()) { toast("اسم الحساب مطلوب", "err"); return; }
      try {
        const r = await rpc("api_account_save", { p: { name: g("name"), kind: g("kind"), mode: g("mode"), opening_balance: Number(g("opening_balance") || 0) } });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
        m.close(); toast("تم إضافة الحساب ✅"); await load();
      } catch (e) { toast(e.message, "err"); }
    };
  };

  await load();
}
