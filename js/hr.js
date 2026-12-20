/* hr.js — الموظفين والحضور ومسير الرواتب */
async function renderHr(mount, tab) {
  const active = tab || "emp";
  mount.innerHTML = `<div class="panel"><div class="panel-head">
      <h3>${ic("users")} الموارد البشرية</h3><div class="spacer"></div>
      <div class="toolbar">
        <button class="btn ${active === "emp" ? "btn-primary" : "btn-ghost"} btn-sm" data-htab="emp">الموظفين</button>
        <button class="btn ${active === "att" ? "btn-primary" : "btn-ghost"} btn-sm" data-htab="att">الحضور</button>
        <button class="btn ${active === "pay" ? "btn-primary" : "btn-ghost"} btn-sm" data-htab="pay">مسير الرواتب</button>
      </div></div>
      <div class="panel-body" style="padding:16px" id="hr-body"><div class="empty">جارٍ التحميل…</div></div></div>`;
  mount.querySelectorAll("[data-htab]").forEach(b => b.onclick = () => renderHr(mount, b.dataset.htab));
  const body = mount.querySelector("#hr-body");
  if (active === "emp") return hrEmployees(body);
  if (active === "att") return hrAttendance(body);
  return hrPayroll(body);
}

async function hrEmployees(body) {
  const rows = await rest("employees", { order: "name.asc" });
  body.innerHTML = `<div class="toolbar" style="margin-bottom:10px">
      <button class="btn btn-primary btn-sm" id="hr-add">+ موظف جديد</button>
      <span class="muted" style="font-size:12px">المرتب = أساسي + بدلات − خصومات − غياب − تأمين</span></div>
    <div class="table-wrap" style="max-height:none"><table>
      <thead><tr><th>الموظف</th><th class="col-opt">الوظيفة</th><th>الأساسي</th><th class="col-opt">بدلات</th><th class="col-opt">خصومات</th><th class="col-opt">تأمين %</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${rows.map(e => `<tr data-id="${esc(e.id)}">
        <td><b>${esc(e.name)}</b><div class="muted" style="font-size:11px">${esc(e.phone || "")}</div></td>
        <td class="col-opt">${esc(e.position || "—")}</td>
        <td>${money(e.basic_salary)}</td>
        <td class="col-opt">${money(e.allowances)}</td>
        <td class="col-opt">${money(e.other_deductions)}</td>
        <td class="col-opt">${num(e.insurance_rate, 0)}%</td>
        <td>${e.active ? '<span class="badge badge-green">شغال</span>' : '<span class="badge badge-gray">موقوف</span>'}</td>
        <td><button class="icon-btn" data-edit>${ic("settings", 14)}</button></td>
      </tr>`).join("") || `<tr><td colspan="8"><div class="empty">مفيش موظفين — اضغط «موظف جديد»</div></td></tr>`}</tbody>
    </table></div>`;
  body.querySelector("#hr-add").onclick = () => hrEmployeeForm(null, () => hrEmployees(body));
  body.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
    const id = b.closest("tr").dataset.id;
    hrEmployeeForm(rows.find(x => x.id === id), () => hrEmployees(body));
  });
}

function hrEmployeeForm(e, after) {
  const m = modal({
    title: e ? "تعديل موظف" : "موظف جديد",
    wide: true,
    body: `<div class="grid3">
        <label class="field"><span>الاسم *</span><input id="he-name" value="${esc(e ? e.name : "")}"></label>
        <label class="field"><span>كود</span><input id="he-code" dir="ltr" value="${esc(e ? e.code || "" : "")}"></label>
        <label class="field"><span>الوظيفة</span><input id="he-pos" value="${esc(e ? e.position || "" : "")}"></label>
        <label class="field"><span>التليفون</span><input id="he-phone" dir="ltr" value="${esc(e ? e.phone || "" : "")}"></label>
        <label class="field"><span>تاريخ التعيين</span><input id="he-date" type="date" value="${esc(e ? e.hire_date || "" : new Date().toLocaleDateString("en-CA"))}"></label>
        <label class="field"><span>المرتب الأساسي</span><input id="he-basic" type="number" step="0.01" value="${e ? Number(e.basic_salary) : 0}"></label>
        <label class="field"><span>بدلات</span><input id="he-all" type="number" step="0.01" value="${e ? Number(e.allowances) : 0}"></label>
        <label class="field"><span>خصومات ثابتة</span><input id="he-ded" type="number" step="0.01" value="${e ? Number(e.other_deductions) : 0}"></label>
        <label class="field"><span>تأمين الموظف %</span><input id="he-ins" type="number" step="0.01" value="${e ? Number(e.insurance_rate) : 0}"></label>
      </div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" id="he-save">حفظ</button>`
  });
  m.foot.querySelector("#he-save").onclick = async () => {
    const payload = {
      id: e ? e.id : null,
      name: m.body.querySelector("#he-name").value.trim(),
      code: m.body.querySelector("#he-code").value.trim() || null,
      position: m.body.querySelector("#he-pos").value.trim() || null,
      phone: m.body.querySelector("#he-phone").value.trim() || null,
      hire_date: m.body.querySelector("#he-date").value,
      basic_salary: Number(m.body.querySelector("#he-basic").value || 0),
      allowances: Number(m.body.querySelector("#he-all").value || 0),
      other_deductions: Number(m.body.querySelector("#he-ded").value || 0),
      insurance_rate: Number(m.body.querySelector("#he-ins").value || 0)
    };
    if (!payload.name) { toast("الاسم مطلوب", "err"); return; }
    try {
      const r = await rpc("api_employee_save", { p: payload });
      if (!r || !r.ok) { toast((r && r.message) || "تعذر الحفظ", "err"); return; }
      m.close(); toast("اتحفظ ✅"); after && after();
    } catch (err) { toast(err.message, "err"); }
  };
}

async function hrAttendance(body) {
  const emps = (await rest("employees", { filters: "active=eq.true", order: "name.asc" }));
  const today = new Date().toLocaleDateString("en-CA");
  const first = today.slice(0, 8) + "01";
  body.innerHTML = `<div class="toolbar" style="margin-bottom:10px">
      <label class="field" style="margin:0"><span>الموظف</span><select id="ha-emp">${emps.map(e => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join("")}</select></label>
      <label class="field" style="margin:0"><span>اليوم</span><input id="ha-day" type="date" value="${today}"></label>
      <label class="field" style="margin:0"><span>الحالة</span><select id="ha-status">
        <option value="present">حاضر</option><option value="absent">غايب</option>
        <option value="leave">إجازة</option><option value="half">نص يوم</option></select></label>
      <label class="field" style="margin:0"><span>من</span><input id="ha-in" type="time"></label>
      <label class="field" style="margin:0"><span>إلى</span><input id="ha-out" type="time"></label>
      <button class="btn btn-primary btn-sm" id="ha-save">تسجيل</button>
    </div>
    <div class="toolbar" style="margin-bottom:10px">
      <label class="field" style="margin:0"><span>عرض شهر</span><input id="ha-month" type="month" value="${today.slice(0, 7)}"></label>
      <button class="btn btn-ghost btn-sm" id="ha-load">عرض</button>
    </div>
    <div id="ha-out"><div class="empty">اختار شهر واضغط عرض</div></div>`;
  body.querySelector("#ha-save").onclick = async () => {
    const r = await rpc("api_attendance_save", {
      p_employee: body.querySelector("#ha-emp").value,
      p_day: body.querySelector("#ha-day").value,
      p_status: body.querySelector("#ha-status").value,
      p_in: body.querySelector("#ha-in").value || null,
      p_out: body.querySelector("#ha-out").value || null,
      p_note: null
    });
    if (!r || !r.ok) { toast((r && r.message) || "تعذر التسجيل", "err"); return; }
    toast("اتسجل ✅"); body.querySelector("#ha-load").click();
  };
  const load = async () => {
    const m = body.querySelector("#ha-month").value;
    const from = m + "-01";
    const to = new Date(new Date(from).getFullYear(), new Date(from).getMonth() + 1, 0).toLocaleDateString("en-CA");
    const rows = await rest("attendance", { filters: `day=gte.${from}&day=lte.${to}`, order: "day.desc" });
    const name = id => (emps.find(e => e.id === id) || {}).name || "—";
    const label = s => ({ present: "حاضر", absent: "غايب", leave: "إجازة", holiday: "عطلة", half: "نص يوم" }[s] || s);
    body.querySelector("#ha-out").innerHTML = `<div class="table-wrap" style="max-height:none"><table>
      <thead><tr><th>اليوم</th><th>الموظف</th><th>الحالة</th><th>من</th><th>إلى</th></tr></thead>
      <tbody>${rows.map(x => `<tr><td dir="ltr">${esc(x.day)}</td><td>${esc(name(x.employee_id))}</td>
        <td>${esc(label(x.status))}</td><td dir="ltr">${esc(x.check_in || "—")}</td><td dir="ltr">${esc(x.check_out || "—")}</td></tr>`).join("")
        || `<tr><td colspan="5"><div class="empty">مفيش سجلات حضور الشهر ده</div></td></tr>`}</tbody></table></div>`;
  };
  body.querySelector("#ha-load").onclick = load;
  load();
}

async function hrPayroll(body) {
  const month = new Date().toISOString().slice(0, 7);
  body.innerHTML = `<div class="toolbar" style="margin-bottom:10px">
      <label class="field" style="margin:0"><span>الشهر</span><input id="hp-month" type="month" value="${month}"></label>
      <button class="btn btn-primary btn-sm" id="hp-prepare">تجهيز المسير</button>
      <button class="btn btn-ghost btn-sm" id="hp-print">طباعة</button>
    </div>
    <div id="hp-out"><div class="empty">جارٍ التحميل…</div></div>`;
  const draw = async () => {
    const r = await rpc("api_payroll_list", { p_month: null });
    const out = body.querySelector("#hp-out");
    if (!r || !r.ok) { out.innerHTML = `<div class="empty">${esc((r && r.message) || "تعذر التحميل")}</div>`; return; }
    out.innerHTML = (r.rows || []).map(run => `<div class="panel" style="margin-bottom:12px">
        <div class="panel-head"><h3>مسير ${esc(String(run.month).slice(0, 7))}</h3><div class="spacer"></div>
          ${run.status === "posted" ? '<span class="badge badge-green">مرحّل</span>' : `<button class="btn btn-primary btn-sm" data-post="${esc(run.run_id)}">ترحيل المسير</button>`}
          <span class="muted" style="margin-inline-start:8px">إجمالي ${money(run.total)}</span></div>
        <div class="panel-body" style="padding:0"><div class="table-wrap" style="max-height:none"><table>
          <thead><tr><th>الموظف</th><th>أساسي</th><th class="col-opt">بدلات</th><th class="col-opt">غياب</th><th class="col-opt">تأمين</th><th>الصافي</th></tr></thead>
          <tbody>${(run.items || []).map(i => `<tr><td>${esc(i.employee)}</td><td>${money(i.basic)}</td>
            <td class="col-opt">${money(i.allowances)}</td>
            <td class="col-opt">${i.absence_days ? i.absence_days + " يوم (" + money(i.absence_deduction) + ")" : "—"}</td>
            <td class="col-opt">${money(i.insurance)}</td><td><b>${money(i.net)}</b></td></tr>`).join("")}</tbody>
        </table></div></div></div>`).join("") || `<div class="empty">مفيش مسيرات لسه — اضغط «تجهيز المسير»</div>`;
    out.querySelectorAll("[data-post]").forEach(b => b.onclick = async () => {
      if (!confirm("ترحيل المسير بيعمل قيد مرتبات نهائي. تأكد؟")) return;
      const r2 = await rpc("api_payroll_post", { p_run: b.dataset.post });
      if (!r2 || !r2.ok) { toast((r2 && r2.message) || "تعذر الترحيل", "err"); return; }
      toast("اترحّل ✅"); draw();
    });
  };
  body.querySelector("#hp-prepare").onclick = async () => {
    const m = body.querySelector("#hp-month").value + "-01";
    const r = await rpc("api_payroll_prepare", { p_month: m });
    if (!r || !r.ok) { toast((r && r.message) || "تعذر التجهيز", "err"); return; }
    toast(`اتجهز مسير ${r.employees} موظف بإجمالي ${money(r.total)}`);
    draw();
  };
  body.querySelector("#hp-print").onclick = () => printPage("doc");
  draw();
}
