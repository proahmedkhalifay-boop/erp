/* items.js — شاشة الأصناف: بيانات + باركودات + وحدات + فك باركود الميزان */
function renderItems(mount) {
  const rows = cacheGet("items");
  const cats = cacheGet("categories");
  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h3>${ic("box")} الأصناف</h3><span class="badge badge-green">${rows.length}</span>
        <div class="spacer"></div>
        <div class="toolbar">
          <div class="search"><input id="q" placeholder="بحث بالاسم أو الكود أو الباركود…"></div>
          <button class="btn btn-ghost btn-sm" id="items-export">تصدير Excel</button>
          <button class="btn btn-ghost btn-sm" id="items-import">استيراد</button>
          <button class="btn btn-ghost btn-sm" id="scale-test">${ic("barcode")} اختبار باركود الميزان</button>
          <button class="btn btn-primary btn-sm" id="add">${ic("plus")} صنف جديد</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>الصنف</th><th>الكود</th><th>القسم</th><th>المخزن</th>
            <th>شراء</th><th>بيع</th><th>باركودات</th><th>وحدات</th><th>حالة</th><th>إجراءات</th>
          </tr></thead>
          <tbody id="rows"></tbody>
        </table>
      </div>
    </div>`;

  const draw = (filter) => {
    const q = (filter || "").trim().toLowerCase();
    const bcs = cacheGet("item_barcodes");
    const ius = cacheGet("item_units");
    const list = rows.filter(r => {
      if (!q) return true;
      if ((r.name || "").toLowerCase().includes(q) || (r.code || "").toLowerCase().includes(q)) return true;
      return bcs.some(b => b.item_id === r.id && (b.barcode || "").includes(q));
    });
    const tb = mount.querySelector("#rows");
    if (!list.length) {
      tb.innerHTML = `<tr><td colspan="10"><div class="empty">مفيش أصناف — ابدأ بـ «صنف جديد»</div></td></tr>`;
      return;
    }
    tb.innerHTML = list.map(r => {
      const nb = bcs.filter(b => b.item_id === r.id).length;
      const nu = ius.filter(u => u.item_id === r.id).length;
      const nv = rows.filter(x => x.parent_item_id === r.id).length;
      const isVar = !!r.parent_item_id;
      return `<tr data-id="${esc(r.id)}">
        <td class="wrap">${isVar ? '<span class="muted">↳ </span>' : ""}<b>${esc(r.name)}</b>${nv ? ` <span class="badge badge-gray">${nv} متغير</span>` : ""}</td>
        <td>${esc(r.code || "—")}</td>
        <td>${esc(refName("categories", r.category_id))}</td>
        <td>${esc(refName("warehouses", r.default_warehouse_id))}</td>
        <td>${r.purchase_price == null ? "—" : money(r.purchase_price)}</td>
        <td><b>${money(r.sale_price)}</b></td>
        <td><span class="badge badge-gray">${nb}</span></td>
        <td><span class="badge badge-gray">${nu}</span></td>
        <td>${r.active ? '<span class="badge badge-green">مفعّل</span>' : '<span class="badge badge-gray">موقوف</span>'}</td>
        <td><div class="row-actions">
          <button class="icon-btn" data-open title="فتح">${ic("open")}</button>
          <button class="icon-btn" data-del title="حذف">${ic("trash")}</button>
        </div></td></tr>`;
    }).join("");

    tb.querySelectorAll("[data-open]").forEach(b => b.onclick = () =>
      openItem(b.closest("tr").dataset.id, () => draw(mount.querySelector("#q").value)));
    tb.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      const id = b.closest("tr").dataset.id;
      if (!(await confirmBox("حذف الصنف وباركوداته ووحداته؟", "حذف"))) return;
      try { await deleteRow("items", id); toast("تم الحذف"); route(); } catch (e) { toast(e.message, "err"); }
    });
  };

  mount.querySelector("#q").oninput = e => draw(e.target.value);
  mount.querySelector("#add").onclick = () => openItem(null, () => route());
  mount.querySelector("#items-export").onclick = () => {
    // اختيار الصيغة: إكسل أو CSV
    const m = modal({
      title: "تصدير الأصناف",
      body: `<p class="muted">اختار الصيغة اللي تحب تنزّل بيها الأصناف.</p>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button>
               <button class="btn btn-ghost" id="exp-csv">CSV (.csv)</button>
               <button class="btn btn-primary" id="exp-xls">Excel (.xls)</button>`
    });
    m.foot.querySelector("#exp-xls").onclick = () => { m.close(); itemExportExcel(); };
    m.foot.querySelector("#exp-csv").onclick = () => { m.close(); itemExportCsv(); };
  };
  mount.querySelector("#items-import").onclick = () => itemImport(() => renderItems(mount));
  mount.querySelector("#scale-test").onclick = scaleTest;
  draw("");
}

/* فك باركود الميزان */
function scaleTest() {
  const m = modal({
    title: "اختبار باركود الميزان",
    body: `<p class="muted">امسح باركود الميزان أو اكتبه — النظام هيفك كود الصنف والوزن ويحسب السعر.</p>
      <label class="field"><span>الباركود</span><input id="sc-bc" autofocus placeholder="مثال: 100012301250"></label>
      <div id="sc-out"></div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>`
  });
  const inp = m.body.querySelector("#sc-bc");
  inp.onkeydown = async (e) => {
    if (e.key !== "Enter") return;
    const out = m.body.querySelector("#sc-out");
    out.innerHTML = `<div class="alert alert-amber">جارٍ الفحص…</div>`;
    try {
      const r = await rpc("api_scale_parse", { p_barcode: inp.value.trim() });
      if (!r || !r.ok) {
        out.innerHTML = `<div class="alert alert-red">مش قادر أفك الباركود (${esc(r && r.error || "خطأ")})${r && r.item_code ? " — كود الصنف: " + esc(r.item_code) : ""}</div>`;
        return;
      }
      out.innerHTML = `<div class="alert alert-green">
        <div><b>${esc(r.name)}</b></div>
        <div>الكمية: <b>${num(r.qty, 3)} ${esc(r.unit || "")}</b> — السعر: <b>${money(r.price)}</b></div>
        <div class="muted">القيمة المقروءة من الباركود: ${num(r.raw, 3)}</div></div>`;
    } catch (err) {
      out.innerHTML = `<div class="alert alert-red">${esc(err.message)}</div>`;
    }
  };
}

/* شاشة الصنف: تبويبات بيانات / باركودات / وحدات */
function openItem(id, after) {
  const isNew = !id;
  const item = isNew ? { active: true } : cacheGet("items").find(r => r.id === id);
  if (!item) return;
  const ent = ENTITIES.items;

  const m = modal({
    title: isNew ? "صنف جديد" : item.name,
    wide: true,
    body: `<div class="tabs">
        <button class="tab active" data-tab="data">البيانات</button>
        <button class="tab" data-tab="bc" ${isNew ? "disabled" : ""}>الباركودات</button>
        <button class="tab" data-tab="un" ${isNew ? "disabled" : ""}>الوحدات والأسعار</button>
        <button class="tab" data-tab="vr" ${isNew ? "disabled" : ""}>المتغيرات</button>
      </div>
      <div id="tab-body"></div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>
             <button class="btn btn-primary" data-save>حفظ البيانات</button>`
  });

  const tabBody = m.body.querySelector("#tab-body");
  const showTab = (t) => {
    m.body.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === t));
    if (t === "data") {
      const priceKeys = ent.fields.filter(f => /price/i.test(f.key)).map(f => f.key);
      const canPrice = can("items.price");
      tabBody.innerHTML = `<div class="grid2">${ent.fields.map(f => fieldInput(f, item[f.key])).join("")}</div>
        ${canPrice ? "" : `<div class="alert alert-amber">مالكش صلاحية تعديل الأسعار — الأسعار معروضة للقراءة فقط.</div>`}
        ${!S.online ? `<div class="alert alert-amber">أوفلاين — التعديل هيتزامن لما النت يرجع.</div>` : ""}`;
      if (!canPrice) priceKeys.forEach(k => {
        const el = tabBody.querySelector(`[data-k="${k}"]`);
        if (el) { el.disabled = true; el.title = "مالكش صلاحية تعديل الأسعار"; }
      });
    } else if (t === "bc") renderBarcodes(tabBody, item, () => showTab("bc"));
    else if (t === "un") renderItemUnits(tabBody, item, () => showTab("un"));
    else renderVariants(tabBody, item, () => showTab("vr"));
  };

  m.body.querySelectorAll(".tab").forEach(b => b.onclick = () => { if (!b.disabled) showTab(b.dataset.tab); });

  m.foot.querySelector("[data-save]").onclick = async () => {
    const active = m.body.querySelector(".tab.active").dataset.tab;
    if (active !== "data") { showTab("data"); return; }
    const vals = formValues(tabBody, ent.fields);
    if (!can("items.price")) ent.fields.filter(f => /price/i.test(f.key)).forEach(f => delete vals[f.key]);
    const missing = ent.fields.filter(f => f.required && !vals[f.key]);
    if (missing.length) { toast("مطلوب: " + missing.map(f => f.label).join(", "), "err"); return; }
    try {
      const saved = await saveRow("items", Object.assign({}, isNew ? {} : item, vals), isNew);
      m.close(); toast(isNew ? "تمت إضافة الصنف ✅" : "تم الحفظ ✅");
      if (after) after(); else route();
    } catch (e) { toast(e.message, "err"); }
  };

  showTab("data");
}

function renderBarcodes(mount, item, redraw) {
  const list = cacheGet("item_barcodes").filter(b => b.item_id === item.id);
  const units = cacheGet("units");
  mount.innerHTML = `
    <div class="alert alert-green">الصنف الواحد يقبل أكتر من باركود: باركود ثابت من الشركة + باركودات الميزان المتغيرة.</div>
    <table><thead><tr><th>الباركود</th><th>النوع</th><th>الوحدة</th><th>أساسي</th><th></th></tr></thead>
      <tbody>${list.map(b => `<tr data-id="${esc(b.id)}">
        <td dir="ltr">${esc(b.barcode)}</td>
        <td>${b.kind === "scale" ? '<span class="badge badge-amber">ميزان</span>' : b.kind === "supplier" ? '<span class="badge badge-gray">مورد</span>' : '<span class="badge badge-green">ثابت</span>'}</td>
        <td>${esc(refName("units", b.unit_id))}</td>
        <td>${b.is_primary ? "✔" : ""}</td>
        <td><button class="icon-btn" data-del>🗑️</button></td></tr>`).join("") ||
        `<tr><td colspan="5"><div class="empty">مفيش باركودات</div></td></tr>`}</tbody></table>
    <div class="grid3" style="margin-top:12px">
      <label class="field"><span>باركود جديد</span><input id="nb-barcode" dir="ltr" placeholder="امسح أو اكتب"></label>
      <label class="field"><span>النوع</span><select id="nb-kind">
        <option value="fixed">ثابت</option><option value="scale">ميزان</option><option value="supplier">مورد</option></select></label>
      <label class="field"><span>الوحدة</span><select id="nb-unit"><option value="">—</option>
        ${units.map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join("")}</select></label>
    </div>
    <button class="btn btn-primary btn-sm" id="nb-add">${ic("plus")} إضافة باركود</button>`;

  mount.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    try { await deleteRow("item_barcodes", b.closest("tr").dataset.id); redraw(); toast("تم الحذف"); }
    catch (e) { toast(e.message, "err"); }
  });
  mount.querySelector("#nb-add").onclick = async () => {
    const barcode = mount.querySelector("#nb-barcode").value.trim();
    if (!barcode) { toast("اكتب الباركود", "err"); return; }
    const row = {
      item_id: item.id, barcode, kind: mount.querySelector("#nb-kind").value,
      unit_id: mount.querySelector("#nb-unit").value || null,
      is_primary: !cacheGet("item_barcodes").some(b => b.item_id === item.id)
    };
    try { await saveRow("item_barcodes", row, true); redraw(); toast("تمت الإضافة ✅"); }
    catch (e) { toast(e.message, "err"); }
  };
}

function renderItemUnits(mount, item, redraw) {
  const list = (cacheGet("item_units") || []).filter(u => u.item_id === item.id);
  const units = cacheGet("units") || [];
  const base = list.find(u => u.is_base) || list[0];
  const baseName = base ? refName("units", base.unit_id) : "—";
  const other = list.filter(u => u.id !== (base && base.id)).sort((a, b) => Number(a.factor) - Number(b.factor));

  // اقتراحات: وحدات المحل المستخدمة قبل كده + المعامل الشائع لكل واحدة
  const allIU = (cacheGet("item_units") || []);
  const usage = {};
  allIU.forEach(u => {
    const nm = refName("units", u.unit_id);
    if (!nm) return;
    usage[nm] = usage[nm] || { factors: {}, count: 0 };
    usage[nm].count++;
    const f = Number(u.factor || 1);
    usage[nm].factors[f] = (usage[nm].factors[f] || 0) + 1;
  });
  const suggest = Object.entries(usage).map(([nm, v]) => {
    const common = Object.entries(v.factors).sort((a, b) => b[1] - a[1])[0][0];
    return { name: nm, factor: Number(common), count: v.count };
  }).sort((a, b) => b.count - a.count);
  // وحدات قائمة المحل (شاشة الوحدات) تظهر كاقتراح حتى لو ما استخدمتش في صنف قبل كده
  (cacheGet("units") || []).forEach(u => {
    const nm = (u.name || "").trim();
    if (!nm || u.active === false) return;
    if (suggest.some(sg => sg.name.trim().toLowerCase() === nm.toLowerCase())) return;
    suggest.push({ name: nm, factor: 1, count: 0, fromList: true });
  });

  mount.innerHTML = `
    <div class="alert alert-green">
      <b>الوحدات خاصة بالصنف ده، وتقدر تعيد استخدام نفس الوحدة في أي عدد من الأصناف.</b>
      المعامل = كام من الوحدة الأساسية في الوحدة دي. اختار وحدة استخدمتها قبل كده من الاقتراحات وهيتعبّى المعامل الشائع تلقائيًا (وتقدر تعدّله).
      ممنوع بس تكرار نفس الاسم مرتين داخل نفس الصنف.
    </div>
    <div class="muted" style="font-size:12.5px;margin-bottom:8px">
      الوحدة الأساسية: <b>${esc(baseName)}</b>
      ${other.length ? " — " + other.map(u => "١ " + esc(refName("units", u.unit_id)) + " = " + num(u.factor, 3) + " " + esc(baseName)).join(" · ") : ""}
    </div>
    <div class="units-cards">
      ${list.length ? list.map(u => `<div class="unit-card" data-id="${esc(u.id)}">
        <div class="uc-head"><b>${esc(refName("units", u.unit_id))}</b>
          ${u.is_base ? '<span class="badge badge-green">أساسية</span>' : `<button class="btn btn-ghost btn-sm" data-setbase="${esc(u.id)}">تعيين أساسية</button>`}
        </div>
        <div class="uc-grid">
          <div><span class="muted">المعامل</span><b>${num(u.factor, 4)}</b></div>
          <div><span class="muted">سعر البيع</span><b>${u.sale_price == null ? "—" : money(u.sale_price)}</b></div>
          <div><span class="muted">سعر الشراء</span><b>${u.purchase_price == null ? "—" : money(u.purchase_price)}</b></div>
          <div><span class="muted">افتراضية للبيع</span><b>${u.is_default_sale ? "✔" : "—"}</b></div>
        </div>
        <button class="btn btn-ghost btn-sm" data-del>${ic("trash", 14)} حذف</button>
      </div>`).join("")
        : `<div class="empty">مفيش وحدات — أضف الوحدة الأساسية الأول</div>`}
    </div>

    <div class="grid3" style="margin-top:12px">
      <label class="field"><span>اسم الوحدة (اكتبه أو اختار من المستخدم قبل كده)</span>
        <input id="nu-name" list="unit-suggest" placeholder="كرتونة / بالته / دستة…" autocomplete="off">
        <datalist id="unit-suggest">${suggest.map(sg => `<option value="${esc(sg.name)}">${sg.fromList ? "من قائمة وحدات المحل" : "المعامل الشائع " + num(sg.factor, 3) + " — مستخدمة في " + sg.count + " صنف"}</option>`).join("")}</datalist>
        <small id="nu-note" class="muted" style="font-size:11px;line-height:1.6"></small>
      </label>
      <label class="field"><span>المعامل (كام ${esc(baseName)} في الوحدة دي)</span><input id="nu-factor" type="number" step="0.001" value="1"></label>
      <label class="field"><span>سعر البيع</span><input id="nu-sale" type="number" step="0.01" placeholder="اختياري"></label>
      <label class="field"><span>سعر الشراء</span><input id="nu-buy" type="number" step="0.01" placeholder="اختياري"></label>
    </div>
    <button class="btn btn-primary btn-sm" id="nu-add">${ic("plus")} إضافة وحدة</button>`;

  mount.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    try { await deleteRow("item_units", b.closest("tr").dataset.id); redraw(); toast("تم الحذف"); }
    catch (e) { toast(e.message, "err"); }
  });

  mount.querySelectorAll("[data-setbase]").forEach(b => b.onclick = async () => {
    try {
      const imp = await rpc("api_item_unit_base_impact", { p_item_unit: b.dataset.setbase });
      if (!imp || !imp.ok) throw new Error((imp && imp.message) || "تعذر الفحص");
      const hasImpact = imp.moves > 0 || Number(imp.stock_base_qty) !== 0;
      const msg = hasImpact
        ? `الصنف ده عليه ${imp.moves} حركة ورصيد ${num(imp.stock_base_qty, 3)} ${baseName}.\nلو عيّنت الوحدة دي أساسية: كل المعاملات هتتحول عليها، والرصيد هيبقى ${num(imp.stock_after, 3)} ${refName("units", (list.find(u => u.id === b.dataset.setbase) || {}).unit_id)} بدل ${num(imp.stock_base_qty, 3)} ${baseName}.\nتكمل؟`
        : "تعيين الوحدة دي كأساسية للصنف؟ (مفيش حركات ولا رصيد — آمن)";
      if (!(await confirmBox(msg, "تعيين كأساسية"))) return;
      const r = await rpc("api_item_unit_set_base", { p_item_unit: b.dataset.setbase, p_confirm: true });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التغيير");
      toast("الوحدة الأساسية اتغيّرت ✅");
      await refreshAll(["items", "item_units", "item_stock"]).catch(() => {});
      redraw();
    } catch (e) { toast(e.message, "err"); }
  });

  const nameInp = mount.querySelector("#nu-name");
  const factorInp = mount.querySelector("#nu-factor");
  const noteEl = mount.querySelector("#nu-note");
  const applySuggestion = () => {
    const nm = (nameInp.value || "").trim().toLowerCase();
    const hit = suggest.find(sg => sg.name.trim().toLowerCase() === nm);
    if (!noteEl) return;
    if (!nm) { noteEl.textContent = ""; return; }
    if (hit && hit.fromList && !allIU.some(u => (refName("units", u.unit_id) || "").trim().toLowerCase() === nm)) {
      noteEl.style.color = "";
      noteEl.textContent = "من قائمة وحدات المحل — حدد المعامل بتاعها في الصنف ده.";
      return;
    }
    if (hit) {
      if (!factorInp.dataset.touched && !hit.fromList) factorInp.value = hit.factor;
      const others = allIU.filter(u => u.item_id !== item.id && (refName("units", u.unit_id) || "").trim().toLowerCase() === nm)
        .map(u => Number(u.factor));
      const diff = [...new Set(others)].filter(f => Math.abs(f - Number(factorInp.value)) > 1e-9);
      noteEl.style.color = diff.length ? "#B45309" : "";
      noteEl.textContent = diff.length
        ? `تنبيه: نفس الوحدة معمولة بمعامل ${num(diff[0], 3)} في صنف تاني — هنا هتتسجل بمعامل ${num(factorInp.value, 3)} (مسموح).`
        : `الوحدة دي مستخدمة قبل كده في ${hit.count} صنف بمعامل ${num(hit.factor, 3)}.`;
    } else {
      noteEl.style.color = "";
      noteEl.textContent = nm ? "وحدة جديدة — هتتضاف لوحدات المحل كمان." : "";
    }
  };
  if (nameInp) { nameInp.oninput = applySuggestion; nameInp.onchange = applySuggestion; }
  if (factorInp) factorInp.oninput = () => { factorInp.dataset.touched = "1"; applySuggestion(); };

  mount.querySelector("#nu-add").onclick = async () => {
    const name = mount.querySelector("#nu-name").value.trim();
    if (!name) { toast("اكتب اسم الوحدة", "err"); return; }
    try {
      const r = await rpc("api_item_unit_add", { p: {
        item_id: item.id, unit_name: name,
        factor: Number(mount.querySelector("#nu-factor").value || 1),
        sale_price: mount.querySelector("#nu-sale").value || null,
        purchase_price: mount.querySelector("#nu-buy").value || null
      } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الإضافة");
      toast("اتضافت الوحدة ✅");
      mount.querySelector("#nu-name").value = "";
      await refreshAll(["items", "item_units", "units"]).catch(() => {});
      redraw();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* ================= متغيرات الصنف (SKU) ================= */
function renderVariants(mount, item, redraw) {
  const all = cacheGet("items") || [];
  const bcs = cacheGet("item_barcodes") || [];
  if (item.parent_item_id) {
    const parent = all.find(x => x.id === item.parent_item_id) || {};
    mount.innerHTML = `<div class="alert alert-green">الصنف ده متغير من <b>${esc(parent.name || "")}</b> — الخصائص: ${esc(item.variant_label || "")}. ليه باركود ومخزون وأسعار مستقلة.</div>`;
    return;
  }
  const kids = all.filter(x => x.parent_item_id === item.id);
  const bcOf = id => ((bcs.find(b => b.item_id === id && b.is_primary) || bcs.find(b => b.item_id === id) || {}).barcode || "—");
  let attrs = [{ name: "المقاس", values: "" }];

  const draw = () => {
    mount.innerHTML = `
      <div class="alert alert-green">المتغيرات بتخلي كل مقاس/لون/سعة <b>صنف مستقل</b> بباركود ومخزون وسعر خاص — وبيبيع في الكاشير عادي.</div>
      <div id="vr-list">${kids.length ? `<div class="table-wrap"><table>
        <thead><tr><th>المتغير</th><th>الكود</th><th>الباركود</th><th>سعر البيع</th><th></th></tr></thead>
        <tbody>${kids.map(k => `<tr>
          <td class="wrap"><b>${esc(k.name)}</b><div class="muted" style="font-size:12px">${esc(k.variant_label || "")}</div></td>
          <td dir="ltr">${esc(k.code || "—")}</td>
          <td dir="ltr">${esc(bcOf(k.id))}</td>
          <td>${money(k.sale_price)}</td>
          <td><button class="btn btn-ghost btn-sm" data-openv="${esc(k.id)}">فتح</button></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty">مفيش متغيرات لسه</div>`}</div>
      <h3 style="font-size:15px;margin:16px 0 8px">توليد متغيرات</h3>
      <div id="vr-attrs">${attrs.map((a, i) => `<div class="grid2" style="margin-bottom:8px">
          <label class="field"><span>الخاصية</span><input data-an="${i}" value="${esc(a.name)}" placeholder="المقاس / اللون / السعة"></label>
          <label class="field"><span>القيم (بفاصلة)</span><input data-av="${i}" value="${esc(a.values)}" placeholder="صغير, وسط, كبير"></label>
        </div>`).join("")}</div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="btn btn-ghost btn-sm" id="vr-addattr">+ خاصية تانية</button>
        <button class="btn btn-primary btn-sm" id="vr-gen">توليد المتغيرات</button>
      </div>`;
    mount.querySelectorAll("[data-an]").forEach(el => el.oninput = () => { attrs[+el.dataset.an].name = el.value; });
    mount.querySelectorAll("[data-av]").forEach(el => el.oninput = () => { attrs[+el.dataset.av].values = el.value; });
    mount.querySelectorAll("[data-openv]").forEach(b => b.onclick = () => openItem(b.dataset.openv, () => redraw()));
    mount.querySelector("#vr-addattr").onclick = () => { attrs.push({ name: "", values: "" }); draw(); };
    mount.querySelector("#vr-gen").onclick = async () => {
      const payload = attrs.filter(a => a.name.trim() && a.values.trim())
        .map(a => ({ name: a.name.trim(), values: a.values.split(/[,،]/).map(v => v.trim()).filter(Boolean) }));
      if (!payload.length) { toast("اكتب خاصية وقيمها الأول", "err"); return; }
      try {
        const r = await rpc("api_variants_generate", { p_parent: item.id, p_attrs: payload });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التوليد");
        toast("اتعمل " + r.created + " متغير" + (r.skipped ? " — " + r.skipped + " كان موجود" : "") + " ✅");
        await refreshAll(["items", "item_barcodes", "item_stock"]);
        renderVariants(mount, cacheGet("items").find(x => x.id === item.id) || item, redraw);
      } catch (e) { toast(e.message, "err"); }
    };
  };
  draw();
}
