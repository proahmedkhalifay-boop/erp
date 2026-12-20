/* assets.js — الأصول الثابتة والإهلاك */
async function renderAssets(mount) {
  mount.innerHTML = `<div class="panel">
    <div class="panel-head"><h3>${ic("buildings")} الأصول الثابتة والإهلاك</h3><div class="spacer"></div>
      <div class="toolbar">
        <button class="btn btn-primary btn-sm" id="as-add">+ أصل جديد</button>
        <button class="btn btn-ghost btn-sm" id="as-dep">إهلاك الشهر</button>
      </div></div>
    <div class="panel-body" style="padding:16px"><div id="as-out"><div class="empty">جارٍ التحميل…</div></div></div>
  </div>`;
  const draw = async () => {
    const out = mount.querySelector("#as-out");
    try {
      const r = await rpc("api_assets_list", {});
      if (!r || !r.ok) { out.innerHTML = `<div class="empty">${esc((r && r.message) || "تعذر التحميل")}</div>`; return; }
      const rows = r.rows || [];
      const active = rows.filter(x => x.status === "active");
      const totals = {
        cost: active.reduce((s, x) => s + Number(x.cost), 0),
        dep: active.reduce((s, x) => s + Number(x.depreciated), 0),
        book: active.reduce((s, x) => s + Number(x.book_value), 0)
      };
      out.innerHTML = `<div class="cards" style="margin-bottom:12px">
          <div class="card"><div class="stat"><span class="label">تكلفة الأصول</span><span class="value">${money(totals.cost)}</span></div></div>
          <div class="card"><div class="stat"><span class="label">مجمع الإهلاك</span><span class="value">${money(totals.dep)}</span></div></div>
          <div class="card"><div class="stat"><span class="label">القيمة الدفترية</span><span class="value">${money(totals.book)}</span></div></div>
        </div>
        <div class="table-wrap" style="max-height:none"><table>
          <thead><tr><th>الأصل</th><th class="col-opt">الشراء</th><th>التكلفة</th><th class="col-opt">إهلاك شهري</th><th>مجمع الإهلاك</th><th>القيمة الدفترية</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${rows.map(x => `<tr data-id="${esc(x.id)}">
            <td><b>${esc(x.name)}</b><div class="muted" style="font-size:11px">${esc(x.category || "")} ${x.life_months ? "— " + x.life_months + " شهر" : ""}</div></td>
            <td class="col-opt" dir="ltr">${esc(x.purchase_date || "")}</td>
            <td>${money(x.cost)}</td>
            <td class="col-opt">${money(x.monthly)}</td>
            <td>${money(x.depreciated)}</td>
            <td><b>${money(x.book_value)}</b></td>
            <td>${x.status === "active" ? '<span class="badge badge-green">قائم</span>' : '<span class="badge badge-gray">مستبعد</span>'}</td>
            <td>${x.status === "active" ? `<button class="btn btn-ghost btn-sm" data-dispose>استبعاد/بيع</button>` : ""}</td>
          </tr>`).join("") || `<tr><td colspan="8"><div class="empty">مفيش أصول مسجلة</div></td></tr>`}</tbody>
        </table></div>`;
      out.querySelectorAll("[data-dispose]").forEach(b => b.onclick = () => {
        const id = b.closest("tr").dataset.id;
        const asset = rows.find(x => x.id === id);
        const amount = prompt(`قيمة البيع/الاستبعاد لـ «${asset.name}» (اكتب 0 لو استبعاد بدون مقابل):`, "0");
        if (amount === null) return;
        rpc("api_asset_dispose", { p_asset_id: id, p_amount: Number(amount || 0) }).then(r2 => {
          if (!r2 || !r2.ok) { toast((r2 && r2.message) || "تعذر الاستبعاد", "err"); return; }
          toast("اتسجل الاستبعاد ✅"); draw();
        }).catch(e => toast(e.message, "err"));
      });
    } catch (e) { out.innerHTML = `<div class="empty">تعذر التحميل: ${esc(e.message)}</div>`; }
  };
  mount.querySelector("#as-add").onclick = () => assetForm(draw);
  mount.querySelector("#as-dep").onclick = async () => {
    const m = prompt("إهلاك أي شهر؟ (YYYY-MM)", new Date().toISOString().slice(0, 7));
    if (!m) return;
    const r = await rpc("api_asset_depreciate", { p_month: m + "-01" });
    if (!r || !r.ok) { toast((r && r.message) || "تعذر الإهلاك", "err"); return; }
    toast(r.count ? `اتعمل إهلاك ${r.count} أصل بإجمالي ${money(r.total)} ✅` : "مفيش أصول محتاجة إهلاك الشهر ده");
    draw();
  };
  draw();
}

function assetForm(after) {
  const m = modal({
    title: "أصل جديد",
    wide: true,
    body: `<div class="grid3">
        <label class="field"><span>اسم الأصل *</span><input id="as-name" placeholder="مثال: ثلاجة عرض"></label>
        <label class="field"><span>كود</span><input id="as-code" dir="ltr"></label>
        <label class="field"><span>التصنيف</span><input id="as-cat" placeholder="أجهزة / أثاث / سيارات"></label>
        <label class="field"><span>تاريخ الشراء</span><input id="as-date" type="date" lang="ar-EG" value="${new Date().toLocaleDateString("en-CA")}"></label>
        <label class="field"><span>التكلفة *</span><input id="as-cost" type="number" step="0.01" value="0"></label>
        <label class="field"><span>قيمة الإنقاذ</span><input id="as-salvage" type="number" step="0.01" value="0"></label>
        <label class="field"><span>العمر (شهور)</span><input id="as-life" type="number" value="60"></label>
        <label class="field"><span>الدفع من</span><select id="as-paid"><option value="cash">الخزينة</option><option value="bank">البنك</option></select></label>
        <label class="field"><span>ملاحظات</span><input id="as-note"></label>
      </div>
      <p class="muted" style="font-size:12px">شراء الأصل بيتسجل قيد: أصول ثابتة (مدين) / الخزينة (دائن)، والإهلاك الشهري: مصروف إهلاك / مجمع إهلاك.</p>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="as-save">حفظ</button>`
  });
  m.foot.querySelector("#as-save").onclick = async () => {
    const payload = {
      name: m.body.querySelector("#as-name").value.trim(),
      code: m.body.querySelector("#as-code").value.trim() || null,
      category: m.body.querySelector("#as-cat").value.trim() || null,
      purchase_date: m.body.querySelector("#as-date").value,
      cost: Number(m.body.querySelector("#as-cost").value || 0),
      salvage_value: Number(m.body.querySelector("#as-salvage").value || 0),
      life_months: Number(m.body.querySelector("#as-life").value || 60),
      paid_from: m.body.querySelector("#as-paid").value,
      note: m.body.querySelector("#as-note").value
    };
    if (!payload.name) { toast("اسم الأصل مطلوب", "err"); return; }
    try {
      const r = await rpc("api_asset_save", { p: payload });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الحفظ", "err"); return; }
      m.close(); toast("اتحفظ الأصل ✅"); after && after();
    } catch (e) { toast(e.message, "err"); }
  };
}
