/* ledger.js — شجرة الحسابات والقيود المزدوجة (يعمل جنب النظام الحالي) */
const COA_KINDS = [
  ["asset", "أصول"], ["liability", "التزامات"], ["equity", "حقوق ملكية"],
  ["revenue", "إيرادات"], ["expense", "مصروفات"]
];

function coaKindLabel(k) { const f = COA_KINDS.find(x => x[0] === k); return f ? f[1] : k; }

async function renderLedger(mount, tab) {
  const active = tab || "coa";
  mount.innerHTML = `<div class="panel"><div class="panel-head">
      <h3>${ic("wallet")} المحاسبة — قيود مزدوجة</h3><div class="spacer"></div>
      <div class="toolbar">
        <button class="btn ${active === "coa" ? "btn-primary" : "btn-ghost"} btn-sm" data-tab="coa">شجرة الحسابات</button>
        <button class="btn ${active === "journal" ? "btn-primary" : "btn-ghost"} btn-sm" data-tab="journal">القيود اليومية</button>
        <button class="btn ${active === "tb" ? "btn-primary" : "btn-ghost"} btn-sm" data-tab="tb">ميزان المراجعة</button>
        <button class="btn ${active === "bs" ? "btn-primary" : "btn-ghost"} btn-sm" data-tab="bs">المركز المالي</button>
      </div></div>
      <div class="panel-body" style="padding:16px" id="lg-body">
        <div class="empty">جارٍ التحميل…</div>
      </div></div>`;
  mount.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => renderLedger(mount, b.dataset.tab));
  const body = mount.querySelector("#lg-body");
  if (active === "coa") return renderCoa(body);
  if (active === "journal") return renderJournal(body);
  if (active === "tb") return renderTrialBalance(body);
  if (active === "bs") return renderBalanceSheet(body);
}

/* ============ شجرة الحسابات ============ */
async function renderCoa(body) {
  let rows = [];
  try { rows = await rest("coa_accounts", { order: "code.asc" }); } catch (e) { body.innerHTML = `<div class="empty">تعذر تحميل الشجرة: ${esc(e.message)}</div>`; return; }
  const canEdit = can("settings.manage");
  const groups = COA_KINDS.map(([k, label]) => {
    const list = rows.filter(r => r.kind === k);
    const total = list.filter(r => !r.is_group).reduce((s, r) => s + Number(r.opening_debit || 0) - Number(r.opening_credit || 0), 0);
    return `<div class="panel" style="margin-bottom:12px"><div class="panel-head"><h3>${esc(label)}</h3>
        <div class="spacer"></div><span class="muted" style="font-size:12px">${money(total)} رصيد افتتاحي</span></div>
      <div class="table-wrap" style="max-height:none"><table>
        <thead><tr><th>الكود</th><th>الحساب</th><th>النوع</th><th class="col-opt">ربط تلقائي</th><th class="col-opt">افتتاحي مدين</th><th class="col-opt">افتتاحي دائن</th>${canEdit ? "<th></th>" : ""}</tr></thead>
        <tbody>${list.map(a => `<tr data-id="${esc(a.id)}">
          <td dir="ltr">${esc(a.code)}</td>
          <td>${a.parent_id ? "↳ " : ""}<b>${esc(a.name)}</b>${a.is_group ? ' <span class="badge badge-gray">مجموعة</span>' : ""}</td>
          <td>${esc(coaKindLabel(a.kind))}</td>
          <td class="col-opt">${a.system_key ? `<code>${esc(a.system_key)}</code>` : "—"}</td>
          <td class="col-opt">${a.opening_debit ? money(a.opening_debit) : "—"}</td>
          <td class="col-opt">${a.opening_credit ? money(a.opening_credit) : "—"}</td>
          ${canEdit ? `<td><button class="icon-btn" data-edit>${ic("settings", 14)}</button>
            ${a.system_key ? "" : `<button class="icon-btn" data-del>🗑️</button>`}</td>` : ""}
        </tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش حسابات</div></td></tr>`}</tbody>
      </table></div></div>`;
  }).join("");

  body.innerHTML = `<div class="toolbar" style="margin-bottom:12px">
      ${canEdit ? `<button class="btn btn-primary btn-sm" id="coa-add">+ حساب جديد</button>` : ""}
      <span class="muted" style="font-size:12px">الحسابات المربوطة بربط تلقائي (system_key) بيترحّل عليها القيود لوحدها — تقدر تغيّر اسمها لكن مش تمسحها.</span>
    </div>${groups}`;

  if (canEdit) {
    body.querySelector("#coa-add").onclick = () => coaForm(null, rows, body);
    body.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
      const id = b.closest("tr").dataset.id;
      coaForm(rows.find(r => r.id === id), rows, body);
    });
    body.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      const id = b.closest("tr").dataset.id;
      const acc = rows.find(r => r.id === id);
      if (!confirm(`حذف الحساب «${acc.name}»؟ القيود المرتبطة بيه هتفضل لكن الحساب هيختفي.`)) return;
      try { await rest("coa_accounts", { method: "DELETE", filters: "id=eq." + id }); toast("اتحذف ✅"); renderCoa(body); }
      catch (e) { toast(e.message, "err"); }
    });
  }
}

function coaForm(acc, rows, body) {
  const isNew = !acc;
  const m = modal({
    title: isNew ? "حساب جديد" : "تعديل حساب",
    body: `<div class="grid2">
      <label class="field"><span>الكود *</span><input id="coa-code" dir="ltr" value="${esc(acc ? acc.code : "")}"></label>
      <label class="field"><span>الاسم *</span><input id="coa-name" value="${esc(acc ? acc.name : "")}"></label>
      <label class="field"><span>النوع</span><select id="coa-kind" ${acc && acc.system_key ? "disabled" : ""}>
        ${COA_KINDS.map(([k, l]) => `<option value="${k}" ${acc && acc.kind === k ? "selected" : ""}>${l}</option>`).join("")}
      </select></label>
      <label class="field"><span>حساب أب (اختياري)</span><select id="coa-parent">
        <option value="">— بدون —</option>
        ${rows.filter(r => r.is_group).map(r => `<option value="${esc(r.id)}" ${acc && acc.parent_id === r.id ? "selected" : ""}>${esc(r.code)} — ${esc(r.name)}</option>`).join("")}
      </select></label>
      <label class="field"><span>رصيد افتتاحي مدين</span><input id="coa-od" type="number" step="0.01" value="${acc ? Number(acc.opening_debit || 0) : 0}"></label>
      <label class="field"><span>رصيد افتتاحي دائن</span><input id="coa-oc" type="number" step="0.01" value="${acc ? Number(acc.opening_credit || 0) : 0}"></label>
    </div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="coa-save">حفظ</button>`
  });
  m.foot.querySelector("#coa-save").onclick = async () => {
    const payload = {
      code: m.body.querySelector("#coa-code").value.trim(),
      name: m.body.querySelector("#coa-name").value.trim(),
      kind: m.body.querySelector("#coa-kind").value,
      parent_id: m.body.querySelector("#coa-parent").value || null,
      opening_debit: Number(m.body.querySelector("#coa-od").value || 0),
      opening_credit: Number(m.body.querySelector("#coa-oc").value || 0)
    };
    if (!payload.code || !payload.name) { toast("الكود والاسم مطلوبين", "err"); return; }
    try {
      if (isNew) await rest("coa_accounts", { method: "POST", body: payload });
      else await rest("coa_accounts", { method: "PATCH", filters: "id=eq." + acc.id, body: payload });
      m.close(); toast("اتحفظ ✅"); renderCoa(body);
    } catch (e) { toast(e.message, "err"); }
  };
}


/* ترحيل القيود الناقصة للمستندات القديمة (معاينة قبل التنفيذ) */
async function openLedgerBackfill(afterDone) {
  let r;
  try { r = await rpc("api_ledger_missing", {}); } catch (e) { toast(e.message, "err"); return; }
  const m0 = (r && r.missing) || {};
  const list = [].concat(
    (m0.sales || []).map(x => ["فاتورة بيع", x.no, x.date, x.total]),
    (m0.purchases || []).map(x => ["فاتورة شراء", x.no, x.date, x.total]),
    (m0.returns || []).map(x => [x.kind === "sale" ? "مرتجع بيع" : "مرتجع شراء", "—", x.date, x.total]),
    (m0.vouchers || []).map(x => [x.kind === "receipt" ? "سند قبض" : "سند صرف", x.no, x.date, x.total])
  );
  if (!list.length) { toast("مفيش مستندات ناقصة القيود — كل حاجة مترحّلة ✅"); return; }
  const m = modal({
    title: "قيود ناقصة: " + list.length + " مستند",
    wide: true,
    body: `<div class="alert alert-amber">المستندات دي مرحّلة لكن مالهاش قيد محاسبي (اتعملت قبل ربط المحاسبة). الترحيل بيبني القيود من المستندات نفسها بنفس قواعد النظام.</div>
      <div class="table-box" style="max-height:46vh;overflow-y:auto"><table><thead style="position:sticky;top:0;z-index:2"><tr><th>النوع</th><th>الرقم</th><th>التاريخ</th><th>الإجمالي</th></tr></thead>
      <tbody>${list.map(x => `<tr><td>${esc(x[0])}</td><td dir="ltr">${esc(x[1] || "—")}</td><td dir="ltr">${esc(String(x[2] || ""))}</td><td>${money(x[3])}</td></tr>`).join("")}</tbody></table></div>
      <p class="muted" style="margin-top:8px">لو القائمة طويلة اسكرول جواها (فيها شريط تمرير). ده مش بيمسح ولا بيعدّل أي مستند — بيضيف قيود ناقصة بس.</p>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="bf-go">ترحيل القيود دلوقتي</button>`
  });
  m.foot.querySelector("#bf-go").onclick = async () => {
    const ok = await typedConfirm("ترحيل", "هيتم إنشاء قيود محاسبية لـ " + list.length + " مستند على المحل الحالي.", "ترحيل");
    if (!ok) return;
    try {
      const res = await rpc("api_ledger_backfill", { p_apply: true });
      if (!res || !res.ok) throw new Error((res && res.message) || "تعذر الترحيل");
      m.close();
      toast("اترحّل " + (res.processed || 0) + " مستند" + (res.errors ? " — أخطاء: " + res.errors : "") + " ✅");
      if (afterDone) afterDone();
    } catch (e) { toast(e.message, "err"); }
  };
}


/* فحص أرصدة المخزون والقيود + إصلاح أرصدة المخزون من الحركات */
async function openBalanceAudit(afterDone) {
  let r;
  try { r = await rpc("api_balance_audit", {}); } catch (e) { toast(e.message, "err"); return; }
  const a = (r && r.audit) || {};
  const stock = a.stock || [], neg = a.negative || [];
  const clean = !stock.length && !neg.length && !Number(a.orphan_moves) && !Number(a.unbalanced_entries);
  if (clean) { toast("كل الأرصدة مظبوطة ✅ (مخزون، حركات، قيود)"); return; }
  const m = modal({
    title: "فحص الأرصدة",
    wide: true,
    body: `<div class="alert alert-amber">فيه فروق بين أرصدة المخزون وحركات المخزون. الإصلاح بيبني الرصيد من الحركات (الحركات هي المصدر).</div>
      ${stock.length ? `<div class="table-wrap" style="max-height:300px"><table><thead><tr><th>الصنف</th><th>المخزن</th><th>الرصيد الحالي</th><th>من الحركات</th><th>الفرق</th></tr></thead>
        <tbody>${stock.map(x => `<tr><td>${esc(x.item)}</td><td>${esc(x.warehouse)}</td><td>${num(x.stock_qty,3)}</td><td>${num(x.moves_qty,3)}</td><td><b style="color:#B91C1C">${num(x.diff,3)}</b></td></tr>`).join("")}</tbody></table></div>` : ""}
      ${neg.length ? `<p class="muted" style="margin-top:8px">أصناف برصيد سالب: ${neg.map(x => esc(x.item) + " (" + esc(x.warehouse) + ")").join(" · ")}</p>` : ""}
      ${Number(a.unbalanced_entries) ? `<p class="muted">قيود غير متوازنة: ${a.unbalanced_entries}</p>` : ""}
      ${Number(a.orphan_moves) ? `<p class="muted">حركات مخزون لأصناف محذوفة: ${a.orphan_moves}</p>` : ""}`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>
      ${stock.length ? `<button class="btn btn-primary" id="ba-fix">إصلاح أرصدة المخزون</button>` : ""}`
  });
  const fix = m.foot.querySelector("#ba-fix");
  if (fix) fix.onclick = async () => {
    const ok = await typedConfirm("إصلاح", "هيتم ضبط أرصدة المخزون على حركات المخزون للمحل الحالي.", "إصلاح");
    if (!ok) return;
    try {
      const res = await rpc("api_balance_fix_stock", {});
      if (!res || !res.ok) throw new Error((res && res.message) || "تعذر الإصلاح");
      m.close(); toast("اتصلح " + (res.fixed || 0) + " رصيد ✅");
      if (afterDone) afterDone();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* ============ القيود اليومية ============ */
async function renderJournal(body) {
  const today = new Date().toLocaleDateString("en-CA");
  const from = new Date(Date.now() - 30 * 864e5).toLocaleDateString("en-CA");
  body.innerHTML = `<div class="toolbar" style="margin-bottom:10px">
      <label class="field" style="margin:0"><span>من</span><input id="jv-from" type="date" lang="ar-EG" value="${from}"></label>
      <label class="field" style="margin:0"><span>إلى</span><input id="jv-to" type="date" lang="ar-EG" value="${today}"></label>
      <button class="btn btn-primary btn-sm" id="jv-run">تشغيل</button>
      ${can("settings.manage") ? `<button class="btn btn-ghost btn-sm" id="jv-add">+ قيد يدوي</button>` : ""}
      ${can("settings.manage") ? `<button class="btn btn-ghost btn-sm" id="jv-backfill">ترحيل قيود المستندات الناقصة</button>` : ""}
      ${can("settings.manage") ? `<button class="btn btn-ghost btn-sm" id="jv-audit">فحص وإصلاح الأرصدة</button>` : ""}
    </div><div id="jv-list"><div class="empty">جارٍ التحميل…</div></div>`;
  const bf = body.querySelector("#jv-backfill");
  if (bf) bf.onclick = () => openLedgerBackfill(draw);
  const au = body.querySelector("#jv-audit");
  if (au) au.onclick = () => openBalanceAudit(draw);
  const draw = async () => {
    const f = body.querySelector("#jv-from").value, t = body.querySelector("#jv-to").value;
    const box = body.querySelector("#jv-list");
    try {
      const entries = await rest("journal_entries", { filters: `entry_date=gte.${f}&entry_date=lte.${t}`, order: "entry_date.desc,entry_no.desc", limit: 300 });
      const ids = entries.map(e => e.id);
      const lines = ids.length ? await rest("journal_lines", { filters: `entry_id=in.(${ids.join(",")})` }) : [];
      const accounts = await rest("coa_accounts", {});
      const accName = id => { const a = accounts.find(x => x.id === id); return a ? a.code + " " + a.name : "—"; };
      const srcLabel = s => ({ sale: "فاتورة بيع", purchase: "فاتورة شراء", voucher: "سند", return_sale: "مرتجع بيع", return_purchase: "مرتجع شراء", depreciation: "إهلاك", manual: "يدوي" }[s] || s);
      box.innerHTML = `<div class="table-wrap" style="max-height:none"><table>
        <thead><tr><th>رقم القيد</th><th>التاريخ</th><th>النوع</th><th class="col-opt">البيان</th><th>مدين</th><th>دائن</th><th></th></tr></thead>
        <tbody>${entries.map(e => {
          const ls = lines.filter(l => l.entry_id === e.id);
          return `<tr data-id="${esc(e.id)}">
            <td dir="ltr">${esc(e.entry_no)}</td>
            <td dir="ltr">${esc(e.entry_date)}</td>
            <td>${esc(srcLabel(e.source))}</td>
            <td class="col-opt">${esc(e.memo || "—")}</td>
            <td>${money(e.total)}</td><td>${money(e.total)}</td>
            <td><button class="btn btn-ghost btn-sm" data-open>تفاصيل</button>
              <button class="btn btn-ghost btn-sm" data-jprint>${ic("printer", 14)} طباعة</button></td>
          </tr>
          <tr class="hidden" data-lines="${esc(e.id)}"><td colspan="7">
            <table><thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th><th>بيان</th></tr></thead><tbody>
              ${ls.map(l => `<tr><td>${esc(accName(l.account_id))}</td><td>${l.debit ? money(l.debit) : "—"}</td><td>${l.credit ? money(l.credit) : "—"}</td><td>${esc(l.memo || "")}</td></tr>`).join("")}
            </tbody></table></td></tr>`;
        }).join("") || `<tr><td colspan="7"><div class="empty">مفيش قيود في الفترة دي</div></td></tr>`}</tbody>
      </table></div>`;
      box.querySelectorAll("[data-jprint]").forEach(b => b.onclick = () => printJournalDoc(b.closest("tr").dataset.id));
      box.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
        const id = b.closest("tr").dataset.id;
        const row = box.querySelector(`[data-lines="${id}"]`);
        row.classList.toggle("hidden");
      });
    } catch (e) { box.innerHTML = `<div class="empty">تعذر التحميل: ${esc(e.message)}</div>`; }
  };
  body.querySelector("#jv-run").onclick = draw;
  const addBtn = body.querySelector("#jv-add");
  if (addBtn) addBtn.onclick = () => manualEntry(draw);
  draw();
}

async function manualEntry(after) {
  const accounts = (await rest("coa_accounts", { filters: "is_group=eq.false&active=eq.true", order: "code.asc" })).filter(a => !a.is_group);
  const lineRow = (i) => `<tr>
      <td><select data-acc="${i}" style="min-width:190px">${accounts.map(a => `<option value="${esc(a.id)}">${esc(a.code)} — ${esc(a.name)}</option>`).join("")}</select></td>
      <td><input data-dr="${i}" type="number" step="0.01" value="0" style="width:110px"></td>
      <td><input data-cr="${i}" type="number" step="0.01" value="0" style="width:110px"></td>
      <td><input data-mm="${i}" placeholder="بيان"></td></tr>`;
  const m = modal({
    title: "قيد يدوي",
    wide: true,
    body: `<div class="grid2" style="margin-bottom:10px">
        <label class="field"><span>التاريخ</span><input id="me-date" type="date" lang="ar-EG" value="${new Date().toLocaleDateString("en-CA")}"></label>
        <label class="field"><span>البيان</span><input id="me-memo" placeholder="مثال: رصيد افتتاحي / تسوية"></label>
      </div>
      <div class="table-wrap" style="max-height:none"><table id="me-table">
        <thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th><th>بيان السطر</th></tr></thead>
        <tbody>${[0, 1, 2].map(lineRow).join("")}</tbody></table></div>
      <div id="me-bal" class="muted" style="margin-top:8px"></div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="me-save">حفظ القيد</button>`
  });
  const calc = () => {
    let d = 0, c = 0;
    m.body.querySelectorAll("[data-dr]").forEach(i => d += Number(i.value || 0));
    m.body.querySelectorAll("[data-cr]").forEach(i => c += Number(i.value || 0));
    m.body.querySelector("#me-bal").innerHTML = `مدين ${money(d)} — دائن ${money(c)} — ${Math.abs(d - c) < 0.005 ? '<b style="color:#0B6">متوازن ✅</b>' : '<b style="color:#B00">غير متوازن ❌</b>'}`;
    return { d, c };
  };
  m.body.querySelectorAll("input").forEach(i => i.oninput = calc);
  calc();
  m.foot.querySelector("#me-save").onclick = async () => {
    const { d, c } = calc();
    if (Math.abs(d - c) > 0.005) { toast("القيد غير متوازن — المدين لازم يساوي الدائن", "err"); return; }
    const lines = [];
    m.body.querySelectorAll("[data-acc]").forEach((sel, i) => {
      const dr = Number(m.body.querySelector(`[data-dr="${i}"]`).value || 0);
      const cr = Number(m.body.querySelector(`[data-cr="${i}"]`).value || 0);
      if (dr || cr) lines.push({ account: sel.value, debit: dr, credit: cr, memo: m.body.querySelector(`[data-mm="${i}"]`).value });
    });
    if (lines.length < 2) { toast("لازم سطرين على الأقل", "err"); return; }
    try {
      const r = await rpc("api_manual_entry", {
        p_date: m.body.querySelector("#me-date").value,
        p_memo: m.body.querySelector("#me-memo").value,
        p_lines: lines
      });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الحفظ", "err"); return; }
      m.close(); toast("اتسجل القيد ✅"); after && after();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* ============ ميزان المراجعة ============ */
async function renderTrialBalance(body) {
  const from = new Date(new Date().getFullYear(), 0, 1).toLocaleDateString("en-CA");
  const to = new Date().toLocaleDateString("en-CA");
  body.innerHTML = `<div class="toolbar" style="margin-bottom:10px">
      <label class="field" style="margin:0"><span>من</span><input id="tb-from" type="date" lang="ar-EG" value="${from}"></label>
      <label class="field" style="margin:0"><span>إلى</span><input id="tb-to" type="date" lang="ar-EG" value="${to}"></label>
      <button class="btn btn-primary btn-sm" id="tb-run">تشغيل</button>
      <button class="btn btn-ghost btn-sm" id="tb-print">طباعة</button>
    </div><div id="tb-out"><div class="empty">جارٍ التحميل…</div></div>`;
  const draw = async () => {
    const out = body.querySelector("#tb-out");
    try {
      const r = await rpc("api_trial_balance", { p_from: body.querySelector("#tb-from").value, p_to: body.querySelector("#tb-to").value });
      if (!r || !r.ok) { out.innerHTML = `<div class="empty">${esc((r && r.message) || "تعذر التحميل")}</div>`; return; }
      out.innerHTML = `<div class="rep-head"><div class="rep-title">ميزان المراجعة</div>
          <div class="rep-meta">من ${esc(body.querySelector("#tb-from").value)} إلى ${esc(body.querySelector("#tb-to").value)}</div></div>
        <div class="table-wrap" style="max-height:none"><table>
          <thead><tr><th>الكود</th><th>الحساب</th><th>النوع</th><th>افتتاحي</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
          <tbody>${r.rows.map(x => `<tr><td dir="ltr">${esc(x.code)}</td><td>${esc(x.name)}</td><td>${esc(coaKindLabel(x.kind))}</td>
            <td>${money(x.opening)}</td><td>${money(x.debit)}</td><td>${money(x.credit)}</td>
            <td><b>${money(x.balance)}</b></td></tr>`).join("")}</tbody>
          <tfoot><tr><th colspan="4">الإجمالي</th><th>${money(r.total_debit)}</th><th>${money(r.total_credit)}</th>
            <th>${r.balanced ? '<span class="badge badge-green">متوازن ✅</span>' : '<span class="badge badge-red">غير متوازن ❌</span>'}</th></tr></tfoot>
        </table></div>`;
    } catch (e) { out.innerHTML = `<div class="empty">تعذر التحميل: ${esc(e.message)}</div>`; }
  };
  body.querySelector("#tb-run").onclick = draw;
  body.querySelector("#tb-print").onclick = () => printPage("doc");
  draw();
}

/* ============ المركز المالي ============ */
async function renderBalanceSheet(body) {
  body.innerHTML = `<div class="toolbar" style="margin-bottom:10px">
      <label class="field" style="margin:0"><span>كما في</span><input id="bs-asof" type="date" lang="ar-EG" value="${new Date().toLocaleDateString("en-CA")}"></label>
      <button class="btn btn-primary btn-sm" id="bs-run">تشغيل</button>
      <button class="btn btn-ghost btn-sm" id="bs-print">طباعة</button>
    </div><div id="bs-out"><div class="empty">جارٍ التحميل…</div></div>`;
  const draw = async () => {
    const out = body.querySelector("#bs-out");
    try {
      const r = await rpc("api_balance_sheet", { p_asof: body.querySelector("#bs-asof").value });
      if (!r || !r.ok) { out.innerHTML = `<div class="empty">${esc((r && r.message) || "تعذر التحميل")}</div>`; return; }
      const line = (label, val, cls) => `<tr><td>${label}</td><td class="${cls || ""}">${money(val)}</td></tr>`;
      out.innerHTML = `<div class="rep-head"><div class="rep-title">قائمة المركز المالي</div>
          <div class="rep-meta">كما في ${esc(body.querySelector("#bs-asof").value)}</div></div>
        <div class="grid2">
          <div class="panel"><div class="panel-head"><h3>الأصول</h3></div><div class="panel-body" style="padding:0">
            <table><tbody>${line("إجمالي الأصول", r.assets)}</tbody></table></div></div>
          <div class="panel"><div class="panel-head"><h3>الالتزامات وحقوق الملكية</h3></div><div class="panel-body" style="padding:0">
            <table><tbody>
              ${line("الالتزامات", r.liabilities)}
              ${line("حقوق الملكية", r.equity)}
              ${line("صافي الربح (الإيرادات − المصروفات)", r.net_profit)}
              ${line("<b>الإجمالي</b>", Number(r.liabilities) + Number(r.equity_total), "")}
            </tbody></table></div></div>
        </div>
        <p class="muted" style="margin-top:10px">${r.balanced ? "الأصول = الالتزامات + حقوق الملكية ✅" : "⚠️ القائمة غير متوازنة — راجع القيود"}</p>`;
    } catch (e) { out.innerHTML = `<div class="empty">تعذر التحميل: ${esc(e.message)}</div>`; }
  };
  body.querySelector("#bs-run").onclick = draw;
  body.querySelector("#bs-print").onclick = () => printPage("doc");
  draw();
}
