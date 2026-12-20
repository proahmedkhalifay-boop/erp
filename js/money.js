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
      const custs = cacheGet("customers"), sups = cacheGet("suppliers"), emps = cacheGet("employees") || [];
      const accName = id => { const a = accounts.find(x => x.id === id); return a ? a.name : "—"; };
      mount.querySelector("#v-list").innerHTML = vs.map(v => {
        const party = v.party_type === "customer" ? (custs.find(c => c.id === v.party_id) || {}).name
          : v.party_type === "supplier" ? (sups.find(s => s.id === v.party_id) || {}).name : null;
        return `<tr>
          <td><button class="btn btn-ghost btn-sm" data-pv="${esc(v.id)}" title="طباعة السند">${ic("printer", 13)} <b dir="ltr">${esc(v.voucher_no || "—")}</b></button></td>
          <td>${v.kind === "receipt" ? '<span class="badge badge-green">قبض</span>' : '<span class="badge badge-red">صرف</span>'}</td>
          <td>${esc(accName(v.account_id))}</td>
          <td class="wrap">${esc(party || v.party_name || "—")}</td>
          <td><b>${money(v.amount)}</b></td>
          <td>${ACC_MODE[v.mode] || v.mode}</td>
          <td>${esc(fmtDT(v.voucher_date))}</td>
          <td class="wrap">${esc(v.note || "—")}</td></tr>`;
      }).join("") || `<tr><td colspan="8"><div class="empty">مفيش سندات لسه</div></td></tr>`;
      mount.querySelectorAll("[data-pv]").forEach(b => b.onclick = () => printVoucherDoc(b.dataset.pv));
    } catch (e) {
      mount.querySelector("#v-list").innerHTML = `<tr><td colspan="8"><div class="empty">${esc(errMsg(e, "محتاج نت"))}</div></td></tr>`;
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
            <option value="other">بدون جهة</option><option value="customer">عميل</option><option value="supplier">مورد</option><option value="employee">موظف (سلفة)</option></select></label>
          <label class="field"><span>الطريقة</span><select data-k="mode">
            <option value="cash">نقدي</option><option value="credit">آجل</option></select></label>
          <label class="field" style="grid-column:1/-1"><span>العميل / المورد / الموظف</span><select data-k="party_id">
            <option value="">— اختر —</option>
            ${custs.map(c => `<option value="${esc(c.id)}" data-pt="customer">${esc(c.name)}</option>`).join("")}
            ${sups.map(s => `<option value="${esc(s.id)}" data-pt="supplier">${esc(s.name)}</option>`).join("")}
            ${emps.map(e => `<option value="${esc(e.id)}" data-pt="employee">${esc(e.name)}</option>`).join("")}</select></label>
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

/* مصروفات متكررة */
async function renderRecurring(mount) {
  const accs = (cacheGet("accounts") || []).filter(a => a.active !== false);
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>المصروفات المتكررة</h3><div class="spacer"></div>
        <button class="btn btn-ghost btn-sm" id="rc-run">تسجيل المستحق الآن</button>
        <button class="btn btn-primary btn-sm" id="rc-add">+ مصروف متكرر</button></div>
      <div class="panel-body" style="padding:16px">
        <p class="muted">إيجار/كهربا/مرتبات: بيتسجل تلقائيًا كحركة صرف في الخزينة أول مرة تفتح فيها النظام في الشهر بعد يوم الاستحقاق.</p>
        <div id="rc-body"><p class="muted">بيدوّر…</p></div>
      </div></div>`;
  const load = async () => {
    try {
      const rows = await rest("recurring_expenses", { filters: "store_id=eq." + storeId(), order: "created_at.desc", limit: 100 });
      const box = mount.querySelector("#rc-body");
      box.innerHTML = rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th>الاسم</th><th>المبلغ</th><th>الخزينة</th><th>يوم الشهر</th><th>آخر تسجيل</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${rows.map(r => `<tr data-id="${esc(r.id)}">
            <td>${esc(r.name)}</td><td>${money(r.amount)}</td>
            <td>${esc((accs.find(a => a.id === r.account_id) || {}).name || "—")}</td>
            <td>${num(r.day_of_month, 0)}</td><td>${esc(r.last_generated || "—")}</td>
            <td>${r.active !== false ? '<span class="badge badge-green">مفعّل</span>' : '<span class="badge badge-gray">موقوف</span>'}</td>
            <td><button class="icon-btn" data-toggle>${r.active !== false ? "⏸️" : "▶️"}</button>
                <button class="icon-btn" data-del>🗑️</button></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty">مفيش مصروفات متكررة</div>`;
      box.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => {
        const tr = b.closest("tr");
        const row = rows.find(r => r.id === tr.dataset.id);
        await rest("recurring_expenses", { method: "PATCH", filters: "id=eq." + row.id, body: { active: !(row.active !== false) } });
        load();
      });
      box.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
        if (!confirm("حذف المصروف المتكرر؟")) return;
        await rest("recurring_expenses", { method: "DELETE", filters: "id=eq." + b.closest("tr").dataset.id });
        load();
      });
    } catch (e) { mount.querySelector("#rc-body").innerHTML = `<div class="alert alert-amber">${esc(errMsg(e,"محتاج نت"))}</div>`; }
  };
  mount.querySelector("#rc-add").onclick = () => {
    const m = modal({
      title: "مصروف متكرر",
      body: `<label class="field"><span>الاسم</span><input id="rc-name" placeholder="إيجار المحل"></label>
        <div class="grid3">
          <label class="field"><span>المبلغ</span><input id="rc-amount" type="number" step="0.01" value="0"></label>
          <label class="field"><span>الخزينة</span><select id="rc-acc">${accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
          <label class="field"><span>يوم الشهر</span><input id="rc-day" type="number" min="1" max="28" value="1"></label>
        </div>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-go>حفظ</button>`
    });
    m.foot.querySelector("[data-go]").onclick = async () => {
      const name = m.body.querySelector("#rc-name").value.trim();
      if (!name) { toast("اكتب الاسم", "err"); return; }
      await rest("recurring_expenses", { method: "POST", body: {
        store_id: storeId(), name, amount: Number(m.body.querySelector("#rc-amount").value || 0),
        account_id: m.body.querySelector("#rc-acc").value || null,
        day_of_month: Number(m.body.querySelector("#rc-day").value || 1), active: true
      }, prefer: "return=representation" });
      m.close(); toast("اتضاف ✅"); load();
    };
  };
  mount.querySelector("#rc-run").onclick = async () => {
    try {
      const r = await rpc("api_recurring_run", {});
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التسجيل");
      toast(r.created ? "اتسجل " + r.created + " مصروف ✅" : "مفيش مصروفات مستحقة", r.created ? "ok" : "warn");
      load();
    } catch (e) { toast(e.message, "err"); }
  };
  load();
}

/* تسوية بنكية */
async function renderBankRecon(mount) {
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>تسوية بنكية</h3><div class="spacer"></div>
        <span class="muted">قارن كشف البنك بحركات الخزينة البنكية وعلّم المتطابق</span></div>
      <div class="panel-body" style="padding:16px">
        <div class="grid3">
          <label class="field"><span>من تاريخ</span><input id="br-from" type="date" lang="ar-EG" value="${monthStart}"></label>
          <label class="field"><span>إلى تاريخ</span><input id="br-to" type="date" lang="ar-EG" value="${today}"></label>
          <label class="field"><span>رصيد كشف البنك (اختياري)</span><input id="br-stmt" type="number" step="0.01" placeholder="0.00"></label>
        </div>
        <div id="br-sum" class="grid3" style="margin:10px 0"></div>
        <div id="br-body"><p class="muted">بيدوّر…</p></div>
      </div></div>`;
  const load = async () => {
    const from = mount.querySelector("#br-from").value, to = mount.querySelector("#br-to").value;
    const box = mount.querySelector("#br-body");
    try {
      const rows = await rest("cash_movements", {
        filters: "store_id=eq." + storeId() + "&account=eq.bank&move_date=gte." + from + "&move_date=lte." + to + "T23:59:59",
        order: "move_date.desc", limit: 500 });
      const totalIn = rows.filter(r => r.kind === "in").reduce((a, r) => a + Number(r.amount), 0);
      const totalOut = rows.filter(r => r.kind === "out").reduce((a, r) => a + Number(r.amount), 0);
      const net = Math.round((totalIn - totalOut) * 100) / 100;
      const unmatched = rows.filter(r => !r.reconciled_at).reduce((a, r) => a + (r.kind === "in" ? Number(r.amount) : -Number(r.amount)), 0);
      mount.querySelector("#br-sum").innerHTML = `
        <div class="panel"><div class="panel-body"><div class="muted">داخل بنك</div><b>${money(totalIn)}</b></div></div>
        <div class="panel"><div class="panel-body"><div class="muted">خارج بنك</div><b>${money(totalOut)}</b></div></div>
        <div class="panel"><div class="panel-body"><div class="muted">صافي غير مطابق</div><b>${money(unmatched)}</b></div></div>`;
      box.innerHTML = rows.length ? `<div class="table-wrap"><table>
          <thead><tr><th><input type="checkbox" id="br-all"></th><th>التاريخ</th><th>البيان</th><th>داخل</th><th>خارج</th><th>الحالة</th></tr></thead>
          <tbody>${rows.map(r => `<tr data-id="${esc(r.id)}" data-amt="${r.kind === "in" ? r.amount : -r.amount}">
            <td>${r.reconciled_at ? "" : `<input type="checkbox" data-pick value="${esc(r.id)}">`}</td>
            <td>${esc(String(r.move_date).slice(0, 10))}</td>
            <td class="wrap">${esc(r.note || "—")}</td>
            <td>${r.kind === "in" ? money(r.amount) : ""}</td>
            <td>${r.kind === "out" ? money(r.amount) : ""}</td>
            <td>${r.reconciled_at ? '<span class="badge badge-green">متطابق</span>' : '<span class="badge badge-amber">غير مطابق</span>'}</td></tr>`).join("")}</tbody></table></div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" id="br-mark">تعليم المحدد كمتطابق</button>
          <button class="btn btn-ghost" id="br-diff">مقارنة بكشف البنك</button>
        </div>`
        : `<div class="empty">مفيش حركات بنكية في الفترة دي</div>`;
      const all = box.querySelector("#br-all");
      if (all) all.onchange = () => box.querySelectorAll("[data-pick]").forEach(c => c.checked = all.checked);
      const mark = box.querySelector("#br-mark");
      if (mark) mark.onclick = async () => {
        const ids = [...box.querySelectorAll("[data-pick]")].filter(c => c.checked).map(c => c.value);
        if (!ids.length) { toast("اختار حركة واحدة على الأقل", "err"); return; }
        try {
          const r = await rpc("api_bank_reconcile", { p_ids: ids });
          if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التعليم");
          toast("اتعلم " + r.matched + " حركة ✅");
          load();
        } catch (e) { toast(e.message, "err"); }
      };
      const diff = box.querySelector("#br-diff");
      if (diff) diff.onclick = () => {
        const stmt = Number(mount.querySelector("#br-stmt").value || 0);
        const picked = [...box.querySelectorAll("[data-pick]")].filter(c => c.checked)
          .reduce((a, c) => a + Number(c.closest("tr").dataset.amt), 0);
        const d = Math.round((picked - stmt) * 100) / 100;
        toast("المحدد " + money(picked) + " — كشف البنك " + money(stmt) + " — الفرق " + money(d), Math.abs(d) < 0.01 ? "ok" : "warn");
      };
    } catch (e) { box.innerHTML = `<div class="alert alert-amber">${esc(errMsg(e,"محتاج نت"))}</div>`; }
  };
  mount.querySelector("#br-from").onchange = load;
  mount.querySelector("#br-to").onchange = load;
  load();
}
