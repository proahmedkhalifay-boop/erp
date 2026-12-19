// mock/server.js — سيرفر تجريبي لمحاكاة Supabase لاختبار الواجهة (لا يُنشر)
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const now = () => new Date().toISOString();
const id = (p) => p + "-" + Math.random().toString(16).slice(2, 10);

const db = {
  plans: [
    { id: "pl-basic", code: "basic", name: "الأساسية", max_users: 3, max_warehouses: 1, price_monthly: 0, features: { pos: true } },
    { id: "pl-pro", code: "pro", name: "الاحترافية", max_users: 10, max_warehouses: 3, price_monthly: 0, features: { pos: true, scale_barcode: true } }
  ],
  stores: [
    { id: "st-1", code: "SM001", name: "سوبر ماركت النور", owner_name: "صاحب السوبر ماركت", phone: "01000000000", plan_id: "pl-pro", status: "active", max_users: 6, max_warehouses: 2, subscription_end: "2027-12-20", created_at: now() },
    { id: "st-2", code: "SM002", name: "سوبر ماركت الأمانة", owner_name: "عم صابر", phone: "01099998888", plan_id: "pl-basic", status: "trial", max_users: 3, max_warehouses: 1, subscription_end: "2027-01-19", created_at: now() }
  ],
  app_users: [
    { id: "u-mgr", store_id: "st-1", username: "manager", full_name: "محمد — مدير المحل", role: "store_manager", active: true, last_login_at: now() },
    { id: "u-cash", store_id: "st-1", username: "cashier", full_name: "سارة — كاشير", role: "cashier", active: true, last_login_at: null },
    { id: "u-stock", store_id: "st-1", username: "stock", full_name: "كريم — مخازن", role: "warehouse", active: true, last_login_at: null },
    { id: "u-mgr2", store_id: "st-2", username: "manager", full_name: "مدير الأمانة", role: "store_manager", active: true, last_login_at: null }
  ],
  warehouses: [
    { id: "wh-1", store_id: "st-1", name: "المخزن الرئيسي", kind: "main", active: true, created_at: now() },
    { id: "wh-2", store_id: "st-1", name: "مخزن الفرع", kind: "branch", active: true, created_at: now() }
  ],
  categories: [
    { id: "c-1", store_id: "st-1", name: "ألبان", active: true, created_at: now() },
    { id: "c-2", store_id: "st-1", name: "مشروبات", active: true, created_at: now() },
    { id: "c-3", store_id: "st-1", name: "بقالة", active: true, created_at: now() },
    { id: "c-4", store_id: "st-1", name: "منظفات", active: true, created_at: now() }
  ],
  units: [
    { id: "un-1", store_id: "st-1", name: "قطعة", symbol: "قطعة", active: true, created_at: now() },
    { id: "un-2", store_id: "st-1", name: "كرتونة", symbol: "كرتونة", active: true, created_at: now() },
    { id: "un-3", store_id: "st-1", name: "كيلو", symbol: "كجم", active: true, created_at: now() }
  ],
  items: [
    { id: "it-1", store_id: "st-1", code: "1000123", name: "لبن جهينة ١ لتر", category_id: "c-1", default_warehouse_id: "wh-1", base_unit_id: "un-3", purchase_price: 22, sale_price: 27, min_qty: 12, active: true, created_at: now() },
    { id: "it-2", store_id: "st-1", code: "1000456", name: "جبنة بيضاء كيلو", category_id: "c-1", default_warehouse_id: "wh-1", base_unit_id: "un-3", purchase_price: 95, sale_price: 120, min_qty: 5, active: true, created_at: now() },
    { id: "it-3", store_id: "st-1", code: "2000001", name: "كوكاكولا ١ لتر", category_id: "c-2", default_warehouse_id: "wh-1", base_unit_id: "un-1", purchase_price: 14, sale_price: 18, min_qty: 24, active: true, created_at: now() },
    { id: "it-4", store_id: "st-1", code: "2000002", name: "مياه معدنية ١.٥ لتر", category_id: "c-2", default_warehouse_id: "wh-1", base_unit_id: "un-1", purchase_price: 4, sale_price: 6, min_qty: 48, active: true, created_at: now() },
    { id: "it-5", store_id: "st-1", code: "3000001", name: "أرز مصري كيلو", category_id: "c-3", default_warehouse_id: "wh-2", base_unit_id: "un-3", purchase_price: 28, sale_price: 35, min_qty: 20, active: true, created_at: now() },
    { id: "it-6", store_id: "st-1", code: "3000002", name: "زيت عافية ١ لتر", category_id: "c-3", default_warehouse_id: "wh-1", base_unit_id: "un-1", purchase_price: 62, sale_price: 72, min_qty: 12, active: true, created_at: now() },
    { id: "it-7", store_id: "st-1", code: "4000001", name: "مسحوق غسيل ٣ كيلو", category_id: "c-4", default_warehouse_id: "wh-1", base_unit_id: "un-1", purchase_price: 110, sale_price: 135, min_qty: 6, active: false, created_at: now() }
  ],
  item_barcodes: [
    { id: "bc-1", store_id: "st-1", item_id: "it-1", unit_id: "un-1", barcode: "6221031001231", kind: "fixed", is_primary: true },
    { id: "bc-2", store_id: "st-1", item_id: "it-1", unit_id: "un-1", barcode: "1000123", kind: "scale", is_primary: false },
    { id: "bc-3", store_id: "st-1", item_id: "it-2", unit_id: "un-3", barcode: "1000456", kind: "scale", is_primary: true },
    { id: "bc-4", store_id: "st-1", item_id: "it-3", unit_id: "un-1", barcode: "6223001234567", kind: "fixed", is_primary: true },
    { id: "bc-5", store_id: "st-1", item_id: "it-5", unit_id: "un-3", barcode: "3000001", kind: "scale", is_primary: true }
  ],
  item_units: [
    { id: "iu-1", store_id: "st-1", item_id: "it-1", unit_id: "un-3", factor: 1, sale_price: 27, is_base: true, is_default_sale: true },
    { id: "iu-2", store_id: "st-1", item_id: "it-1", unit_id: "un-2", factor: 12, sale_price: 310, is_base: false },
    { id: "iu-3", store_id: "st-1", item_id: "it-3", unit_id: "un-1", factor: 1, sale_price: 18, is_base: true }
  ],
  customers: [
    { id: "cu-1", store_id: "st-1", name: "عميل نقدي", opening_balance: 0, credit_limit: 0, active: true, created_at: now() },
    { id: "cu-2", store_id: "st-1", name: "مصطفى علي", phone: "01011112222", opening_balance: 250, credit_limit: 1000, active: true, created_at: now() },
    { id: "cu-3", store_id: "st-1", name: "شركة الأمل", phone: "01033334444", opening_balance: 0, credit_limit: 5000, active: true, created_at: now() }
  ],
  suppliers: [
    { id: "su-1", store_id: "st-1", name: "شركة جهينة", phone: "01111110000", opening_balance: -1200, active: true, created_at: now() },
    { id: "su-2", store_id: "st-1", name: "توزيع الأمانة", phone: "01122223333", opening_balance: 0, active: true, created_at: now() }
  ],
  store_settings: [
    { store_id: "st-1", currency: "EGP", scale_barcode_enabled: true, scale_barcode_prefix: "", scale_item_digits: 7, scale_value_digits: 5, scale_value_type: "weight", scale_weight_unit: "kg", default_tax_rate: 0, invoice_prefix: "SM1" }
  ]
};

const SESSION = { token: "demo-token", user: db.app_users[0], store: db.stores[0] };
const ADMIN_SESSION = { token: "demo-admin", user: { id: "u-sup", username: "admin", full_name: "أحمد — الأدمن الأعلى", role: "super_admin" }, store: null };

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*" });
  res.end(body);
}

function matchFilter(row, key, val) {
  const m = /^eq\.(.*)$/.exec(val);
  if (m) return String(row[key]) === m[1];
  return true;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  let body = "";
  req.on("data", c => body += c);
  req.on("end", () => {
    const p = url.pathname;
    if (p === "/demo-admin") {
      const sup = { token: "demo-admin", user: { id: "u-sup", username: "admin", full_name: "أحمد — الأدمن الأعلى", role: "super_admin" }, store: null };
      let html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
      const inject = `<script>localStorage.setItem("sm.session", ${JSON.stringify(JSON.stringify(sup))});</script>
        <script src="js/config.js"></script>
        <script>CFG.SUPABASE_URL=location.origin;CFG.SUPABASE_ANON_KEY="demo-key";</script>`;
      html = html.replace(/<script src="js\/config\.js[^"]*"><\/script>/, inject);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(html);
    }
    if (p === "/demo" || p === "/demo/") {
      let html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
      const inject = `<script>localStorage.setItem("sm.session", ${JSON.stringify(JSON.stringify(SESSION))});localStorage.setItem("sm.warehouse", JSON.stringify("wh-1"));</script>
        <script src="js/config.js"></script>
        <script>CFG.SUPABASE_URL=location.origin;CFG.SUPABASE_ANON_KEY="demo-key";</script>`;
      html = html.replace(/<script src="js\/config\.js[^"]*"><\/script>/, inject);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(html);
    }
    if (p.startsWith("/rest/v1/rpc/")) {
      const fn = p.replace("/rest/v1/rpc/", "");
      const args = body ? JSON.parse(body) : {};
      if (fn === "api_me") { const sess = (req.headers["x-store-token"] === "demo-admin") ? ADMIN_SESSION : SESSION;
        return json(res, 200, { ok: true, user: sess.user, store: sess.store, warehouse_id: sess.store ? "wh-1" : null }); }
      if (fn === "api_set_warehouse") return json(res, 200, { ok: true });
      if (fn === "api_logout") return json(res, 200, { ok: true });
      if (fn === "api_scale_parse") {
        const code = String(args.p_barcode || "").slice(0, 7);
        const item = db.items.find(i => i.code === code);
        if (!item) return json(res, 200, { ok: false, error: "item_not_found", item_code: code });
        const raw = Number(String(args.p_barcode).slice(-5)) || 0;
        const qty = raw / 1000;
        return json(res, 200, { ok: true, item_id: item.id, name: item.name, qty, unit: "kg", price: Math.round(item.sale_price * qty * 100) / 100, raw });
      }
      return json(res, 200, { ok: false, error: "unknown" });
    }
    if (p.startsWith("/rest/v1/")) {
      const table = p.replace("/rest/v1/", "");
      const rows = db[table];
      if (!rows) return json(res, 404, { message: "no table" });
      if (req.method === "GET") {
        let out = rows.slice();
        for (const [k, v] of url.searchParams) {
          if (["select", "order", "limit"].includes(k)) continue;
          out = out.filter(r => matchFilter(r, k, v));
        }
        return json(res, 200, out);
      }
      if (req.method === "POST") {
        const payload = JSON.parse(body || "{}");
        const row = Object.assign({ id: id(table), created_at: now() }, payload);
        rows.push(row); return json(res, 201, [row]);
      }
      if (req.method === "PATCH") {
        const payload = JSON.parse(body || "{}");
        const fid = url.searchParams.get("id");
        let out = [];
        rows.forEach(r => { if (fid ? "id=eq." + r.id === fid : true) { Object.assign(r, payload); out.push(r); } });
        return json(res, 200, out);
      }
      if (req.method === "DELETE") {
        const fid = url.searchParams.get("id");
        const idx = rows.findIndex(r => "id=eq." + r.id === fid);
        if (idx >= 0) rows.splice(idx, 1);
        return json(res, 200, []);
      }
    }
    // ملفات ثابتة
    const file = path.join(ROOT, p === "/" ? "index.html" : p);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      const ext = path.extname(file);
      const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "application/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
      res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
      return res.end(fs.readFileSync(file));
    }
    json(res, 404, { message: "not found" });
  });
});

server.listen(8099, () => console.log("mock on 8099"));
