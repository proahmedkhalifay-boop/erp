/* core.js — الحالة، الاتصال بـ Supabase، الكاش الأوفلاين، طابور المزامنة، واجهة مساعدة */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};

const S = {
  session: LS.get("sm.session", null),   // {token, user, store, warehouses}
  warehouseId: LS.get("sm.warehouse", null),
  online: navigator.onLine,
  cache: {},                              // table -> rows
  syncing: false
};

const TABLES = ["warehouses", "categories", "units", "items", "item_units", "item_barcodes",
  "customers", "suppliers", "store_settings", "stores", "app_users", "plans", "item_stock", "screen_settings", "accounts", "price_lists", "item_prices", "purchase_orders", "purchase_order_items", "supplier_item_prices", "transfers", "transfer_items", "item_batches", "audit_log", "recurring_expenses", "doc_attachments", "promotions", "sales", "cash_movements", "sales_docs", "sales_doc_items", "cost_centers", "employees"];

/* ---------- أدوات عامة ---------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2));

function money(n) {
  const v = Number(n || 0);
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + " " + CFG.CURRENCY;
}
function num(n, d) {
  const v = Number(n || 0);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: d == null ? 3 : d }).format(v);
}
const STORE_TZ = "Africa/Cairo";
function screenCfg(screen) {
  const row = (cacheGet("screen_settings") || []).find(x => x.screen === screen && x.store_id === storeId());
  return (row && row.settings) || {};
}

function fmtDT(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v).slice(0, 16).replace("T", " ");
  try {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
    return `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
  } catch (e) { return d.toISOString().slice(0, 16).replace("T", " "); }
}

function today() {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TZ }).format(new Date()); }
  catch (e) { return new Date().toISOString().slice(0, 10); }
}

function toast(msg, kind) {
  const t = document.createElement("div");
  t.className = "toast" + (kind ? " " + kind : "");
  t.textContent = msg;
  $("#toasts").appendChild(t);
  setTimeout(() => { t.style.opacity = "0"; t.style.transform = "translateY(8px)"; }, 2600);
  setTimeout(() => t.remove(), 3100);
}

function modal({ title, body, footer, wide }) {
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal" ${wide ? 'style="max-width:820px"' : ""}>
      <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close>✕</button></div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ""}
    </div>`;
  $("#modal-root").appendChild(back);
  // مساحة سفلية في جسم النموذج تساوي ارتفاع شريط الأزرار عشان آخر عنصر يبان كامل فوقه
  const footEl = $(".modal-foot", back), bodyEl = $(".modal-body", back);
  const padForFoot = () => {
    if (!footEl || !bodyEl) return;
    bodyEl.style.paddingBottom = (footEl.offsetHeight + 18) + "px";
  };
  padForFoot();
  window.addEventListener("resize", padForFoot);
  const close = () => { window.removeEventListener("resize", padForFoot); back.remove(); };
  back.addEventListener("click", (e) => { if (e.target === back || e.target.closest("[data-close]")) close(); });
  return { el: back, body: $(".modal-body", back), foot: $(".modal-foot", back), close };
}

function confirmBox(msg, okLabel) {
  return new Promise((resolve) => {
    const m = modal({
      title: "تأكيد",
      body: `<p>${esc(msg)}</p>`,
      footer: `<button class="btn btn-ghost" data-no>إلغاء</button>
               <button class="btn btn-danger" data-yes>${esc(okLabel || "تأكيد")}</button>`
    });
    m.foot.querySelector("[data-no]").onclick = () => { m.close(); resolve(false); };
    m.foot.querySelector("[data-yes]").onclick = () => { m.close(); resolve(true); };
  });
}

/* ---------- الاتصال ---------- */
function apiReady() { return CFG.SUPABASE_URL.indexOf("YOUR-PROJECT") === -1 && CFG.SUPABASE_ANON_KEY.indexOf("YOUR-ANON") === -1; }
function token() { return S.session ? S.session.token : null; }

function headers(extra) {
  const h = {
    "apikey": CFG.SUPABASE_ANON_KEY,
    "Authorization": "Bearer " + CFG.SUPABASE_ANON_KEY,
    "Content-Type": "application/json"
  };
  if (token()) h["x-store-token"] = token();
  return Object.assign(h, extra || {});
}

function timeoutSignal(ms) {
  try { const c = new AbortController(); setTimeout(() => c.abort(), ms || 15000); return c.signal; } catch (e) { return undefined; }
}

async function rpc(fn, args) {
  if (!apiReady()) throw new Error("لم يتم ربط قاعدة البيانات بعد");
  const res = await fetch(CFG.SUPABASE_URL + "/rest/v1/rpc/" + fn, {
    method: "POST", headers: headers(), body: JSON.stringify(args || {}), signal: timeoutSignal(15000)
  });
  const txt = await res.text();
  let data; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
  if (!res.ok) throw new Error((data && (data.message || data.hint)) || ("خطأ " + res.status));
  return data;
}

async function rest(table, { select = "*", filters = "", order = "", limit = 0, method = "GET", body = null, prefer = "" } = {}) {
  if (!apiReady()) throw new Error("لم يتم ربط قاعدة البيانات بعد");
  // فلتر بمعرّف فاضي (محل/فرع مش متحدد) مش بيتبعت للسيرفر — بيرجع خطأ uuid مش مفهوم
  if (/=eq\.(null|undefined)\b/.test(filters)) {
    const err = new Error("مفيش محل متحدد في الجلسة — اختار المحل أو ادخل بكود محل");
    err.kind = "no_store"; err.status = 422; throw err;
  }
  let url = CFG.SUPABASE_URL + "/rest/v1/" + table + "?select=" + encodeURIComponent(select);
  if (filters) url += "&" + filters;
  if (order) url += "&order=" + encodeURIComponent(order);
  if (limit) url += "&limit=" + limit;
  const res = await fetch(url, {
    method,
    headers: headers(prefer ? { Prefer: prefer } : {}),
    body: body ? JSON.stringify(body) : undefined,
    signal: timeoutSignal(15000)
  });
  const txt = await res.text();
  let data; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
  if (res.ok && !S.online) setNet(true);
  else if (!res.ok && !S.online && res.status < 500 && res.status !== 408 && res.status !== 429) setNet(true);
  if (!res.ok) {
    const msg = (data && (data.message || data.hint || data.details)) || ("خطأ " + res.status);
    const err = new Error(msg); err.status = res.status; err.data = data; throw err;
  }
  return data;
}

/* ---------- الكاش + المزامنة ---------- */
/* السعر المعلن للوحدة: سعر الوحدة لو متحدد، وإلا سعر الصنف × المعامل */
function declaredPrice(item, unitId, factor) {
  if (!item) return 0;
  const iu = (cacheGet("item_units") || []).find(u => u.item_id === item.id && u.unit_id === unitId);
  if (iu && Number(iu.sale_price) > 0) return Number(iu.sale_price);
  const f = Number(factor || (iu ? iu.factor : 1) || 1);
  return Math.round(Number(item.sale_price || 0) * f * 100) / 100;
}
/* بيع بأقل من السعر المعلن؟ (بنقارن بفرق نصف قرش) */
function belowListPrice(item, unitId, factor, unitPrice) {
  const d = declaredPrice(item, unitId, factor);
  return d > 0 && Number(unitPrice || 0) < d - 0.005;
}

function cacheGet(table) {
  if (!S.cache[table]) S.cache[table] = LS.get("sm.cache." + table, []);
  return S.cache[table];
}
function cacheSet(table, rows) { S.cache[table] = rows; LS.set("sm.cache." + table, rows); }

function cacheMerge(table, rows) {
  const byId = new Map(cacheGet(table).map(r => [r.id, r]));
  (rows || []).forEach(r => byId.set(r.id, Object.assign(byId.get(r.id) || {}, r)));
  cacheSet(table, Array.from(byId.values()));
}

function cacheRemove(table, id) { cacheSet(table, cacheGet(table).filter(r => r.id !== id)); }

function scopeIds(table) {
  const u = (S.session && S.session.user) || {};
  if (u.role === "super_admin" || u.role === "store_manager") return null;
  const ids = table === "warehouses" ? u.warehouse_ids : (table === "accounts" ? u.account_ids : null);
  return (Array.isArray(ids) && ids.length) ? ids : null;
}

function scopeFilter(table, rows) {
  const ids = scopeIds(table);
  if (!ids) return rows;
  return (rows || []).filter(r => ids.includes(r.id));
}

function storeId() {
  if (!S.session) return null;
  const st = S.session.store;
  if (st && typeof st === "object") return st.id || null;
  return st || LS.get("sm.store_id", null);
}

async function refreshTable(table) {
  if (!apiReady() || !token()) return cacheGet(table);
  const filters = table === "stores" || table === "app_users" || table === "plans"
    ? "" : "store_id=eq." + storeId();
  // من غير order: بعض الجداول مش فيها created_at وكان بيرجع 400 ويزوّد ضوضاء في الكونسول
  // الأصناف بتتقرا من items_view: بترجع سعر الشراء null لغير المصرح لهم (الكاشير)
  const src = table === "items" ? "items_view" : table;
  let rows = await rest(src, { filters, limit: 2000 });
  rows = scopeFilter(table, rows);
  cacheSet(table, rows);
  return rows;
}

async function refreshAll(tables) {
  let list = tables || ["warehouses", "categories", "units", "items", "item_units", "item_barcodes", "customers", "suppliers", "store_settings", "item_stock", "screen_settings", "accounts", "price_lists", "item_prices", "purchase_orders", "purchase_order_items", "supplier_item_prices", "transfers", "transfer_items", "item_batches", "audit_log", "recurring_expenses", "doc_attachments", "promotions", "sales", "cash_movements", "sales_docs", "sales_doc_items", "cost_centers"];
  if (!tables && S.session && S.session.user.role === "super_admin") list = list.concat(["stores", "app_users", "plans"]);
  let ok = 0;
  // ٦ طلبات مع بعض بدل واحد ورا التاني — الإقلاع كان بياخد ٤-٥ ثواني على النت البطيء
  for (let i = 0; i < list.length; i += 6) {
    const part = list.slice(i, i + 6);
    const res = await Promise.all(part.map(t => refreshTable(t).then(() => 1).catch(() => 0)));
    ok += res.reduce((a, b) => a + b, 0);
  }
  // نجاح أي جدول = متصل. فشل الكل مش دليل انقطاع (ممكن 429 أو طلب اتقطع) → نسأل فحص الاتصال
  if (ok > 0) setNet(true);
  else probeNet();
  await flushOutbox();
  return ok;
}

/* ---------- طابور الكتابة (أوفلاين) ---------- */
function outbox() { return LS.get("sm.outbox", []); }
function outboxSet(q) { LS.set("sm.outbox", q); renderOutboxBadge(); }
function queueOp(op) { const q = outbox(); q.push(Object.assign({ op_id: uid(), ts: Date.now() }, op)); outboxSet(q); }
function renderOutboxBadge() {
  const n = outbox().length;
  const pill = $("#net-pill");
  if (!pill) return;
  if (n) { pill.textContent = "بانتظار المزامنة: " + n; pill.classList.add("warn"); }
  else { pill.textContent = S.online ? "متصل" : "أوفلاين"; pill.classList.toggle("warn", !S.online); }
}

async function flushOutbox() {
  if (!apiReady() || !token() || S.syncing) return;
  const q = outbox();
  if (!q.length) { renderOutboxBadge(); return; }
  S.syncing = true;
  const remain = [];
  for (const item of q) {
    try {
      if (item.table === "items") {
        // الأصناف ملهاش كتابة مباشرة من الـAPI — بتمر على الدالة
        if (item.kind === "delete") await rpc("api_item_delete", { p_id: item.id });
        else await rpc("api_item_save", { p: Object.assign({}, item.payload, item.kind === "update" ? { id: item.id } : {}) });
      }
      else if (item.kind === "insert") await rest(item.table, { method: "POST", body: item.payload, prefer: "return=representation" });
      else if (item.kind === "update") await rest(item.table, { method: "PATCH", filters: "id=eq." + item.id, body: item.payload, prefer: "return=representation" });
      else if (item.kind === "delete") await rest(item.table, { method: "DELETE", filters: "id=eq." + item.id });
      else if (item.kind === "rpc") await rpc(item.fn, item.args);
      else if (item.kind === "sale") {
        const r = await rpc("api_post_sale", { p: item.payload });
        if (!r || !r.ok) {
          if (r && (r.error === "forbidden" || r.error === "no_shift")) { toast("فواتير أوفلاين مرفوضة: " + (r.message || ""), "err"); continue; }
          if (r && r.error === "insufficient_stock") {
            // تعارض أوفلاين: صنف اتباع على جهاز تاني وخلص
            toast("فاتورة أوفلاين مرفوضة — " + (r.message || "الرصيد مش كافي") + ". راجع الفاتورة قبل إعادة المحاولة.", "err");
            LS.set("sm.conflict", (LS.get("sm.conflict", []) || []).concat([{ at: Date.now(), message: r.message, items: r.items }]));
            continue;
          }
          throw new Error((r && r.message) || "sale failed");
        }
      }
    } catch (e) {
      if (e.status && e.status >= 400 && e.status < 500) { toast("عملية لم تُقبل: " + e.message, "err"); continue; }
      remain.push(item);
    }
  }
  S.syncing = false;
  outboxSet(remain);
  if (q.length && !remain.length) toast("تمت مزامنة " + q.length + " عملية ✅");
}

/* ---------- كتابة موحدة ---------- */
async function saveRow(table, row, isNew) {
  const now = new Date().toISOString();
  const payload = Object.assign({}, row);
  if (isNew) {
    payload.id = payload.id || uid();
    payload.created_at = payload.created_at || now;
    payload.updated_at = now;
    if (table !== "stores" && table !== "app_users" && table !== "plans") payload.store_id = storeId();
    cacheMerge(table, [payload]);
    if (!S.online) { queueOp({ kind: "insert", table, payload }); return payload; }
    try {
      if (table === "items") {
        const r = await rpc("api_item_save", { p: payload });
        if (!r || !r.ok) { const er = new Error((r && r.message) || "تعذر حفظ الصنف"); er.status = 400; throw er; }
        cacheMerge(table, [r.item]);
        return r.item;
      }
      const out = await rest(table, { method: "POST", body: payload, prefer: "return=representation" });
      if (out && out[0]) cacheMerge(table, out);
      return (out && out[0]) || payload;
    } catch (e) { if (isNetError(e)) setNet(false); if (isNetError(e)) queueOp({ kind: "insert", table, payload }); throw e; }
  }
  payload.updated_at = now;
  delete payload.created_at;
  cacheMerge(table, [Object.assign({ id: row.id }, payload)]);
  if (!S.online) { queueOp({ kind: "update", table, id: row.id, payload }); return row; }
  try {
    if (table === "items") {
      const r = await rpc("api_item_save", { p: Object.assign({}, payload, { id: row.id }) });
      if (!r || !r.ok) { const er = new Error((r && r.message) || "تعذر حفظ الصنف"); er.status = 400; throw er; }
      cacheMerge(table, [r.item]);
      return r.item;
    }
    const out = await rest(table, { method: "PATCH", filters: "id=eq." + row.id, body: payload, prefer: "return=representation" });
    if (out && out[0]) cacheMerge(table, out);
    return (out && out[0]) || row;
  } catch (e) { if (isNetError(e)) setNet(false); if (isNetError(e)) queueOp({ kind: "update", table, id: row.id, payload }); throw e; }
}

async function deleteRow(table, id) {
  cacheRemove(table, id);
  if (!S.online) { queueOp({ kind: "delete", table, id }); return; }
  try {
    if (table === "items") {
      const r = await rpc("api_item_delete", { p_id: id });
      if (!r || !r.ok) { const er = new Error((r && r.message) || "تعذر حذف الصنف"); er.status = 400; throw er; }
      return;
    }
    await rest(table, { method: "DELETE", filters: "id=eq." + id });
  }
  catch (e) { if (isNetError(e)) setNet(false); if (isNetError(e)) queueOp({ kind: "delete", table, id }); throw e; }
}

/* ---------- حالة الشبكة ---------- */
/* رسالة صادقة: «محتاج نت» للحالات اللي الشبكة فيها السبب بس */
function errMsg(e, fallback) {
  const base = fallback || "تعذر تحميل البيانات";
  if (isNetError(e)) return base + " — النت مش واصل للسيرفر";
  return "خطأ: " + ((e && (e.message || e.error)) || base);
}

/* ---------- حالة الشبكة ---------- */
/* رفض من السيرفر (اسم مكرر، صلاحية، رصيد…) مش معناه إن النت قاطع */
function isNetError(e) {
  if (!e) return false;
  const st = e.status;
  if (!st) return true;
  return st >= 500 || st === 408 || st === 429;
}

/* فحص اتصال حقيقي: أي رد من السيرفر (حتى 4xx) معناه النت شغال */
let netProbeBusy = false;
async function probeNet() {
  if (!apiReady() || netProbeBusy) return S.online;
  netProbeBusy = true;
  try {
    const res = await fetch(CFG.SUPABASE_URL + "/rest/v1/units?select=id&limit=1", { headers: headers(), signal: timeoutSignal(7000) });
    setNet(!!res);
  } catch (e) { setNet(false); }
  netProbeBusy = false;
  return S.online;
}

function setNet(online) {
  S.online = online;
  const dot = $("#net-dot"), txt = $("#net-text"), pill = $("#net-pill");
  if (dot) dot.classList.toggle("off", !online);
  if (txt) txt.textContent = online ? "متصل — البيانات بتتزامن" : "أوفلاين — الشغل محفوظ وبيروح لوحده لما النت يرجع";
  if (pill) { pill.textContent = online ? "متصل" : "أوفلاين"; pill.classList.toggle("warn", !online); }
  document.querySelectorAll("[data-net-banner]").forEach(b => { b.style.display = online ? "none" : ""; });
  document.querySelectorAll("[data-net-badge]").forEach(b => {
    b.textContent = online ? "متصل" : "أوفلاين";
    b.className = "badge " + (online ? "badge-green" : "badge-amber");
  });
  renderOutboxBadge();
}

window.addEventListener("online", () => { probeNet().then(() => flushOutbox()).then(() => refreshAll()); });
setInterval(() => probeNet(), 45000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) probeNet(); });
window.addEventListener("offline", () => setNet(false));

/* خانات التاريخ: عرض عربي يوم/شهر/سنة مع منتقي تقويم أصلي */
function arDateSync(inp){
  const disp = inp.parentNode && inp.parentNode.querySelector(".date-ar-disp");
  if (!disp) return;
  const v = inp.value || "";
  disp.value = v ? (v.slice(8,10) + "/" + v.slice(5,7) + "/" + v.slice(0,4)) : "";
}
function enhanceDateInputs(root){
  (root || document).querySelectorAll('input[type="date"]:not([data-ar])').forEach(inp => {
    inp.dataset.ar = "1";
    const wrap = document.createElement("span");
    wrap.className = "date-ar-wrap";
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    const disp = document.createElement("input");
    disp.type = "text"; disp.readOnly = true; disp.className = "date-ar-disp";
    disp.dir = "rtl"; disp.placeholder = "يوم / شهر / سنة";
    disp.setAttribute("aria-label", "التاريخ");
    wrap.appendChild(disp);
    inp.classList.add("date-ar-native");
    arDateSync(inp);
    ["input","change"].forEach(ev => inp.addEventListener(ev, () => arDateSync(inp)));
    disp.addEventListener("click", () => { try { inp.showPicker(); } catch (e) { inp.focus(); inp.click(); } });
  });
}
function watchDateInputs(){
  enhanceDateInputs(document);
  const mo = new MutationObserver(muts => {
    muts.forEach(m => m.addedNodes && m.addedNodes.forEach(n => {
      if (n.nodeType === 1) enhanceDateInputs(n);
    }));
  });
  mo.observe(document.body, { childList: true, subtree: true });
}
document.addEventListener("DOMContentLoaded", watchDateInputs);

/* تفصيل الكمية على وحدات الصنف: 240 قطعة = 3 بالته + 2 كرتونة */
function unitBreakdown(itemId, baseQty) {
  const units = (cacheGet("item_units") || []).filter(u => u.item_id === itemId && Number(u.factor) > 0);
  if (!units.length) return "";
  const base = units.find(u => u.is_base) || units.reduce((a, b) => Number(a.factor) <= Number(b.factor) ? a : b);
  const baseName = refName("units", base.unit_id) || "";
  const qty = Number(baseQty || 0);
  const parts = [];
  let rest = qty;
  units.filter(u => !u.is_base && Number(u.factor) > Number(base.factor))
    .sort((a, b) => Number(b.factor) - Number(a.factor))
    .forEach(u => {
      const f = Number(u.factor);
      const n = Math.floor(rest / f + 1e-9);
      if (n > 0) { parts.push(num(n, 3) + " " + (refName("units", u.unit_id) || "")); rest = Math.round((rest - n * f) * 1000) / 1000; }
    });
  if (rest > 0) parts.push(num(rest, 3) + " " + baseName);
  const head = num(qty, 3) + " " + baseName;
  return parts.length > 1 ? head + " = " + parts.join(" + ") : head;
}

/* ===== إضافة سريعة للبيانات الأساسية من أي شاشة ===== */
const QUICK_ADD = {
  categories: { title: "قسم جديد", table: "categories", fields: [["name", "اسم القسم", "text", true]] },
  units: { title: "وحدة جديدة", table: "units", fields: [["name", "اسم الوحدة", "text", true], ["symbol", "الرمز", "text", false]] },
  warehouses: { title: "مخزن جديد", table: "warehouses", fields: [["name", "اسم المخزن", "text", true]] },
  customers: { title: "عميل جديد", table: "customers", fields: [["name", "اسم العميل", "text", true], ["phone", "تليفون", "text", false], ["credit_limit", "حد الائتمان", "number", false]] },
  suppliers: { title: "مورد جديد", table: "suppliers", fields: [["name", "اسم المورد", "text", true], ["phone", "تليفون", "text", false]] },
  items: { title: "صنف جديد", table: "items", fields: [["name", "اسم الصنف", "text", true], ["sale_price", "سعر البيع", "number", false], ["purchase_price", "سعر الشراء", "number", false]] }
};

function quickAdd(table, after) {
  const cfg = QUICK_ADD[table];
  if (!cfg) { toast("النوع ده مش مدعوم للإضافة السريعة", "err"); return; }
  const m = modal({
    title: cfg.title,
    body: cfg.fields.map(f => `<label class="field"><span>${esc(f[1])}${f[3] ? " *" : ""}</span>
        <input data-qk="${esc(f[0])}" type="${f[2]}" ${f[2] === "number" ? 'step="0.01"' : ""}></label>`).join("")
      + `<small class="muted">هيتضاف للمحل الحالي ويظهر في كل الشاشات على طول${navigator.onLine === false ? " — وهيترفع لما النت يرجع" : ""}.</small>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ</button>`
  });
  m.foot.querySelector("[data-save]").onclick = async () => {
    const row = {};
    let missing = false;
    cfg.fields.forEach(f => {
      const el = m.body.querySelector(`[data-qk="${f[0]}"]`);
      const v = el ? el.value.trim() : "";
      if (f[3] && !v) missing = true;
      row[f[0]] = f[2] === "number" ? (v ? Number(v) : 0) : (v || null);
    });
    if (missing) { toast("اكمل الحقول المطلوبة", "err"); return; }
    try {
      const saved = await saveRow(cfg.table, row, true);
      m.close();
      toast("اتضاف ✅");
      await refreshAll([cfg.table]).catch(() => {});
      if (after) after(saved);
    } catch (e) {
      const msg = String(e.message || "");
      toast(/duplicate|unique/i.test(msg) ? "الاسم ده موجود بالفعل — اختار اسم تاني" : msg, "err");
    }
  };
}

/* زر + جنب أي قائمة اختيار */
function addQuickBtn(selectEl, table, afterPick) {
  if (!selectEl || !selectEl.parentNode) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-ghost btn-sm";
  btn.textContent = "+";
  btn.title = "إضافة سريعة";
  btn.style.cssText = "margin-inline-start:6px;padding:4px 9px;font-weight:700";
  btn.onclick = () => quickAdd(table, (row) => {
    if (row && row.id) {
      const opt = document.createElement("option");
      opt.value = row.id;
      opt.textContent = row.name;
      selectEl.appendChild(opt);
      selectEl.value = row.id;
    }
    if (afterPick) afterPick(row);
  });
  selectEl.parentNode.appendChild(btn);
}
