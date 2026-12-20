/* crud.js — جدول + فورم عام لأي كيان */
function fieldInput(f, value) {
  const v = value == null ? "" : value;
  if (f.type === "bool") {
    return `<label class="field" style="flex-direction:row;display:flex;gap:8px;align-items:center">
      <input type="checkbox" data-k="${f.key}" ${v === true || v === "true" ? "checked" : ""} style="width:18px;height:18px">
      <span style="margin:0">${esc(f.label)}</span></label>`;
  }
  if (f.type === "select") {
    return `<label class="field"><span>${esc(f.label)}</span>
      <select data-k="${f.key}">${f.options.map(o =>
        `<option value="${esc(o[0])}" ${String(v) === String(o[0]) ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select></label>`;
  }
  if (f.type === "ref") {
    const rows = cacheGet(f.ref) || [];
    return `<label class="field"><span>${esc(f.label)}</span>
      <select data-k="${f.key}"><option value="">— بدون —</option>${rows.map(r =>
        `<option value="${esc(r.id)}" ${String(v) === String(r.id) ? "selected" : ""}>${esc(r[f.refLabel] || r.name || r.id)}</option>`).join("")}</select></label>`;
  }
  /* ملاحظة: زر الإضافة السريعة بيتضاف بعد بناء النموذج عن طريق wireQuickAdds */
  if (f.type === "textarea") {
    return `<label class="field"><span>${esc(f.label)}</span><textarea data-k="${f.key}" rows="2"
      style="width:100%;padding:11px 13px;border:1.5px solid var(--line);border-radius:12px;font-family:inherit">${esc(v)}</textarea></label>`;
  }
  const t = f.type === "number" || f.type === "money" ? "number" : "text";
  const step = f.type === "number" ? "0.001" : (f.type === "money" ? "0.01" : null);
  return `<label class="field"><span>${esc(f.label)}${f.required ? " *" : ""}</span>
    <input data-k="${f.key}" type="${t}" ${step ? `step="${step}"` : ""} value="${esc(v)}" ${f.required ? "required" : ""}></label>`;
}

function formValues(scope, fields) {
  const out = {};
  fields.forEach(f => {
    const el = scope.querySelector(`[data-k="${f.key}"]`);
    if (!el) return;
    if (f.type === "bool") out[f.key] = el.checked;
    else if (f.type === "number" || f.type === "money") out[f.key] = el.value === "" ? 0 : Number(el.value);
    else out[f.key] = el.value === "" ? null : el.value;
  });
  return out;
}

function cellValue(f, row) {
  if (typeof f.compute === "function") { try { return esc(f.compute(row)); } catch (e) { return "—"; } }
  const v = row[f.key];
  if (f.type === "bool") return v ? `<span class="badge badge-green">مفعّل</span>` : `<span class="badge badge-gray">موقوف</span>`;
  if (f.type === "money") return money(v);
  if (f.type === "number") return num(v);
  if (f.type === "ref") return esc(refName(f.ref, v));
  if (f.type === "select") { const o = (f.options || []).find(o => o[0] === v); return esc(o ? o[1] : (v || "—")); }
  return esc(v == null || v === "" ? "—" : v);
}

function renderList(key, mount) {
  const ent = ENTITIES[key];
  const rows = cacheGet(ent.table);
  const cols = ent.fields.filter(f => !f.hideInTable);

  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>${ic(ent.icon)} ${esc(ent.title)}</h3>
        <span class="badge badge-green" id="cnt">${rows.length}</span>
        <div class="spacer"></div>
        <div class="toolbar">
          <div class="search"><input id="q" placeholder="بحث…"></div>
          <button class="btn btn-primary btn-sm" id="add">${ic("plus")} إضافة</button>
        </div>
      </div>
      ${ent.pageNote ? `<div class="alert alert-green" style="margin:0 0 10px">${ent.pageNote}</div>` : ""}
      <div class="table-wrap">
        <table>
          <thead><tr>${cols.map(f => `<th>${esc(f.label)}</th>`).join("")}<th>إجراءات</th></tr></thead>
          <tbody id="rows"></tbody>
        </table>
      </div>
    </div>`;

  const draw = (filter) => {
    const q = (filter || "").trim().toLowerCase();
    const list = rows.filter(r => !q || cols.some(f => String(r[f.key] || "").toLowerCase().includes(q))
      || String(r.name || "").toLowerCase().includes(q));
    const tb = mount.querySelector("#rows");
    if (!list.length) {
      tb.innerHTML = `<tr><td colspan="${cols.length + 1}"><div class="empty">مفيش بيانات لسه — اضغط «إضافة»</div></td></tr>`;
      return;
    }
    tb.innerHTML = list.map(r => `<tr data-id="${esc(r.id)}">
      ${cols.map(f => `<td class="${f.type === "text" && f.key === "name" ? "wrap" : ""}">${cellValue(f, r)}</td>`).join("")}
      <td><div class="row-actions">
        <button class="icon-btn" data-edit title="تعديل">${ic("edit")}</button>
        <button class="icon-btn" data-del title="حذف">${ic("trash")}</button>
      </div></td></tr>`).join("");

    tb.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => openForm(key, rows.find(r => r.id === b.closest("tr").dataset.id)));
    tb.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      const id = b.closest("tr").dataset.id;
      if (!(await confirmBox("تأكيد حذف العنصر؟", "حذف"))) return;
      try { await deleteRow(ent.table, id); toast("تم الحذف"); draw(mount.querySelector("#q").value); mount.querySelector("#cnt").textContent = cacheGet(ent.table).length; }
      catch (e) { toast(e.message, "err"); }
    });
  };

  mount.querySelector("#q").oninput = (e) => draw(e.target.value);
  mount.querySelector("#add").onclick = () => openForm(key, null);
  draw("");
}

function openForm(key, row, after) {
  const ent = ENTITIES[key];
  const isNew = !row;
  const body = `${ent.formNote ? `<div class="alert alert-green" style="margin-bottom:10px">${ent.formNote}</div>` : ""}
    <div class="grid2">${ent.fields.filter(f => typeof f.compute !== "function").map(f => fieldInput(f, row ? row[f.key] : (f.type === "bool" ? true : ""))).join("")}</div>
    ${!S.online ? `<div class="alert alert-amber">أوفلاين — الحفظ هيتسجل محليًا ويتزامن لوحده لما النت يرجع.</div>` : ""}`;
  const m = modal({
    title: (isNew ? "إضافة " : "تعديل ") + ent.title.replace(/^ال/, ""),
    body,
    footer: `<button class="btn btn-ghost" data-cancel>إلغاء</button>
             <button class="btn btn-primary" data-save>حفظ</button>`
  });
  wireQuickAdds(m.body, ent.fields);
  m.foot.querySelector("[data-cancel]").onclick = m.close;
  m.foot.querySelector("[data-save]").onclick = async () => {
    const vals = formValues(m.body, ent.fields);
    const missing = ent.fields.filter(f => f.required && !vals[f.key]);
    if (missing.length) { toast("مطلوب: " + missing.map(f => f.label).join(", "), "err"); return; }
    try {
      await saveRow(ent.table, Object.assign({}, row || {}, vals), isNew);
      m.close(); toast(isNew ? "تمت الإضافة ✅" : "تم التعديل ✅");
      if (after) after(); else route();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* ربط أزرار الإضافة السريعة بحقول الاختيار في أي نموذج */
function wireQuickAdds(scope, fields) {
  (fields || []).forEach(f => {
    if (f.type !== "ref") return;
    const el = scope.querySelector(`[data-k="${f.key}"]`);
    if (el) addQuickBtn(el, f.ref);
  });
}
