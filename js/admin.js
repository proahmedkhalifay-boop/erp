/* admin.js — لوحة الأدمن الأعلى: المحلات، المستخدمين، الباقات */
function renderAdminStores(mount) {
  const stores = cacheGet("stores");
  const users = cacheGet("app_users");
  mount.innerHTML = `
    <div class="cards" id="adm-stats"></div>
    <div class="panel">
      <div class="panel-head"><h3>${ic("buildings")} المحلات</h3><span class="badge badge-green">${stores.length}</span>
        <div class="spacer"></div>
        <div class="toolbar"><button class="btn btn-ghost btn-sm" id="refresh">${ic("refresh")} تحديث</button>
        <button class="btn btn-primary btn-sm" id="add-store">${ic("plus")} محل جديد</button></div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>المحل</th><th>الكود</th><th>المالك</th><th>الباقة</th><th>مستخدمين</th><th>الحالة</th><th>ينتهي</th><th>إجراءات</th></tr></thead>
        <tbody>${stores.map(s => {
          const plan = cacheGet("plans").find(p => p.id === s.plan_id);
          const n = users.filter(u => u.store_id === s.id).length;
          return `<tr data-id="${esc(s.id)}">
            <td class="wrap"><b>${esc(s.name)}</b></td>
            <td><span class="badge badge-gray">${esc(s.code)}</span></td>
            <td>${esc(s.owner_name || "—")}</td>
            <td>${esc(plan ? plan.name : "—")}</td>
            <td>${n} / ${s.max_users}</td>
            <td>${s.status === "active" ? '<span class="badge badge-green">نشط</span>'
              : s.status === "trial" ? '<span class="badge badge-amber">تجريبي</span>'
              : '<span class="badge badge-red">موقوف</span>'}</td>
            <td>${esc(s.subscription_end || "—")}</td>
            <td><div class="row-actions">
              <button class="icon-btn" data-settings title="إعدادات المحل">${ic("settings")}</button>
              <button class="icon-btn" data-users title="المستخدمين">${ic("user")}</button>
              <button class="icon-btn" data-toggle title="إيقاف/تنشيط">${s.status === "suspended" ? ic("play") : ic("pause")}</button>
            </div></td></tr>`;
        }).join("") || `<tr><td colspan="8"><div class="empty">مفيش محلات</div></td></tr>`}</tbody>
      </table></div>
    </div>`;

  const active = stores.filter(s => s.status === "active").length;
  mount.querySelector("#adm-stats").innerHTML = `
    <div class="card stat"><span class="label">إجمالي المحلات</span><span class="value">${stores.length}</span><span class="hint">على النظام</span></div>
    <div class="card stat"><span class="label">محلات نشطة</span><span class="value">${active}</span><span class="hint">بتشتغل دلوقتي</span></div>
    <div class="card stat"><span class="label">إجمالي المستخدمين</span><span class="value">${users.length}</span><span class="hint">كل المحلات</span></div>
    <div class="card stat"><span class="label">الباقات المتاحة</span><span class="value">${cacheGet("plans").length}</span><span class="hint">قابلة للتعديل</span></div>`;

  mount.querySelector("#refresh").onclick = async () => { await refreshAll(["stores", "app_users", "plans"]); renderAdminStores(mount); };
  mount.querySelector("#add-store").onclick = () => openStoreForm(() => renderAdminStores(mount));
  mount.querySelectorAll("[data-settings]").forEach(b => b.onclick = () => {
    LS.set("sm.adminStore", b.closest("tr").dataset.id);
    location.hash = "#/settings";
  });
  mount.querySelectorAll("[data-users]").forEach(b => b.onclick = () => {
    const sid = b.closest("tr").dataset.id;
    openUsers(sid);
  });
  mount.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => {
    const sid = b.closest("tr").dataset.id;
    const s = cacheGet("stores").find(x => x.id === sid);
    const next = s.status === "suspended" ? "active" : "suspended";
    if (!(await confirmBox(`تغيير حالة «${s.name}» إلى ${STATUS_LABELS[next]}؟`))) return;
    try {
      await saveRow("stores", { id: sid, status: next }, false);
      toast("تم التحديث"); renderAdminStores(mount);
    } catch (e) { toast(e.message, "err"); }
  });
}

function openStoreForm(after) {
  const plans = cacheGet("plans");
  const m = modal({
    title: "محل جديد",
    body: `<div class="grid2">
        <label class="field"><span>اسم المحل *</span><input data-k="name" placeholder="سوبر ماركت …"></label>
        <label class="field"><span>كود المحل * <small class="muted">(بيتولد من الاسم — تقدر تغيّره)</small></span><input data-k="code" placeholder="سوبر ماركت النور"></label>
        <label class="field"><span>اسم المالك</span><input data-k="owner_name"></label>
        <label class="field"><span>تليفون</span><input data-k="phone" dir="ltr"></label>
        <label class="field" style="grid-column:1/-1"><span>العنوان</span><input data-k="address"></label>
        <label class="field"><span>الباقة</span><select data-k="plan_id">
          ${plans.map(p => `<option value="${esc(p.id)}">${esc(p.name)} — ${p.max_users} مستخدم / ${p.max_warehouses} مخزن</option>`).join("")}</select></label>
        <label class="field"><span>ينتهي في</span><input data-k="subscription_end" type="date"></label>
      </div>
      <div class="alert alert-green">هيتعمل للمحل تلقائيًا: إعداداته + مخزن رئيسي + وحدات أساسية + مدير محل.</div>
      <div class="grid2">
        <label class="field"><span>يوزر المدير *</span><input data-k="mgr_user" placeholder="manager"></label>
        <label class="field"><span>باسورد المدير *</span><input data-k="mgr_pass" placeholder="6 أحرف على الأقل"></label>
      </div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>إنشاء المحل</button>`
  });
  const nameInp = m.body.querySelector('[data-k="name"]'), codeInp = m.body.querySelector('[data-k="code"]');
  if (nameInp && codeInp) {
    nameInp.oninput = () => {
      if (codeInp.dataset.touched) return;
      codeInp.value = nameInp.value.trim().replace(/\s+/g, " ").slice(0, 24);
    };
    codeInp.oninput = () => { codeInp.dataset.touched = "1"; };
  }
  m.foot.querySelector("[data-save]").onclick = async () => {
    const g = k => { const el = m.body.querySelector(`[data-k="${k}"]`); return el ? el.value.trim() : ""; };
    if (!g("code") || !g("name")) { toast("كود المحل واسمه مطلوبين", "err"); return; }
    if (g("mgr_pass").length < 6) { toast("باسورد المدير 6 أحرف على الأقل", "err"); return; }
    try {
      const r = await rpc("api_create_store", {
        p_code: g("code"), p_name: g("name"), p_owner_name: g("owner_name") || null,
        p_phone: g("phone") || null, p_address: g("address") || null,
        p_plan_id: g("plan_id") || null, p_manager_username: g("mgr_user") || null,
        p_manager_password: g("mgr_pass") || null
      });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر إنشاء المحل", "err"); return; }
      if (g("subscription_end")) {
        await saveRow("stores", { id: r.store_id, subscription_end: g("subscription_end") }, false).catch(() => {});
      }
      m.close(); toast("تم إنشاء المحل ✅");
      await refreshAll(["stores", "app_users", "warehouses", "units", "store_settings"]);
      if (after) after(); else route();
    } catch (e) { toast(e.message, "err"); }
  };
}

/* المستخدمين — للأدمن (كل المحلات) أو لمدير المحل (محله فقط) */
function openUsers(storeId) {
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
          <button class="icon-btn" data-pass title="تغيير كلمة السر">${ic("key")}</button>
          <button class="icon-btn" data-act title="إيقاف/تنشيط">${u.active ? ic("pause") : ic("play")}</button>
        </div></td></tr>`).join("") || `<tr><td colspan="6"><div class="empty">مفيش مستخدمين</div></td></tr>`}</tbody></table>
      <div class="grid3" style="margin-top:14px">
        <label class="field"><span>الاسم *</span><input id="nu-name"></label>
        <label class="field"><span>اليوزر *</span><input id="nu-user" dir="ltr"></label>
        <label class="field"><span>كلمة السر *</span><input id="nu-pass" dir="ltr"></label>
        <label class="field"><span>الدور</span><select id="nu-role">
          ${["store_manager", "cashier", "warehouse", "accountant"].map(r => `<option value="${r}">${ROLE_LABELS[r]}</option>`).join("")}
        </select></label>
        <label class="field"><span>تليفون</span><input id="nu-phone" dir="ltr"></label>
        <label class="field" style="align-self:end"><button class="btn btn-primary btn-block btn-sm" id="nu-add">${ic("plus")} إضافة مستخدم</button></label>
      </div>`,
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

  m.body.querySelector("#nu-add").onclick = async () => {
    const name = m.body.querySelector("#nu-name").value.trim();
    const user = m.body.querySelector("#nu-user").value.trim();
    const pass = m.body.querySelector("#nu-pass").value;
    if (!name || !user || pass.length < 4) { toast("الاسم واليوزر وكلمة السر (4+) مطلوبين", "err"); return; }
    try {
      const r = await rpc("api_create_user", {
        p_username: user, p_password: pass, p_full_name: name,
        p_role: m.body.querySelector("#nu-role").value,
        p_permissions: {}, p_phone: m.body.querySelector("#nu-phone").value.trim() || null,
        p_store_id: sid
      });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الإضافة", "err"); return; }
      m.close(); toast("تمت إضافة المستخدم ✅");
      await refreshAll(["app_users"]); openUsers(sid);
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
