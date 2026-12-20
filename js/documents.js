/* documents.js — سجل المستندات الموحّد: بحث، فلترة، تفاصيل، إلغاء بعكس الأثر */
const DOC_TYPES = [["", "كل الأنواع"], ["sales", "فواتير البيع"], ["purchases", "فواتير الشراء"], ["returns", "المرتجعات"], ["vouchers", "السندات"]];

function docBadge(status) {
  return status === "void" ? '<span class="badge badge-red">ملغي</span>'
    : status === "draft" ? '<span class="badge badge-amber">مسودة</span>'
    : '<span class="badge badge-green">مرحّل</span>';
}

function renderDocuments(mount) {
  const r0 = repRange();
  mount.innerHTML = `
    <div class="panel"><div class="panel-head"><h3>${ic("folder")} المستندات</h3>
      <div class="spacer"></div><div class="toolbar">
        <label class="field" style="margin:0"><span>من</span><input id="doc-from" type="date" value="${r0.from}"></label>
        <label class="field" style="margin:0"><span>إلى</span><input id="doc-to" type="date" value="${r0.to}"></label>
        <select id="doc-type" style="min-width:150px">${DOC_TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
        <input id="doc-q" placeholder="رقم الفاتورة / السند / الجهة" style="min-width:200px">
        <button class="btn btn-primary btn-sm" id="doc-run">تشغيل</button>
      </div></div>
      <div class="table-wrap"><table>
        <thead><tr><th>النوع</th><th>الرقم</th><th>التاريخ</th><th>الجهة</th><th>الإجمالي</th><th>الحالة</th><th>إجراءات</th></tr></thead>
        <tbody id="doc-rows"><tr><td colspan="7"><div class="empty">جارٍ التحميل…</div></td></tr></tbody></table></div></div>`;

  const rowsEl = mount.querySelector("#doc-rows");
  let docs = [];

  const run = async () => {
    const f = mount.querySelector("#doc-from").value, t = mount.querySelector("#doc-to").value;
    const type = mount.querySelector("#doc-type").value, q = mount.querySelector("#doc-q").value.trim();
    rowsEl.innerHTML = `<tr><td colspan="7"><div class="empty">جارٍ التحميل…</div></td></tr>`;
    try {
      const r = await rpc("api_docs_list", { p_from: f, p_to: t, p_type: type || null, p_q: q || null });
      docs = (r && r.rows) || [];
      rowsEl.innerHTML = docs.map((d, i) => `<tr class="${d.status === "void" ? "doc-void" : ""}">
          <td>${esc(d.type_label)}</td>
          <td><b dir="ltr">${esc(d.doc_no || "—")}</b></td>
          <td>${esc(fmtDT(d.doc_date))}</td>
          <td class="wrap">${esc(d.party || "—")}</td>
          <td><b>${money(d.total)}</b></td>
          <td>${docBadge(d.status)}${d.status === "void" && d.void_reason ? `<div class="muted" style="font-size:11px">${esc(d.void_reason)}</div>` : ""}</td>
          <td><div class="row-actions">
            <button class="icon-btn" data-open="${i}" title="فتح">${ic("eye")}</button>
            ${d.status !== "void" ? `<button class="icon-btn" data-void="${i}" title="إلغاء">${ic("trash")}</button>` : ""}
          </div></td></tr>`).join("") || `<tr><td colspan="7"><div class="empty">مفيش مستندات في الفترة دي</div></td></tr>`;
      rowsEl.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openDoc(docs[+b.dataset.open], run));
      rowsEl.querySelectorAll("[data-void]").forEach(b => b.onclick = () => voidDoc(docs[+b.dataset.void], run));
    } catch (e) { rowsEl.innerHTML = `<tr><td colspan="7"><div class="empty">محتاج نت لجلب المستندات</div></td></tr>`; }
  };

  mount.querySelector("#doc-run").onclick = run;
  mount.querySelector("#doc-type").onchange = run;
  mount.querySelector("#doc-q").onkeydown = (e) => { if (e.key === "Enter") run(); };
  run();
}

async function openDoc(d, after) {
  let lines = [], extra = "";
  try {
    if (d.doc_type === "sales") {
      lines = await rest("sale_items", { filters: "sale_id=eq." + d.id, limit: 200 });
      const sale = (await rest("sales", { filters: "id=eq." + d.id }))[0] || {};
      extra = `طريقة الدفع: ${sale.payment_method === "cash" ? "كاش" : sale.payment_method === "card" ? "فيزا" : sale.payment_method === "credit" ? "آجل" : (sale.payment_method || "—")} · المدفوع: ${money(sale.paid)}`;
    } else if (d.doc_type === "purchases") {
      lines = await rest("purchase_items", { filters: "purchase_id=eq." + d.id, limit: 200 });
      const p = (await rest("purchases", { filters: "id=eq." + d.id }))[0] || {};
      extra = `المدفوع: ${money(p.paid)} · المتبقي: ${money(p.due)}`;
    } else if (d.doc_type === "returns") {
      lines = await rest("return_items", { filters: "return_id=eq." + d.id, limit: 200 });
    } else if (d.doc_type === "vouchers") {
      const v = (await rest("vouchers", { filters: "id=eq." + d.id }))[0] || {};
      extra = `الحساب: ${refName("accounts", v.account_id) || "—"} · الطريقة: ${v.mode === "credit" ? "آجل" : "نقدي"}${v.note ? " · " + v.note : ""}`;
    }
  } catch (e) { /* أوفلاين */ }
  const items = cacheGet("items");
  const m = modal({
    title: `${d.type_label} — ${d.doc_no || ""}`,
    wide: true,
    body: `<p class="muted">${esc(fmtDT(d.doc_date))} · ${esc(d.party || "—")} · الإجمالي ${money(d.total)} ${extra ? " · " + esc(extra) : ""}</p>
      ${d.status === "void" ? `<div class="alert alert-red">المستند ملغي${d.void_reason ? " — السبب: " + esc(d.void_reason) : ""}</div>` : ""}
      ${lines.length ? `<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
        <tbody>${lines.map(l => {
          const it = items.find(i => i.id === l.item_id);
          return `<tr><td class="wrap">${esc(it ? it.name : "—")}</td><td>${num(l.qty || l.base_qty, 3)}</td>
            <td>${money(l.unit_price)}</td><td>${money(l.total)}</td></tr>`;
        }).join("")}</tbody></table></div>` : `<p class="muted">مفيش بنود مسجلة لهذا المستند.</p>`}`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>`
  });
}

async function voidDoc(d, after) {
  const m = modal({
    title: "إلغاء المستند",
    body: `<p>هيتشال أثر ${esc(d.type_label)} <b dir="ltr">${esc(d.doc_no || "")}</b> بالكامل: الكميات ترجع للمخزون والفلوس ترجع للحساب، والمستند هيفضل ظاهر بحالة «ملغي» ومش هيدخل في التقارير.</p>
      <label class="field"><span>سبب الإلغاء</span><input id="void-reason" placeholder="مثال: خطأ في الكمية"></label>`,
    footer: `<button class="btn btn-ghost" data-close>رجوع</button><button class="btn btn-danger" data-go>إلغاء المستند</button>`
  });
  m.foot.querySelector("[data-go]").onclick = async () => {
    const reason = m.body.querySelector("#void-reason").value.trim();
    if (!reason) { toast("اكتب سبب الإلغاء", "err"); return; }
    try {
      const r = await rpc("api_doc_void", { p_type: d.doc_type, p_id: d.id, p_reason: reason });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الإلغاء");
      m.close(); toast("تم إلغاء المستند وعكس أثره ✅");
      await refreshAll(["items", "item_stock", "sales", "purchases"]);
      if (after) after();
    } catch (e) { toast(e.message, "err"); }
  };
}
