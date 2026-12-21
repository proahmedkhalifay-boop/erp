/* admin.js — لوحة الأدمن الأعلى: المحلات، المستخدمين، الباقات */
const PERMS = [
  ["pos.sell", "بيع في الكاشير"],
  ["returns.sale", "مرتجع بيع"],
  ["purchases.create", "فاتورة مشتريات"],
  ["returns.purchase", "مرتجع شراء"],
  ["reports.view", "عرض التقارير"],
  ["items.price", "تعديل الأسعار"],
  ["stocktake.do", "الجرد"],
  ["cash.vouchers", "الخزينة والسندات"],
  ["docs.edit", "تعديل/إلغاء المستندات"],
  ["settings.manage", "الإعدادات"]
];
const PRESETS = {
  cashier: { label: "كاشير", perms: ["pos.sell", "returns.sale"] },
  warehouse: { label: "أمين مخزن", perms: ["purchases.create", "returns.purchase", "stocktake.do"] },
  accountant: { label: "محاسب", perms: ["reports.view", "cash.vouchers", "docs.edit"] }
};
const ROLE_PRESET = { cashier: "cashier", warehouse: "warehouse", accountant: "accountant", store_manager: null };

function permBoxes(selected, prefix) {
  return PERMS.map(([k, label]) => `<label style="display:flex;gap:6px;align-items:center;font-size:13px;margin:2px 0">
    <input type="checkbox" data-perm="${k}" ${selected[k] ? "checked" : ""}> ${esc(label)}</label>`).join("");
}
async function renderAdminStores(mount) {
  mount.innerHTML = `<div class="panel"><div class="panel-body" style="padding:16px"><div class="muted">جارٍ التحميل…</div></div></div>`;
  let data = null;
  try {
    const r = await rpc("api_admin_stores_summary", {});
    if (r && r.ok) data = r;
  } catch (e) { /* أوفلاين */ }
  if (!data) { mount.innerHTML = `<div class="alert alert-amber">محتاج نت لجلب بيانات المحلات</div>`; return; }
  const rows = data.rows || [];
  const st = LS.get("sm.storeFilter", { q: "", status: "all" });

  const statusOf = (x) => {
    if (x.status === "suspended") return ["موقوف", "badge-red"];
    if (x.days_left == null) return ["نشط", "badge-green"];
    if (x.days_left < 0) return ["منتهي", "badge-red"];
    if (x.days_left <= 30) return ["قرب يخلص", "badge-amber"];
    return ["نشط", "badge-green"];
  };

  const draw = () => {
    const q = (st.q || "").toLowerCase();
    const list = rows.filter(x => {
      if (st.status !== "all") {
        const key = statusOf(x)[0];
        if (st.status === "active" && key !== "نشط") return false;
        if (st.status === "expiring" && key !== "قرب يخلص") return false;
        if (st.status === "expired" && key !== "منتهي") return false;
        if (st.status === "suspended" && key !== "موقوف") return false;
      }
      if (!q) return true;
      return [x.name, x.code, x.owner_name, x.owner_email, x.owner_phone].filter(Boolean).some(v => String(v).toLowerCase().includes(q));
    });
    mount.innerHTML = `
      <div class="cards">
        <div class="card stat"><span class="label">إجمالي المحلات</span><span class="value">${data.count}</span><span class="hint">على النظام</span></div>
        <div class="card stat"><span class="label">نشطة</span><span class="value">${data.active}</span><span class="hint">اشتراك ساري</span></div>
        <div class="card stat"><span class="label">قرب تنتهي</span><span class="value">${data.expiring}</span><span class="hint">أقل من ٣٠ يوم</span></div>
        <div class="card stat"><span class="label">منتهية</span><span class="value">${data.expired}</span><span class="hint">محتاجة تجديد</span></div>
        <div class="card stat"><span class="label">إيراد الاشتراكات</span><span class="value">${money(data.revenue)}</span><span class="hint">إجمالي المسجل</span></div>
      </div>
      ${data.expiring ? `<div class="alert alert-amber">${ic("alert")} ${data.expiring} محل اشتراكه هيخلص خلال ٣٠ يوم — راجعهم قبل ما يتوقفوا.</div>` : ""}
      <div class="panel">
        <div class="panel-head"><h3>${ic("buildings")} سجل المحلات والاشتراكات</h3><div class="spacer"></div>
          <div class="toolbar">
            <div class="search"><input id="adm-q" placeholder="بحث بالاسم/الكود/صاحب المحل/الإيميل…" value="${esc(st.q || "")}"></div>
            <select id="adm-filter" style="min-width:150px">
              <option value="all" ${st.status === "all" ? "selected" : ""}>كل الحالات</option>
              <option value="active" ${st.status === "active" ? "selected" : ""}>نشط</option>
              <option value="expiring" ${st.status === "expiring" ? "selected" : ""}>قرب يخلص</option>
              <option value="expired" ${st.status === "expired" ? "selected" : ""}>منتهي</option>
              <option value="suspended" ${st.status === "suspended" ? "selected" : ""}>موقوف</option>
            </select>
            <button class="btn btn-ghost btn-sm" id="refresh">${ic("refresh")} تحديث</button>
            <button class="btn btn-primary btn-sm" id="add-store">${ic("plus")} محل جديد</button>
          </div></div>
        <div class="table-wrap"><table class="tbl-sticky-actions">
          <thead><tr><th>المحل</th><th>الباقة</th><th>صاحب المحل</th><th class="col-opt">الإيميل</th><th class="col-opt">التليفون</th><th>من</th><th>إلى</th><th>الباقي</th><th>التكلفة</th><th>المتبقي</th><th>الدعم</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${list.map(x => {
            const [label, cls] = statusOf(x);
            const sup = x.support_status === "pending" ? "معلّق" : x.support_status === "late" ? "متأخر" : "تمام";
            return `<tr data-id="${esc(x.id)}">
              <td class="wrap"><b>${esc(x.name)}</b><div class="muted" style="font-size:12px">${esc(x.code)} · ${x.users} مستخدم</div></td>
              <td class="wrap">${esc(x.plan_name || "—")}</td>
              <td>${esc(x.owner_name || "—")}</td>
              <td class="col-opt" dir="ltr" style="font-size:12px">${esc(x.owner_email || "—")}</td>
              <td class="col-opt" dir="ltr">${esc(x.owner_phone || "—")}</td>
              <td>${esc(x.sub_start || "—")}</td>
              <td>${esc(x.sub_end || "—")}</td>
              <td>${x.days_left == null ? "—" : (x.days_left < 0 ? "منتهي" : x.days_left + " يوم")}</td>
              <td>${money(x.sub_price)}</td>
              <td>${Number(x.remaining || 0) > 0 ? `<b style="color:#B45309">${money(x.remaining)}</b>` : `<span class="badge badge-green">مسدد</span>`}</td>
              <td>${sup}</td>
              <td><span class="badge ${cls}">${label}</span></td>
              <td><div class="row-actions">
                <button class="btn btn-ghost btn-sm" data-open>فتح</button>
                <button class="btn btn-ghost btn-sm" data-edit>تعديل</button>
                <button class="icon-btn" data-users title="المستخدمين">${ic("user")}</button>
                <button class="icon-btn" data-settings title="إعدادات المحل">${ic("settings")}</button>
                <button class="btn btn-ghost btn-sm" data-toggle title="${x.status === "suspended" ? "يرجع المحل يشتغل تاني" : "يقفل الدخول والبيانات تفضل محفوظة"}">${x.status === "suspended" ? "تفعيل" : "تعطيل"}</button>
                <button class="btn btn-danger btn-sm" data-del title="حذف المحل نهائيًا">حذف</button>
              </div></td></tr>`;
          }).join("") || `<tr><td colspan="13"><div class="empty">مفيش محلات مطابقة</div></td></tr>`}</tbody>
        </table></div>
      </div>`;

    const q1 = mount.querySelector("#adm-q"), f1 = mount.querySelector("#adm-filter");
    q1.oninput = () => { st.q = q1.value; LS.set("sm.storeFilter", st); draw(); };
    f1.onchange = () => { st.status = f1.value; LS.set("sm.storeFilter", st); draw(); };
    mount.querySelector("#refresh").onclick = () => renderAdminStores(mount);
    mount.querySelector("#add-store").onclick = () => openStoreForm(() => renderAdminStores(mount));
    mount.querySelectorAll("[data-open]").forEach(b => b.onclick = () => {
      LS.set("sm.adminStore", b.closest("tr").dataset.id);
      location.hash = "#/admin-store/" + b.closest("tr").dataset.id;
    });
    mount.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => openStoreEdit(rows.find(x => x.id === b.closest("tr").dataset.id), () => renderAdminStores(mount)));
    mount.querySelectorAll("[data-settings]").forEach(b => b.onclick = () => {
      LS.set("sm.adminStore", b.closest("tr").dataset.id);
      location.hash = "#/settings";
    });
    mount.querySelectorAll("[data-users]").forEach(b => b.onclick = () => openUsers(b.closest("tr").dataset.id));
    mount.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => {
      const sid = b.closest("tr").dataset.id;
      const x = rows.find(r => r.id === sid);
      const next = x.status === "suspended" ? "active" : "suspended";
      const msg = next === "suspended"
        ? `تعطيل «${x.name}»؟ الدخول هيتقفل لكل مستخدميه، وكل البيانات تفضل محفوظة وترجع بأي وقت.`
        : `تفعيل «${x.name}»؟ هيقدر يستخدم النظام تاني بكل بياناته.`;
      if (!(await confirmBox(msg, next === "suspended" ? "تعطيل" : "تفعيل"))) return;
      try {
        const r = await rpc("api_admin_store_set_status", { p_store: sid, p_status: next });
        if (!r || !r.ok) throw new Error((r && r.message) || "تعذر التحديث");
        toast(next === "suspended" ? "المحل اتعطّل — البيانات محفوظة" : "المحل اتفعّل ✅");
        renderAdminStores(mount);
      } catch (e) { toast(e.message, "err"); }
    });
    mount.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
      const x = rows.find(r => r.id === b.closest("tr").dataset.id);
      openStoreDelete(x, () => renderAdminStores(mount));
    });
  };
  draw();
}

/* حذف محل نهائيًا — تأكيد قوي بكتابة كود المحل */
function openStoreDelete(x, after) {
  const m = modal({
    title: "حذف محل نهائيًا — " + x.name,
    body: `<div class="alert alert-red" style="margin-bottom:10px">
        <b>تحذير:</b> الحذف بيمسح <b>كل</b> بيانات المحل نهائيًا ومش بيرجع:
        الأصناف والمخزون، الفواتير والمبيعات والمشتريات والمرتجعات، القيود والحسابات،
        الشيكات والرواتب والأصول، المستخدمين والصلاحيات، والإعدادات.
      </div>
      <p class="muted" style="margin:0 0 10px">لو عايز تقفله مؤقتًا من غير ما تمسح حاجة، استخدم «تعطيل» بدل الحذف.</p>
      <label class="field"><span>اكتب كود المحل <b dir="ltr">${esc(x.code)}</b> للتأكيد *</span>
        <input id="del-code" dir="ltr" placeholder="${esc(x.code)}" autocomplete="off"></label>
      <div id="del-err" class="muted" style="font-size:12px;margin-top:6px"></div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button>
             <button class="btn btn-danger" id="del-go" disabled>حذف نهائي</button>`
  });
  const input = m.body.querySelector("#del-code");
  const go = m.foot.querySelector("#del-go");
  input.oninput = () => { go.disabled = input.value.trim().toLowerCase() !== String(x.code || "").trim().toLowerCase(); };
  go.onclick = async () => {
    go.disabled = true; go.textContent = "جارٍ الحذف…";
    try {
      const r = await rpc("api_admin_store_delete", { p_store: x.id, p_code: input.value.trim() });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحذف");
      const left = r.leftovers && Object.keys(r.leftovers).length;
      toast(left ? "اتمسح المحل — فيه صفوف محتاجة مراجعة" : "اتمسح المحل وكل بياناته ✅");
      m.close(); after && after();
    } catch (e) { toast(e.message, "err"); go.disabled = false; go.textContent = "حذف نهائي"; }
  };
}

/* تعديل بيانات الاشتراك والدعم */
async function openStoreEdit(x, after) {
  let det = null;
  try { det = await rpc("api_store_detail", { p_store: x.id }); } catch (e) {}
  const m = modal({
    title: "تعديل بيانات " + x.name,
    wide: true,
    body: `<div class="grid3">
        <label class="field"><span>اسم المحل</span><input data-k="name" value="${esc(x.name || "")}"></label>
        <label class="field"><span>كود المحل <small class="muted">(إنجليزي/أرقام)</small></span><input data-k="code" dir="ltr" maxlength="20" value="${esc(x.code || "")}"></label>
        <label class="field"><span>اسم الباقة</span><input data-k="plan_name" list="plan-suggest" value="${esc((det && det.current && det.current.plan_name) || x.plan_name || "")}">${planSuggestions(cacheGet("plans") || [])}</label>
        <label class="field"><span>سعر الباقة</span><input data-k="plan_price" type="number" step="0.01" value="${det && det.current ? Number(det.current.price) : Number(x.sub_price || 0)}"></label>
        <label class="field"><span>اسم صاحب المحل</span><input data-k="owner_name" value="${esc(x.owner_name || "")}"></label>
        <label class="field"><span>إيميل صاحب المحل</span><input data-k="owner_email" dir="ltr" value="${esc(x.owner_email || "")}"></label>
        <label class="field"><span>رقم التليفون</span><input data-k="owner_phone" dir="ltr" value="${esc(x.owner_phone || "")}"></label>
        <label class="field"><span>بداية الاشتراك</span><input data-k="sub_start" type="date" value="${esc(x.sub_start || "")}"></label>
        <label class="field"><span>نهاية الاشتراك</span><input data-k="sub_end" type="date" value="${esc(x.sub_end || "")}"></label>
        <label class="field"><span>تكلفة الاشتراك</span><input data-k="sub_price" type="number" step="0.01" value="${esc(x.sub_price || 0)}"></label>
        <label class="field"><span>حالة الدعم الفني</span><select data-k="support_status">
          <option value="ok" ${x.support_status === "ok" ? "selected" : ""}>تمام</option>
          <option value="pending" ${x.support_status === "pending" ? "selected" : ""}>فيه طلب معلّق</option>
          <option value="late" ${x.support_status === "late" ? "selected" : ""}>متأخر</option></select></label>
        <label class="field"><span>حالة المحل</span><select data-k="status">
          <option value="active" ${x.status === "active" ? "selected" : ""}>نشط</option>
          <option value="trial" ${x.status === "trial" ? "selected" : ""}>تجريبي</option>
          <option value="suspended" ${x.status === "suspended" ? "selected" : ""}>موقوف</option></select></label>
      </div>
      <label class="field"><span>ملاحظات الدعم الفني</span><input data-k="support_notes" value="${esc(x.support_notes || "")}" placeholder="مثال: طلب إضافة فرع جديد — اتكلمنا ٢٠/١٢"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ</button>`
  });
  m.foot.querySelector("[data-save]").onclick = async () => {
    const payload = { id: x.id };
    m.body.querySelectorAll("[data-k]").forEach(el => payload[el.dataset.k] = el.value);
    try {
      const r = await rpc("api_admin_store_save", { p: payload });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      const cur = det && det.current;
      const planName = (m.body.querySelector('[data-k="plan_name"]') || {}).value;
      const planPrice = (m.body.querySelector('[data-k="plan_price"]') || {}).value;
      if (planName && planName.trim()) {
        await rpc("api_store_subscription_save", { p: {
          id: cur ? cur.id : null, store_id: x.id, plan_name: planName.trim(),
          start_date: cur ? cur.start_date : new Date().toLocaleDateString("en-CA"),
          end_date: cur ? cur.end_date : (payload.sub_end || null),
          price: Number(planPrice || 0), initial_payment: 0, note: cur ? cur.note : "من شاشة التعديل"
        } }).catch(() => {});
      }
      toast("اتحفظ ✅"); m.close(); after && after();
    } catch (e) { toast(e.message, "err"); }
  };
}

async function openStoreForm(after) {
  let plans = (cacheGet("plans") || []).slice();
  if (!plans.length) {
    try { plans = await rest("plans", { order: "price_monthly.asc" }); } catch (e) { plans = []; }
  }
  const defPlan = plans.find(p => String(p.name || "").includes("احتراف")) || plans[0] || null;
  const planDesc = (p) => p ? `${p.name}: لحد ${p.max_users} مستخدم و${p.max_warehouses} مخزن — ${p.max_warehouses > 1 ? "مناسبة لأكتر من فرع" : "مناسبة لفرع واحد"}` : "مفيش باقات متاحة";
  const m = modal({
    title: "محل جديد",
    body: `<div class="grid2">
        <label class="field"><span>اسم المحل *</span><input data-k="name" placeholder="سوبر ماركت …"></label>
        <label class="field"><span>كود المحل * <small class="muted">(حروف إنجليزي وأرقام — بيتولد تلقائي)</small></span>
          <input data-k="code" dir="ltr" maxlength="20" placeholder="SM003" autocomplete="off">
          <small id="code-hint" class="muted" style="font-size:11px"></small></label>
        <label class="field"><span>اسم المالك</span><input data-k="owner_name"></label>
        <label class="field"><span>تليفون</span><input data-k="phone" dir="ltr"></label>
        <label class="field" style="grid-column:1/-1"><span>العنوان</span><input data-k="address"></label>
        <label class="field"><span>اسم الباقة * <small class="muted">(اكتبه بنفسك)</small></span>
          ${planSuggestions(plans)}
          <input data-k="plan_name" list="plan-suggest" value="${esc(defPlan ? defPlan.name : "")}" placeholder="مثال: الاحترافية">
          <small id="plan-hint" class="muted" style="font-size:11px;line-height:1.5">${esc(planDesc(defPlan))}</small></label>
        <label class="field"><span>سعر الباقة</span><input data-k="plan_price" type="number" step="0.01" value="0"></label>
        <label class="field"><span>المدفوع الآن</span><input data-k="plan_paid" type="number" step="0.01" value="0"></label>
        <label class="field"><span>ينتهي في</span>
          <input data-k="subscription_end" type="date" lang="ar-EG">
          <div class="row-actions" style="margin-top:6px;gap:6px">
            <button type="button" class="btn btn-ghost btn-sm" data-addmon="1">+ شهر</button>
            <button type="button" class="btn btn-ghost btn-sm" data-addmon="3">+ ٣ شهور</button>
            <button type="button" class="btn btn-ghost btn-sm" data-addmon="12">+ سنة</button>
          </div>
        </label>
      </div>
      <div class="alert alert-green">هيتعمل للمحل تلقائيًا: إعداداته + شجرة حسابات جاهزة (٣٠ حساب) + خزينة رئيسية + حسابات الشيكات + مخزن رئيسي + وحدات أساسية + مدير محل.</div>
      <div class="grid2">
        <label class="field"><span>يوزر المدير *</span><input data-k="mgr_user" placeholder="manager"></label>
        <label class="field"><span>باسورد المدير *</span><input data-k="mgr_pass" placeholder="6 أحرف على الأقل"></label>
      </div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>إنشاء المحل</button>`
  });
  const endInp = m.body.querySelector('[data-k="subscription_end"]');
  if (endInp) {
    m.body.querySelectorAll("[data-addmon]").forEach(b => b.onclick = () => {
      const base = endInp.value ? new Date(endInp.value + "T00:00:00") : new Date();
      base.setMonth(base.getMonth() + Number(b.dataset.addmon));
      endInp.value = base.toLocaleDateString("en-CA"); endInp.dispatchEvent(new Event("input"));
    });
  }
  const planInp = m.body.querySelector('[data-k="plan_name"]');
  const planHint = m.body.querySelector("#plan-hint");
  if (planInp && planHint) {
    const upd = () => {
      const p = plans.find(x => x.name === planInp.value.trim());
      planHint.textContent = p ? planDesc(p) : (planInp.value.trim() ? "باقة مخصصة — الحدود هتتظبط يدوي" : planDesc(defPlan));
    };
    planInp.oninput = upd;
  }
  const codeInp = m.body.querySelector('[data-k="code"]');
  const hint = m.body.querySelector("#code-hint");
  const CODE_RE = /^[A-Z0-9_]{2,20}$/;
  const setHint = (msg, bad) => { if (hint) { hint.textContent = msg; hint.style.color = bad ? "#B91C1C" : ""; } };
  if (codeInp) {
    codeInp.oninput = () => {
      const clean = codeInp.value.toUpperCase().replace(/[^A-Z0-9_]/g, "");
      if (clean !== codeInp.value) codeInp.value = clean;
      if (!clean) setHint("سيبها فاضية والنظام هيقترح كود تلقائي (SM00x)");
      else if (!CODE_RE.test(clean)) setHint("لازم حرفين على الأقل — إنجليزي وأرقام وشرطة سفلية بس", true);
      else setHint("كود صحيح ✅");
    };
    rpc("api_next_store_code", {}).then(r => {
      if (typeof r === "string") { codeInp.value = r.toUpperCase(); setHint("الكود المقترح — تقدر تغيّره"); }
      else if (r && r.api_next_store_code) { codeInp.value = String(r.api_next_store_code).toUpperCase(); setHint("الكود المقترح — تقدر تغيّره"); }
    }).catch(() => {});
  }
  m.foot.querySelector("[data-save]").onclick = async () => {
    const g = k => { const el = m.body.querySelector(`[data-k="${k}"]`); return el ? el.value.trim() : ""; };
    if (!g("name")) { toast("اسم المحل مطلوب", "err"); return; }
    if (g("code") && !/^[A-Z0-9_]{2,20}$/.test(g("code"))) {
      toast("كود المحل لازم يكون حروف إنجليزي وأرقام وشرطة سفلية بس (٢ إلى ٢٠ حرف)", "err"); return;
    }
    if (g("mgr_pass").length < 6) { toast("باسورد المدير 6 أحرف على الأقل", "err"); return; }
    try {
      const chosenPlan = plans.find(x => x.name === g("plan_name")) || defPlan || plans[0] || null;
      const r = await rpc("api_create_store", {
        p_code: g("code"), p_name: g("name"), p_owner_name: g("owner_name") || null,
        p_phone: g("phone") || null, p_address: g("address") || null,
        p_plan_id: chosenPlan ? chosenPlan.id : null, p_manager_username: g("mgr_user") || null,
        p_manager_password: g("mgr_pass") || null
      });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر إنشاء المحل", "err"); return; }
      await rpc("api_store_subscription_save", { p: {
        store_id: r.store_id, plan_name: g("plan_name") || (chosenPlan ? chosenPlan.name : "الباقة الأساسية"),
        start_date: new Date().toLocaleDateString("en-CA"), end_date: g("subscription_end") || null,
        price: Number(g("plan_price") || 0), initial_payment: Number(g("plan_paid") || 0), note: "فترة أولى"
      } }).catch(() => {});
      if (g("subscription_end")) {
        await saveRow("stores", { id: r.store_id, subscription_end: g("subscription_end") }, false).catch(() => {});
      }
      m.close(); toast("تم إنشاء المحل ✅");
      // بيانات الدخول اللي صاحب المحل يسلمها للمدير — تظهر مرة واحدة بعد الإنشاء
      modal({
        title: "تم إنشاء المحل — بيانات الدخول",
        body: `<div class="alert alert-green" style="margin-bottom:10px">المحل <b>${esc(g("name"))}</b> اتسجل بكود <b dir="ltr">${esc(r.code || g("code"))}</b></div>
          <table class="table"><tbody>
            <tr><td>كود المحل</td><td><b dir="ltr">${esc(r.code || g("code"))}</b></td></tr>
            <tr><td>اسم المستخدم (مدير)</td><td><b dir="ltr">${esc(g("mgr_user") || "—")}</b></td></tr>
            <tr><td>كلمة السر (مدير)</td><td><b dir="ltr">${esc(g("mgr_pass") || "—")}</b></td></tr>
          </tbody></table>
          <p class="muted" style="margin-top:8px">سلّم البيانات دي للمدير، وقوله يغيّر كلمة السر من أول دخول.</p>`,
        footer: `<button class="btn btn-primary" data-close>تمام</button>`
      });
      await refreshAll(["stores", "app_users", "warehouses", "units", "store_settings"]);
      if (after) after(); else route();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* شاشة المستخدمين كصفحة (المودال بيفتح للتعديل والإضافة) */
async function renderUsersScreen(mount) {
  try { await refreshAll(["app_users"]); } catch (e) {}
  const me = S.session.user;
  const sid = me.role === "super_admin" ? null : (S.session.store ? S.session.store.id : null);
  const users = (cacheGet("app_users") || []).filter(u => sid ? u.store_id === sid : u.store_id === null);
  // مدير المحل مش بيقرا جدول المحلات، فاسم المحل بنجيبه من الجلسة
  const store = (sid && S.session.store && S.session.store.id === sid)
    ? S.session.store
    : (cacheGet("stores") || []).find(s => s.id === sid);
  mount.innerHTML = `<div class="panel">
    <div class="panel-head"><h3>المستخدمين${store ? " — " + esc(store.name) : " (أدمن أعلى)"}</h3><div class="spacer"></div>
      <button class="btn btn-primary btn-sm" id="usr-open">+ إدارة / إضافة مستخدم</button></div>
    <div class="panel-body" style="padding:0">
      <div class="table-wrap"><table>
        <thead><tr><th>الاسم</th><th>اليوزر</th><th class="col-opt">الدور</th><th class="col-opt">آخر دخول</th><th>الحالة</th><th></th></tr></thead>
        <tbody>${users.map(u => `<tr>
          <td><b>${esc(u.full_name)}</b></td><td dir="ltr">${esc(u.username)}</td>
          <td class="col-opt">${esc(ROLE_LABELS[u.role] || u.role)}</td>
          <td class="col-opt">${u.last_login_at ? esc(String(u.last_login_at).slice(0, 16).replace("T", " ")) : "—"}</td>
          <td>${u.active ? '<span class="badge badge-green">مفعّل</span>' : '<span class="badge badge-gray">موقوف</span>'}</td>
          <td><button class="btn btn-ghost btn-sm" data-edit>تعديل</button></td></tr>`).join("")
          || `<tr><td colspan="6"><div class="empty">مفيش مستخدمين</div></td></tr>`}</tbody></table></div>
    </div></div>`;
  mount.querySelector("#usr-open").onclick = () => openUsers(sid, () => route());
  mount.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => openUsers(sid, () => route()));
}

/* المستخدمين — للأدمن (كل المحلات) أو لمدير المحل (محله فقط) */
async function openUsers(storeId, after) {
  try { await refreshAll(["app_users"]); } catch (e) { /* أوفلاين */ }
  const me = S.session.user;
  const sid = storeId || (me.role === "super_admin" ? null : S.session.store.id);
  const users = cacheGet("app_users").filter(u => sid ? u.store_id === sid : u.store_id === null);
  const store = cacheGet("stores").find(s => s.id === sid);

  const m = modal({
    title: "المستخدمين" + (store ? " — " + store.name : " (أدمن أعلى)"),
    wide: true,
    body: `<table><thead><tr><th>الاسم</th><th>اليوزر</th><th>الدور</th><th>آخر دخول</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${users.map(u => `<tr>
        <td><b>${esc(u.full_name)}</b></td><td dir="ltr">${esc(u.username)}</td>
        <td>${esc(ROLE_LABELS[u.role] || u.role)}</td>
        <td>${u.last_login_at ? esc(String(u.last_login_at).slice(0, 16).replace("T", " ")) : "—"}</td>
        <td>${u.active ? '<span class="badge badge-green">مفعّل</span>' : '<span class="badge badge-gray">موقوف</span>'}</td>
        <td><div class="row-actions">
          <button class="icon-btn" data-edit-user title="الصلاحيات والنطاق">${ic("edit")}</button>
          <button class="icon-btn" data-pass title="تغيير كلمة السر">${ic("key")}</button>
          <button class="icon-btn" data-act title="إيقاف/تنشيط">${u.active ? ic("pause") : ic("play")}</button>
        </div></td></tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش مستخدمين</div></td></tr>`}</tbody></table>
      <div class="grid3" style="margin-top:14px">
        <label class="field"><span>الاسم *</span><input id="nu-name"></label>
        <label class="field"><span>اليوزر *</span><input id="nu-user" dir="ltr"></label>
        <label class="field"><span>كلمة السر *</span>
          <div class="pass-row"><input id="nu-pass" dir="ltr" type="password">
            <button type="button" class="icon-btn" data-eye="nu-pass">${ic("eye")}</button></div></label>
        <label class="field"><span>الدور</span><select id="nu-role">
          ${["store_manager", "cashier", "warehouse", "accountant"].map(r => `<option value="${r}">${ROLE_LABELS[r]}</option>`).join("")}
        </select></label>
        <label class="field"><span>تليفون</span><input id="nu-phone" dir="ltr"></label>
        <label class="field" style="align-self:end"><button class="btn btn-primary btn-block btn-sm" id="nu-add">${ic("plus")} إضافة مستخدم</button></label>
      </div>
      <div class="panel" style="margin-top:14px"><div class="panel-head"><h3>صلاحيات المستخدم الجديد</h3><div class="spacer"></div>
        ${Object.entries(PRESETS).map(([k, v]) => `<button class="btn btn-ghost btn-sm" data-preset="${k}">${esc(v.label)}</button>`).join("")}</div>
        <div class="panel-body" style="padding:14px">
          <div class="grid2">
            <div><b style="font-size:13px">الصلاحيات</b><div id="nu-perms">${permBoxes({}, "nu")}</div></div>
            <div>
              <b style="font-size:13px">المخازن المسموحة</b>
              <div id="nu-whs">${cacheGet("warehouses").map(w => `<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-wh="${esc(w.id)}"> ${esc(w.name)}</label>`).join("")}</div>
              <b style="font-size:13px;display:block;margin-top:8px">الخزائن المسموحة</b>
              <div id="nu-accs">${cacheGet("accounts").map(a => `<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-acc="${esc(a.id)}"> ${esc(a.name)}</label>`).join("")}</div>
              <p class="muted" style="font-size:11px">من غير تحديد = كل المخازن/الخزائن مسموحة.</p>
            </div>
          </div>
        </div></div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button>`
  });

  m.body.querySelectorAll("[data-pass]").forEach((b, i) => b.onclick = async () => {
    const u = users[i];
    const pass = prompt("كلمة سر جديدة لـ " + u.full_name + ":");
    if (!pass) return;
    try {
      const r = await rpc("api_change_password", { p_user_id: u.id, p_new_password: pass });
      if (!r.ok) { toast(r.message || "تعذر التغيير", "err"); return; }
      toast("تم تغيير كلمة السر ✅");
    } catch (e) { toast(e.message, "err"); }
  });

  m.body.querySelectorAll("[data-act]").forEach((b, i) => b.onclick = async () => {
    const u = users[i];
    try {
      await saveRow("app_users", { id: u.id, active: !u.active }, false);
      m.close(); openUsers(sid); toast("تم التحديث");
    } catch (e) { toast(e.message, "err"); }
  });

  m.body.querySelectorAll("[data-preset]").forEach(b => b.onclick = () => {
    const preset = PRESETS[b.dataset.preset];
    m.body.querySelectorAll("[data-perm]").forEach(cb => { cb.checked = preset.perms.includes(cb.dataset.perm); });
  });

  m.body.querySelectorAll("[data-edit-user]").forEach((b, i) => b.onclick = () => openUserPerms(users[i], () => { m.close(); openUsers(sid); }));

  m.body.querySelector("#nu-add").onclick = async () => {
    const name = m.body.querySelector("#nu-name").value.trim();
    const user = m.body.querySelector("#nu-user").value.trim();
    const pass = m.body.querySelector("#nu-pass").value;
    if (!name || !user || pass.length < 4) { toast("الاسم واليوزر وكلمة السر (4+) مطلوبين", "err"); return; }
    try {
      const perms = {};
      m.body.querySelectorAll("[data-perm]").forEach(cb => { if (cb.checked) perms[cb.dataset.perm] = true; });
      const whs = Array.from(m.body.querySelectorAll("[data-wh]")).filter(cb => cb.checked).map(cb => cb.dataset.wh);
      const accs = Array.from(m.body.querySelectorAll("[data-acc]")).filter(cb => cb.checked).map(cb => cb.dataset.acc);
      const r = await rpc("api_save_user", {
        p: { username: user, password: pass, full_name: name, role: m.body.querySelector("#nu-role").value,
             permissions: perms, phone: m.body.querySelector("#nu-phone").value.trim() || null,
             store_id: sid, warehouse_ids: whs, account_ids: accs, active: true }
      });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الإضافة", "err"); return; }
      m.close(); toast("تمت إضافة المستخدم ✅");
      await refreshAll(["app_users"]);
      if (typeof after === "function") after(); else openUsers(sid);
    } catch (e) { toast(e.message, "err"); }
  };
}

function renderAdminPlans(mount) {
  const plans = cacheGet("plans");
  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>${ic("card")} الباقات</h3><div class="spacer"></div>
        <span class="muted">الأسعار مبدئية — تتحدد بعد قرار أحمد</span></div>
      <div class="table-wrap"><table>
        <thead><tr><th>الباقة</th><th>الكود</th><th>أقصى مستخدمين</th><th>أقصى مخازن</th><th>سعر شهري</th><th>الميزات</th></tr></thead>
        <tbody>${plans.map(p => `<tr>
          <td><b>${esc(p.name)}</b></td><td dir="ltr">${esc(p.code)}</td>
          <td>${p.max_users}</td><td>${p.max_warehouses}</td>
          <td>${p.price_monthly > 0 ? money(p.price_monthly) : '<span class="badge badge-amber">مبدئي — بدون سعر</span>'}</td>
          <td class="wrap"><code style="font-size:12px">${esc(JSON.stringify(p.features))}</code></td></tr>`).join("")}</tbody>
      </table></div>
    </div>`;
}


function openUserPerms(u, after) {
  const perms = u.permissions || {};
  const whIds = u.warehouse_ids || [];
  const accIds = u.account_ids || [];
  const m = modal({
    title: "صلاحيات " + u.full_name,
    wide: true,
    body: `<div class="grid2">
        <div><b style="font-size:13px">الصلاحيات</b>
          <div style="margin-bottom:8px">${Object.entries(PRESETS).map(([k, v]) => `<button class="btn btn-ghost btn-sm" data-preset2="${k}">${esc(v.label)}</button>`).join("")}</div>
          <div id="up-perms">${permBoxes(perms, "up")}</div></div>
        <div>
          <b style="font-size:13px">المخازن المسموحة</b>
          <div>${cacheGet("warehouses").map(w => `<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-uwh="${esc(w.id)}" ${whIds.includes(w.id) ? "checked" : ""}> ${esc(w.name)}</label>`).join("")}</div>
          <b style="font-size:13px;display:block;margin-top:8px">الخزائن المسموحة</b>
          <div>${cacheGet("accounts").map(a => `<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-uacc="${esc(a.id)}" ${accIds.includes(a.id) ? "checked" : ""}> ${esc(a.name)}</label>`).join("")}</div>
          <p class="muted" style="font-size:11px">من غير تحديد = كل المخازن/الخزائن مسموحة.</p>
        </div>
      </div>
      <label class="field" style="margin-top:10px"><span>الدور</span><select id="up-role">
        ${["store_manager", "cashier", "warehouse", "accountant"].map(r => `<option value="${r}" ${u.role === r ? "selected" : ""}>${ROLE_LABELS[r]}</option>`).join("")}
      </select></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ</button>`
  });
  m.body.querySelectorAll("[data-preset2]").forEach(b => b.onclick = () => {
    const preset = PRESETS[b.dataset.preset2];
    m.body.querySelectorAll("[data-perm]").forEach(cb => { cb.checked = preset.perms.includes(cb.dataset.perm); });
  });
  m.foot.querySelector("[data-save]").onclick = async () => {
    const permsOut = {};
    m.body.querySelectorAll("[data-perm]").forEach(cb => { if (cb.checked) permsOut[cb.dataset.perm] = true; });
    const whs = Array.from(m.body.querySelectorAll("[data-uwh]")).filter(cb => cb.checked).map(cb => cb.dataset.uwh);
    const accs = Array.from(m.body.querySelectorAll("[data-uacc]")).filter(cb => cb.checked).map(cb => cb.dataset.uacc);
    try {
      const r = await rpc("api_save_user", { p: { id: u.id, role: m.body.querySelector("#up-role").value,
        permissions: permsOut, warehouse_ids: whs, account_ids: accs } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      m.close(); toast("تم حفظ الصلاحيات ✅");
      await refreshAll(["app_users"]);
      if (after) after();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* تقرير مجمّع لكل المحلات — للأدمن الأعلى */
async function renderAdminOverview(mount) {
  const stores = cacheGet("stores") || [];
  const today = new Date().toISOString().slice(0, 10);
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>تقرير مجمّع — كل المحلات</h3><div class="spacer"></div>
        <label class="field" style="margin:0"><span>من</span><input id="ov-from" type="date" value="${today.slice(0, 8)}01"></label>
        <label class="field" style="margin:0"><span>إلى</span><input id="ov-to" type="date" value="${today}"></label>
        <button class="btn btn-primary btn-sm" id="ov-run">تشغيل</button></div>
      <div class="panel-body" style="padding:16px">
        <div id="ov-body"><p class="muted">اختار الفترة وشغّل</p></div>
      </div></div>`;
  mount.querySelector("#ov-run").onclick = async () => {
    const from = mount.querySelector("#ov-from").value, to = mount.querySelector("#ov-to").value;
    const box = mount.querySelector("#ov-body");
    box.innerHTML = `<p class="muted">بيحسب…</p>`;
    // الحساب في السيرفر: جلسة الأدمن الأعلى ملهاش محل، فقراءة الجداول من المتصفح كانت بترجع صفر
    let rows = [];
    try {
      const r = await rpc("api_admin_overview", { p_from: from, p_to: to });
      if (!r || !r.ok) { box.innerHTML = `<div class="alert alert-red">${esc((r && r.message) || "تعذر الحساب")}</div>`; return; }
      rows = (r.rows || []).map(x => ({ name: x.name, code: x.code, invoices: Number(x.invoices || 0),
        sales: Number(x.sales || 0), purchases: Number(x.purchases || 0), due: Number(x.due || 0) }));
    } catch (e) { box.innerHTML = `<div class="alert alert-red">${esc(e.message || "تعذر الحساب")}</div>`; return; }
    const tot = rows.reduce((a, r) => ({ invoices: a.invoices + r.invoices, sales: a.sales + r.sales, purchases: a.purchases + r.purchases, due: a.due + r.due }),
      { invoices: 0, sales: 0, purchases: 0, due: 0 });
    box.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>المحل</th><th>الكود</th><th>فواتير</th><th>مبيعات</th><th>مشتريات</th><th>آجل مستحق</th><th>الفرق</th></tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td>${esc(r.name)}</td><td dir="ltr">${esc(r.code)}</td><td>${num(r.invoices, 0)}</td>
          <td>${money(r.sales)}</td><td>${money(r.purchases)}</td><td>${money(r.due)}</td>
          <td>${money(Math.round((r.sales - r.purchases) * 100) / 100)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><th>الإجمالي</th><th></th><th>${num(tot.invoices, 0)}</th><th>${money(tot.sales)}</th>
          <th>${money(tot.purchases)}</th><th>${money(tot.due)}</th><th>${money(Math.round((tot.sales - tot.purchases) * 100) / 100)}</th></tr></tfoot>
      </table></div>`;
  };
}

/* ===== صفحة المحل: فترات الاشتراك + المدفوعات + سجل الدعم الفني ===== */
const SUPPORT_KIND = { included: "داخل الباقة", paid: "مدفوع منفصل", visit: "زيارة" };

function planSuggestions(plans) {
  return `<datalist id="plan-suggest">${(plans || []).map(p => `<option value="${esc(p.name)}">${p.max_users} مستخدم / ${p.max_warehouses} مخزن</option>`).join("")}</datalist>`;
}

const fd = (v) => (v && String(v).length >= 10 ? String(v).slice(8,10) + "/" + String(v).slice(5,7) + "/" + String(v).slice(0,4) : (v || "—"));

async function renderStorePage(mount, id) {
  const storeId = id || LS.get("sm.adminStore", null);
  if (!storeId) { mount.innerHTML = `<div class="alert alert-amber">اختار محل من السجل الأول</div>`; return; }
  mount.innerHTML = `<div class="panel"><div class="panel-body" style="padding:16px"><div class="muted">جارٍ التحميل…</div></div></div>`;
  let d = null;
  try { d = await rpc("api_store_detail", { p_store: storeId }); } catch (e) { }
  if (!d || !d.ok) { mount.innerHTML = `<div class="alert alert-amber">محتاج نت لجلب بيانات المحل</div>`; return; }
  const st = d.store, cur = d.current, tot = d.totals || {};
  const badge = st.status === "suspended" ? ["موقوف", "badge-red"] : st.status === "trial" ? ["تجريبي", "badge-amber"] : ["نشط", "badge-green"];
  const daysLeft = cur && cur.end_date ? cur.days_left : null;

  mount.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>${ic("buildings")} ${esc(st.name)}</h3>
        <span class="badge ${badge[1]}">${badge[0]}</span>
        <div class="spacer"></div>
        <div class="row-actions">
          <button class="btn btn-ghost btn-sm" id="sp-back">→ رجوع للمحلات</button>
          <button class="btn btn-primary btn-sm" id="sp-renew">تجديد الاشتراك</button>
          <button class="btn btn-ghost btn-sm" id="sp-pay">تسجيل دفعة</button>
          <button class="btn btn-ghost btn-sm" id="sp-support">إضافة دعم فني</button>
          <button class="btn btn-ghost btn-sm" id="sp-users">المستخدمين</button>
        </div></div>
      <div class="panel-body" style="padding:14px">
        <div class="cards">
          <div class="card stat"><span class="label">الباقة الحالية</span><span class="value" style="font-size:18px">${esc((cur && cur.plan_name) || st.plan_name || "—")}</span>
            <span class="hint">${cur && cur.start_date ? "من " + esc(fd(cur.start_date)) + " إلى " + esc(fd(cur.end_date)) : "مفيش فترة مسجلة"}</span></div>
          <div class="card stat"><span class="label">سعر الباقة</span><span class="value">${money(cur ? cur.price : 0)}</span><span class="hint">الفترة الحالية</span></div>
          <div class="card stat"><span class="label">المدفوع</span><span class="value">${money(cur ? cur.paid : 0)}</span><span class="hint">على الفترة الحالية</span></div>
          <div class="card stat"><span class="label">المتبقي</span><span class="value" style="color:${Number(tot.remaining || 0) > 0 ? "#B45309" : "#0F5132"}">${money(tot.remaining)}</span><span class="hint">مجموع متبقي كل الفترات (${tot.periods || 0} فترة)</span></div>
          <div class="card stat"><span class="label">الأيام المتبقية</span><span class="value" style="color:${daysLeft != null && daysLeft < 0 ? "#B91C1C" : daysLeft != null && daysLeft <= 30 ? "#B45309" : "#0F5132"}">${daysLeft == null ? "—" : (daysLeft < 0 ? "منتهي" : daysLeft + " يوم")}</span><span class="hint">على الفترة الحالية</span></div>
        </div>
        <div class="muted" style="margin-top:10px;font-size:13px">المالك: <b>${esc(st.owner_name || "—")}</b>${st.owner_phone ? ` · <span dir="ltr">${esc(st.owner_phone)}</span>` : ""}${st.owner_email ? ` · <span dir="ltr">${esc(st.owner_email)}</span>` : ""} · كود المحل: <b dir="ltr">${esc(st.code)}</b></div>
        ${(d.review && d.review.count) ? `<div class="alert alert-amber">${ic("alert")} فيه <b>${d.review.count}</b> دفعة مسجلة من غير فترة (إجمالي ${money(d.review.total)}) — مش محسوبة على أي فترة. راجعها من سجل المدفوعات واربطها بالفترة الصح.</div>` : ""}
        ${daysLeft != null && daysLeft < 0 ? `<div class="alert alert-red">الاشتراك منتهي من ${Math.abs(daysLeft)} يوم — اعمل تجديد.</div>` : daysLeft != null && daysLeft <= 30 ? `<div class="alert alert-amber">${ic("alert")} الاشتراك هيخلص خلال ${daysLeft} يوم.</div>` : ""}
      </div></div>

    <div class="panel"><div class="panel-head"><h3>${ic("receipt")} فترات الاشتراك</h3></div>
      <div class="panel-body" style="padding:0"><div class="table-wrap"><table>
        <thead><tr><th>الباقة</th><th>من</th><th>إلى</th><th>السعر</th><th>المدفوع</th><th>المتبقي</th><th>ملاحظة</th><th></th></tr></thead>
        <tbody>${(d.periods || []).length ? d.periods.map(x => `<tr>
          <td><b>${esc(x.plan_name || "—")}</b> ${x.expired ? `<span class="badge badge-gray">منتهية</span>` : `<span class="badge badge-green">سارية</span>`}</td>
          <td>${esc(fd(x.start_date))}</td><td>${esc(fd(x.end_date))}</td>
          <td>${money(x.price)}</td><td>${money(x.paid)}</td>
          <td>${Number(x.remaining) > 0 ? `<b style="color:#B45309">${money(x.remaining)}</b>` : `<span class="badge badge-green">مسدد</span>`}</td>
          <td class="wrap">${esc(x.note || "")}</td>
          <td><button class="btn btn-ghost btn-sm" data-pay="${esc(x.id)}">دفعة</button></td></tr>`).join("")
          : `<tr><td colspan="8"><div class="empty">مفيش فترات مسجلة — اضغط «تجديد الاشتراك»</div></td></tr>`}</tbody></table></div></div></div>

    <div class="panel"><div class="panel-head"><h3>${ic("wallet")} سجل المدفوعات</h3><div class="spacer"></div><span class="muted">محصّل ${money(tot.paid)} · متبقي ${money(tot.remaining)} · إجمالي ${money(tot.price)}</span></div>
      <div class="panel-body" style="padding:0"><div class="table-wrap"><table>
        <thead><tr><th>التاريخ</th><th>المبلغ</th><th>على فترة</th><th>ملاحظة</th><th></th></tr></thead>
        <tbody>${(d.payments || []).length ? d.payments.map(x => `<tr><td>${esc(fd(x.paid_on))}</td><td><b>${money(x.amount)}</b></td>
          <td class="muted">${x.needs_review ? `<span class="badge badge-amber">محتاجة مراجعة</span>` : esc(((d.periods || []).find(p => p.id === x.subscription_id) || {}).plan_name || "—")}</td>
          <td class="wrap">${esc(x.note || "")}</td>
          <td>${x.needs_review ? `<select data-link="${esc(x.id)}" style="font-size:12px;padding:4px 6px;border-radius:8px">
            <option value="">اربطها بفترة…</option>
            ${(d.periods || []).map(p => `<option value="${esc(p.id)}">${esc(p.plan_name)} (${esc(fd(p.start_date))})</option>`).join("")}
          </select>` : ""}</td></tr>`).join("") : `<tr><td colspan="4"><div class="empty">مفيش مدفوعات مسجلة</div></td></tr>`}</tbody></table></div></div></div>

    <div class="panel"><div class="panel-head"><h3>${ic("headset") || ic("alert")} سجل الدعم الفني</h3><div class="spacer"></div>
      <button class="btn btn-ghost btn-sm" id="sp-support2">+ دعم فني</button></div>
      <div class="panel-body" style="padding:0"><div class="table-wrap"><table>
        <thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>ملاحظة</th></tr></thead>
        <tbody>${(d.support || []).length ? d.support.map(x => `<tr><td>${esc(fd(x.log_date))}</td>
          <td><span class="badge ${x.kind === "paid" ? "badge-amber" : "badge-green"}">${esc(SUPPORT_KIND[x.kind] || x.kind)}</span></td>
          <td>${Number(x.amount) > 0 ? money(x.amount) : "—"}</td>
          <td class="wrap">${esc(x.note || "")}</td></tr>`).join("") : `<tr><td colspan="4"><div class="empty">مفيش سجل دعم فني</div></td></tr>`}</tbody></table></div></div></div>`;

  const after = () => renderStorePage(mount, storeId);
  mount.querySelector("#sp-back").onclick = () => { location.hash = "#/admin-stores"; };
  mount.querySelector("#sp-renew").onclick = () => openRenewSub(storeId, cur, after);
  mount.querySelector("#sp-pay").onclick = () => openPaymentForm(storeId, cur, after);
  mount.querySelector("#sp-support").onclick = () => openSupportForm(storeId, cur, after);
  mount.querySelector("#sp-support2").onclick = () => openSupportForm(storeId, cur, after);
  mount.querySelector("#sp-users").onclick = () => openUsers(storeId);
  mount.querySelectorAll("[data-pay]").forEach(b => b.onclick = () => openPaymentForm(storeId, { id: b.dataset.pay }, after));
  mount.querySelectorAll("[data-link]").forEach(sel => sel.onchange = async () => {
    if (!sel.value) return;
    try {
      const r = await rpc("api_store_payment_link", { p_payment: sel.dataset.link, p_subscription: sel.value });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الربط");
      toast("اتربطت بالفترة ✅"); after && after();
    } catch (e) { toast(e.message, "err"); }
  });
}

function openRenewSub(storeId, cur, after) {
  const plans = cacheGet("plans") || [];
  const today = new Date().toLocaleDateString("en-CA");
  const defStart = cur && cur.end_date ? new Date(new Date(cur.end_date + "T00:00:00").getTime() + 86400000).toLocaleDateString("en-CA") : today;
  const m = modal({
    title: "تجديد الاشتراك",
    body: `${planSuggestions(plans)}
      <div class="grid2">
        <label class="field"><span>اسم الباقة *</span><input id="rn-plan" list="plan-suggest" value="${esc((cur && cur.plan_name) || "")}" placeholder="اكتب اسم الباقة"></label>
        <label class="field"><span>سعر الباقة *</span><input id="rn-price" type="number" step="0.01" value="${cur ? Number(cur.price) : 0}"></label>
        <label class="field"><span>من تاريخ</span><input id="rn-start" type="date" lang="ar-EG" value="${defStart}"></label>
        <label class="field"><span>إلى تاريخ</span><input id="rn-end" type="date" lang="ar-EG" value="${new Date(new Date(defStart + "T00:00:00").setFullYear(new Date(defStart + "T00:00:00").getFullYear() + 1)).toLocaleDateString("en-CA")}"></label>
      </div>
      <div class="row-actions" style="gap:6px">
        <button type="button" class="btn btn-ghost btn-sm" data-addm="1">+ شهر</button>
        <button type="button" class="btn btn-ghost btn-sm" data-addm="3">+ ٣ شهور</button>
        <button type="button" class="btn btn-ghost btn-sm" data-addm="6">+ ٦ شهور</button>
        <button type="button" class="btn btn-ghost btn-sm" data-addm="12">+ سنة</button>
      </div>
      <div class="grid2">
        <label class="field"><span>المدفوع الآن</span><input id="rn-paid" type="number" step="0.01" value="0"></label>
        <label class="field"><span>المتبقي (بيتحسب)</span><input id="rn-rem" readonly value="0" dir="ltr"></label>
      </div>
      <label class="field"><span>ملاحظة</span><input id="rn-note" placeholder="مثال: تجديد سنوي"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="rn-save">حفظ الفترة</button>`
  });
  const q = (k) => m.body.querySelector("#rn-" + k);
  const calc = () => { q("rem").value = (Number(q("price").value || 0) - Number(q("paid").value || 0)).toFixed(2); };
  ["price", "paid"].forEach(k => q(k).oninput = calc);
  calc();
  m.body.querySelectorAll("[data-addm]").forEach(b => b.onclick = () => {
    const base = q("end").value ? new Date(q("end").value + "T00:00:00") : new Date();
    base.setMonth(base.getMonth() + Number(b.dataset.addm));
    q("end").value = base.toLocaleDateString("en-CA");
    q("end").dispatchEvent(new Event("input"));
  });
  m.foot.querySelector("#rn-save").onclick = async () => {
    if (!q("plan").value.trim()) { toast("اكتب اسم الباقة", "err"); return; }
    try {
      const r = await rpc("api_store_subscription_save", { p: {
        store_id: storeId, plan_name: q("plan").value.trim(), start_date: q("start").value, end_date: q("end").value,
        price: Number(q("price").value || 0), initial_payment: Number(q("paid").value || 0), note: q("note").value || null
      } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      toast("اتسجلت فترة جديدة ✅"); m.close(); after && after();
    } catch (e) { toast(e.message, "err"); }
  };
}

function openPaymentForm(storeId, cur, after) {
  const m = modal({
    title: "تسجيل دفعة اشتراك",
    body: `<div class="grid2">
        <label class="field"><span>المبلغ *</span><input id="pm-amount" type="number" step="0.01"></label>
        <label class="field"><span>التاريخ</span><input id="pm-date" type="date" lang="ar-EG" value="${new Date().toLocaleDateString("en-CA")}"></label>
      </div>
      <label class="field"><span>ملاحظة</span><input id="pm-note" placeholder="مثال: دفعة مقدمة"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="pm-save">حفظ</button>`
  });
  m.foot.querySelector("#pm-save").onclick = async () => {
    const amt = Number(m.body.querySelector("#pm-amount").value || 0);
    if (amt <= 0) { toast("اكتب مبلغ", "err"); return; }
    try {
      const r = await rpc("api_store_payment_add", { p: { store_id: storeId, subscription_id: (cur && cur.id) || null,
        amount: amt, paid_on: m.body.querySelector("#pm-date").value, note: m.body.querySelector("#pm-note").value || null } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      toast("اتسجلت الدفعة ✅"); m.close(); after && after();
    } catch (e) { toast(e.message, "err"); }
  };
}

function openSupportForm(storeId, cur, after) {
  const m = modal({
    title: "إضافة دعم فني",
    body: `<div class="grid2">
        <label class="field"><span>التاريخ</span><input id="su-date" type="date" lang="ar-EG" value="${new Date().toLocaleDateString("en-CA")}"></label>
        <label class="field"><span>النوع</span><select id="su-kind">
          <option value="included" selected>داخل سعر الباقة</option>
          <option value="paid">مدفوع منفصل</option>
          <option value="visit">زيارة ميدانية</option>
        </select></label>
        <label class="field" id="su-amt-wrap" style="display:none"><span>المبلغ</span><input id="su-amount" type="number" step="0.01" value="0"></label>
      </div>
      <label class="field"><span>اليوم / الملاحظة *</span><input id="su-note" placeholder="مثال: تركيب طابعة + ضبط الباركود"></label>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="su-save">حفظ</button>`
  });
  const kind = m.body.querySelector("#su-kind"), wrap = m.body.querySelector("#su-amt-wrap");
  kind.onchange = () => { wrap.style.display = kind.value === "included" ? "none" : "block"; };
  m.foot.querySelector("#su-save").onclick = async () => {
    if (!m.body.querySelector("#su-note").value.trim()) { toast("اكتب ملاحظة الدعم", "err"); return; }
    try {
      const r = await rpc("api_support_add", { p: { store_id: storeId, log_date: m.body.querySelector("#su-date").value,
        kind: kind.value, amount: Number(m.body.querySelector("#su-amount").value || 0),
        note: m.body.querySelector("#su-note").value.trim(), subscription_id: (cur && cur.id) || null } });
      if (!r || !r.ok) throw new Error((r && r.message) || "تعذر الحفظ");
      toast("اتسجل الدعم الفني ✅"); m.close(); after && after();
    } catch (e) { toast(e.message, "err"); }
  };
}
