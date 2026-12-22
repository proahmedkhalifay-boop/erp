/* documents.js — سجل المستندات الموحّد: بحث، فلترة، تفاصيل، إلغاء بعكس الأثر */

/* روابط المرفقات: بس data:image/* أو data:application/pdf أو https — عشان javascript: وأمثالها ما تتفتحش */
function safeAttachmentHref(a) {
  const u = String((a && a.data_url) || "");
  if (/^data:image\//i.test(u)) return u;
  if (/^data:application\/pdf/i.test(u)) return u;
  if (/^https:\/\//i.test(u)) return u;
  return "";
}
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
        <label class="field" style="margin:0"><span>من</span><input id="doc-from" type="date" lang="ar-EG" value="${r0.from}"></label>
        <label class="field" style="margin:0"><span>إلى</span><input id="doc-to" type="date" lang="ar-EG" value="${r0.to}"></label>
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
            <button class="icon-btn" data-pdoc="${i}" title="طباعة">${ic("printer")}</button>
            <button class="icon-btn" data-wa="${i}" title="إرسال على واتساب">💬</button>
            ${d.status !== "void" && ["sales", "purchases", "vouchers", "returns"].includes(d.doc_type) ? `<button class="icon-btn" data-edit="${i}" title="تعديل">${ic("edit")}</button>` : ""}
            ${d.status !== "void" ? `<button class="icon-btn" data-void="${i}" title="إلغاء">${ic("trash")}</button>` : ""}
          </div></td></tr>`).join("") || `<tr><td colspan="7"><div class="empty">مفيش مستندات في الفترة دي</div></td></tr>`;
      rowsEl.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openDoc(docs[+b.dataset.open], run));
      rowsEl.querySelectorAll("[data-pdoc]").forEach(b => b.onclick = () => printAnyDoc(docs[+b.dataset.pdoc]));
      rowsEl.querySelectorAll("[data-wa]").forEach(b => b.onclick = () => {
        const d = docs[+b.dataset.wa];
        if (!d) return;
        if (d.kind === "sale" || d.type === "sale") waSendSale(d.id);
        else toast("الإرسال على واتساب متاح لفواتير البيع", "warn");
      });
      rowsEl.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => editDoc(docs[+b.dataset.edit], run));
      rowsEl.querySelectorAll("[data-void]").forEach(b => b.onclick = () => voidDoc(docs[+b.dataset.void], run));
    } catch (e) { rowsEl.innerHTML = `<tr><td colspan="7"><div class="empty">${esc(errMsg(e,"محتاج نت لجلب المستندات"))}</div></td></tr>`; }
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
      ${lines.length ? `<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th>${d.doc_type === "sales" && d.status !== "void" && can("docs.edit") ? "<th></th>" : ""}</tr></thead>
        <tbody>${lines.map(l => {
          const it = items.find(i => i.id === l.item_id);
          return `<tr><td class="wrap">${esc(it ? it.name : "—")}</td><td>${num(l.qty || l.base_qty, 3)}</td>
            <td>${money(l.unit_price)}</td><td>${money(l.total)}</td>
            ${d.doc_type === "sales" && d.status !== "void" && can("docs.edit") ? `<td><button class="icon-btn" data-voidline="${esc(l.id)}" title="إلغاء البند">${ic("trash", 14)}</button></td>` : ""}</tr>`;
        }).join("")}</tbody></table></div>` : `<p class="muted">مفيش بنود مسجلة لهذا المستند.</p>`}`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>
      ${d.doc_type === "sales" ? `<button class="btn btn-ghost" data-reprint>إعادة طباعة</button>` : ""}`
  });

  // المرفقات
  const attWrap = document.createElement("div");
  attWrap.style.marginTop = "14px";
  attWrap.innerHTML = `<div class="row-between"><b>المرفقات</b><label class="btn btn-ghost btn-sm" style="cursor:pointer">
      + إضافة صورة/PDF<input type="file" id="att-file" accept="image/*,application/pdf" style="display:none"></label></div>
    <div id="att-list" class="muted" style="margin-top:8px">—</div>`;
  m.body.appendChild(attWrap);
  const drawAtt = async () => {
    try {
      const rows = await rest("doc_attachments", { filters: "store_id=eq." + storeId() + "&doc_id=eq." + d.id, order: "created_at.desc", limit: 20 });
      attWrap.querySelector("#att-list").innerHTML = rows.length ? rows.map(a =>
        `<div style="display:flex;gap:8px;align-items:center;margin:4px 0">
          ${safeAttachmentHref(a) ? `<a href="${esc(safeAttachmentHref(a))}" target="_blank" rel="noopener" download="${esc(a.filename || "file")}">${esc(a.filename || "ملف")}</a>` : `<span class="muted">${esc(a.filename || "ملف")} — رابط غير مسموح</span>`}
          <span class="muted">${a.byte_size ? Math.round(a.byte_size / 1024) + " ك.ب" : ""}</span>
          <button class="icon-btn" data-del-att="${esc(a.id)}">🗑️</button></div>`).join("")
        : "مفيش مرفقات";
      attWrap.querySelectorAll("[data-del-att]").forEach(b => b.onclick = async () => {
        try { await rest("doc_attachments", { method: "DELETE", filters: "id=eq." + b.dataset.delAtt }); drawAtt(); }
        catch (e) { toast(e.message, "err"); }
      });
    } catch (e) { attWrap.querySelector("#att-list").textContent = errMsg(e, "محتاج نت لعرض المرفقات"); }
  };
  attWrap.querySelector("#att-file").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 1500000) { toast("الحد الأقصى ١.٥ ميجا", "err"); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await rest("doc_attachments", { method: "POST", body: {
          store_id: storeId(), doc_table: d.doc_type, doc_id: d.id,
          filename: f.name, mime_type: f.type, byte_size: f.size, data_url: reader.result
        }, prefer: "return=representation" });
        toast("المرفق اتضاف ✅");
        drawAtt();
      } catch (err) { toast(err.message, "err"); }
    };
    reader.readAsDataURL(f);
  };
  drawAtt();

  m.body.querySelectorAll("[data-voidline]").forEach(b => b.onclick = async () => {
    const reason = prompt("سبب إلغاء البند:");
    if (!reason) return;
    if (!confirm("هيرجع البند للمخزون ويتخصم من إجمالي الفاتورة. تأكيد؟")) return;
    try {
      const r = await rpc("api_void_sale_line", { p_sale_id: d.id, p_item_id: b.dataset.voidline, p_reason: reason });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر إلغاء البند");
      toast("البند اتلغى ورجع للمخزون ✅");
      m.close();
      await refreshAll(["items", "item_stock", "sales"]);
      if (after) after(); else route();
    } catch (e) { toast(e.message, "err"); }
  });

  const rp = m.foot.querySelector("[data-reprint]");
  if (rp) rp.onclick = async () => {
    try {
      const r = await rpc("api_sale_receipt", { p_sale_id: d.id });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر جلب الفاتورة");
      printReceipt({
        invoice_no: r.sale.invoice_no,
        lines: (r.items || []).map(i => ({ name: i.name, qty: i.qty, unit_price: i.unit_price, discount: i.discount || 0 })),
        sub: r.sale.subtotal, discount: r.sale.discount, total: r.sale.total
      });
    } catch (e) { toast(e.message, "err"); }
  };
}

async function voidDoc(d, after) {
  const m = modal({
    title: "إلغاء المستند",
    body: `<p>هيتعمل <b>قيد عكسي</b> لـ ${esc(d.type_label)} <b dir="ltr">${esc(d.doc_no || "")}</b>: الكميات ترجع للمخزون والفلوس ترجع للحساب بقيد معاكس، والمستند الأصلي وحركاته بيفضلوا في الدفاتر للمراجعة، والمستند بيظهر بحالة «ملغي» ومش بيدخل في التقارير.</p>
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


async function editDoc(d, after) {
  let lines = [], sale = {};
  const isPurchase = d.doc_type === "purchases";
  const isVoucher = d.doc_type === "vouchers";
  try {
    if (isPurchase) {
      lines = await rest("purchase_items", { filters: "purchase_id=eq." + d.id, limit: 200 });
      sale = (await rest("purchases", { filters: "id=eq." + d.id }))[0] || {};
    } else if (isVoucher) {
      sale = (await rest("vouchers", { filters: "id=eq." + d.id }))[0] || {};
    } else if (d.doc_type === "returns") {
      lines = await rest("return_items", { filters: "return_id=eq." + d.id, limit: 200 });
      sale = (await rest("returns", { filters: "id=eq." + d.id }))[0] || {};
    } else {
      lines = await rest("sale_items", { filters: "sale_id=eq." + d.id, limit: 200 });
      sale = (await rest("sales", { filters: "id=eq." + d.id }))[0] || {};
    }
  } catch (e) { toast(errMsg(e, "محتاج نت لتحميل المستند"), "err"); return; }
  if (isVoucher) { return editVoucher(d, sale, after); }
  const items = cacheGet("items");
  const m = modal({
    title: "تعديل " + (d.doc_no || ""),
    wide: true,
    body: `<p class="muted">أي تغيير هنا بيعكس أثر الفاتورة القديم على المخزون والخزينة ويطبّق الجديد.</p>
      <div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
        <tbody>${lines.map(l => {
          const it = items.find(i => i.id === l.item_id);
          return `<tr><td class="wrap">${esc(it ? it.name : "—")}</td>
            <td><input type="number" step="0.001" min="0" value="${l.qty}" data-q="${esc(l.id)}" style="width:90px"></td>
            <td><input type="number" step="0.01" min="0" value="${l.unit_price}" data-p="${esc(l.id)}" style="width:100px"></td>
            <td data-line-total="${esc(l.id)}">${money(l.total)}</td></tr>`;
        }).join("")}</tbody></table></div>
      <div class="grid3" style="margin-top:12px">
        <label class="field"><span>تسوية (خصم / إضافة)</span>
          <div class="type-row" style="grid-template-columns:86px 1fr">
            <select id="ed-adj-kind">
              <option value="discount" ${Number(sale.addition || 0) > 0 ? "" : "selected"}>خصم</option>
              <option value="addition" ${Number(sale.addition || 0) > 0 ? "selected" : ""}>إضافة</option>
            </select>
            <input id="ed-disc" type="number" step="0.01" value="${Number(sale.addition || 0) > 0 ? Number(sale.addition) : Number(sale.discount || 0)}">
          </div></label>
        <label class="field"><span>المدفوع</span><input id="ed-paid" type="number" step="0.01" value="${sale.paid || 0}"></label>
        <div class="field"><span>الإجمالي</span><div class="big-num" id="ed-total">${money(sale.total)}</div></div>
      </div>
      <div class="row-between" style="margin-top:6px"><span>المتبقي / الفكة</span><b id="ed-diff">—</b></div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ التعديل</button>`
  });

  const recalc = () => {
    let sub = 0;
    lines.forEach(l => {
      const q = Number((m.body.querySelector(`[data-q="${l.id}"]`) || {}).value || 0);
      const p = Number((m.body.querySelector(`[data-p="${l.id}"]`) || {}).value || 0);
      const tot = Math.round((q * p - Number(l.discount || 0)) * 100) / 100;
      const cell = m.body.querySelector(`[data-line-total="${l.id}"]`);
      if (cell) cell.textContent = money(tot);
      sub += tot;
    });
    const adjVal = Number(m.body.querySelector("#ed-disc").value || 0);
    const adjKind = (m.body.querySelector("#ed-adj-kind") || {}).value || "discount";
    const disc = adjKind === "addition" ? 0 : adjVal;
    const add = adjKind === "addition" ? adjVal : 0;
    const total = Math.max(0, Math.round((sub - disc + add) * 100) / 100);
    const paid = Number(m.body.querySelector("#ed-paid").value || 0);
    const diff = Math.round((paid - total) * 100) / 100;
    m.body.querySelector("#ed-total").textContent = money(total);
    const el = m.body.querySelector("#ed-diff");
    el.textContent = diff === 0 ? "مطابق" : (diff > 0 ? "فكة " + money(diff) : "ناقص " + money(Math.abs(diff)));
    el.style.color = diff < 0 ? "#B91C1C" : (diff > 0 ? "#0F766E" : "");
  };
  m.body.querySelectorAll("input").forEach(inp => inp.oninput = recalc);
  recalc();

  m.foot.querySelector("[data-save]").onclick = async () => {
    const adjVal2 = Number(m.body.querySelector("#ed-disc").value || 0);
    const adjKind2 = (m.body.querySelector("#ed-adj-kind") || {}).value || "discount";
    const payload = {
      discount: adjKind2 === "addition" ? 0 : adjVal2,
      addition_value: adjKind2 === "addition" ? adjVal2 : 0,
      addition_type: "amount",
      paid: Number(m.body.querySelector("#ed-paid").value || 0),
      items: lines.map(l => ({
        id: l.id,
        qty: Number((m.body.querySelector(`[data-q="${l.id}"]`) || {}).value || 0),
        unit_price: Number((m.body.querySelector(`[data-p="${l.id}"]`) || {}).value || 0)
      }))
    };
    try {
      const r = await rpc("api_doc_update", { p_type: isPurchase ? "purchases" : (d.doc_type === "returns" ? "returns" : "sales"), p_id: d.id, p: payload });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التعديل");
      m.close(); toast("تم تعديل الفاتورة وعكس الأثر القديم ✅");
      await refreshAll(["items", "item_stock", "sales", "purchases", "cash_movements"]);
      if (d.doc_type === "returns") await refreshAll(["returns"]);
      if (after) after();
    } catch (e) { toast(e.message, "err"); }
  };
}


async function editVoucher(d, v, after) {
  const m = modal({
    title: "تعديل " + (v.voucher_no || ""),
    body: `<p class="muted">تعديل المبلغ بيعكس حركة الخزينة القديمة ويطبّق الجديدة.</p>
      <label class="field"><span>المبلغ</span><input id="ev-amount" type="number" step="0.01" value="${v.amount}"></label>
      <label class="field"><span>ملاحظات</span><input id="ev-note" value="${esc(v.note || "")}"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ</button>`
  });
  m.foot.querySelector("[data-save]").onclick = async () => {
    const amount = Number(m.body.querySelector("#ev-amount").value || 0);
    if (amount <= 0) { toast("المبلغ لازم يكون أكبر من صفر", "err"); return; }
    try {
      const r = await rpc("api_doc_update", { p_type: "vouchers", p_id: d.id, p: { amount, note: m.body.querySelector("#ev-note").value } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التعديل");
      m.close(); toast("تم تعديل السند ✅");
      await refreshAll(["cash_movements"]);
      if (after) after();
    } catch (e) { toast(e.message, "err"); }
  };
}
