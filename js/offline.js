/* offline.js — حسابات محلية للعمليات اللي كانت محتاجة نت
   (فك باركود الميزان · فحص حد الائتمان · ملخص تقفيل الوردية)
   كل دالة بتحاكي نفس منطق دالة السيرفر بالحرف عشان النتيجة تتطابق لما النت يرجع. */

function offR2(v) { return Math.round(Number(v || 0) * 100) / 100; }
function offSettings() { return (cacheGet("store_settings") || [])[0] || {}; }
function offOutbox() { try { return outbox() || []; } catch (e) { return []; } }

/* ---------- ١) باركود الميزان (وزن / سعر) — نفس api_scale_parse ---------- */
function scaleParseLocal(barcode) {
  const s = offSettings();
  if (!s || s.scale_barcode_enabled !== true) return { ok: false, error: "disabled" };
  const code = String(barcode == null ? "" : barcode).trim();
  if (!code) return { ok: false, error: "empty" };
  const prefix = s.scale_barcode_prefix || "";
  if (prefix && code.slice(0, prefix.length) !== prefix) return { ok: false, error: "no_prefix" };
  const itemDigits = Number(s.scale_item_digits || 7);
  const valueDigits = Number(s.scale_value_digits || 5);
  const digits = itemDigits + valueDigits;
  if (code.length < digits) return { ok: false, error: "short" };
  const itemCode = code.slice(code.length - digits, code.length - valueDigits);
  const raw = Number(code.slice(code.length - valueDigits));
  if (!isFinite(raw)) return { ok: false, error: "bad_value" };
  const items = (cacheGet("items") || []).filter(i => !i.deleted_at && i.active !== false);
  const item = items.find(i => String(i.code || "") === itemCode)
    || items.find(i => String(i.code || "") === itemCode.replace(/^0+/, ""));
  if (!item) return { ok: false, error: "item_not_found", item_code: itemCode };
  const salePrice = Number(item.sale_price || 0);
  let qty, price;
  if ((s.scale_value_type || "weight") === "weight") {
    qty = Math.round((raw / 1000) * 1000) / 1000;
    price = offR2(salePrice * qty);
  } else {
    price = offR2(raw / 100);
    qty = salePrice > 0 ? Math.round((price / salePrice) * 1000) / 1000 : 0;
  }
  return { ok: true, item_id: item.id, name: item.name, qty, unit: s.scale_weight_unit || null,
    price, raw, local: true };
}

/* ---------- ٢) حد الائتمان — نفس api_credit_check ---------- */
function creditCheckLocal(customerId, amount) {
  const cust = (cacheGet("customers") || []).find(c => c.id === customerId);
  if (!cust) return { ok: true, has_customer: false };
  const posted = (cacheGet("sales") || []).filter(s => s.customer_id === customerId && s.status === "posted");
  let due = posted.filter(s => Number(s.due) > 0).reduce((a, s) => a + Number(s.due || 0), 0);
  // فواتير لسه في طابور المزامنة (اتعملت أوفلاين) بتتحسب برضه
  offOutbox().forEach(op => {
    if (op.kind !== "sale" || !op.payload || op.payload.customer_id !== customerId) return;
    const pays = Array.isArray(op.payload.payments) ? op.payload.payments : [];
    const credit = pays.filter(p => p && p.method === "credit").reduce((a, p) => a + Number(p.amount || 0), 0);
    if (credit > 0) due += credit;
  });
  const st = offSettings();
  const policy = st.credit_policy || "warn";
  const remind = Number(st.credit_remind_hours || 72);
  const limit = Number(cust.credit_limit || 0);
  const amt = Number(amount || 0);
  const alerts = (cacheGet("credit_alerts") || []).filter(a => a.customer_id === customerId)
    .map(a => new Date(a.created_at).getTime()).filter(t => !isNaN(t)).sort((a, b) => b - a);
  const last = alerts.length ? alerts[0] : null;
  const should = !last || last < Date.now() - Math.max(1, remind) * 3600 * 1000;
  return { ok: true, has_customer: true, policy,
    customer_name: cust.name, limit: offR2(limit), outstanding: offR2(due),
    remaining: offR2(limit - due), amount: offR2(amt),
    over_by: offR2(Math.max(0, due + amt - limit)),
    over: limit > 0 && due + amt > limit, no_limit: limit <= 0,
    should_alert: should, last_alert_at: last, remind_hours: remind, local: true };
}

/* ---------- ٣) ملخص الوردية — نفس api_shift_summary ---------- */
function shiftSummaryLocal(shiftId) {
  const cachedShift = LS.get("sm.shift", null);
  const shift = (cacheGet("shifts") || []).find(s => s.id === shiftId)
    || (S.shift && S.shift.id === shiftId ? S.shift : null)
    || (cachedShift && cachedShift.id === shiftId ? cachedShift : null);
  if (!shift) return { ok: false, error: "not_found", local: true };

  const sales = (cacheGet("sales") || []).filter(s => s.shift_id === shiftId && s.status === "posted");
  const queued = offOutbox().filter(op => op.kind === "sale" && op.payload && op.payload.shift_id === shiftId)
    .map(op => op.payload);

  const opened = shift.opened_at ? new Date(shift.opened_at).getTime() : 0;
  const closed = shift.closed_at ? new Date(shift.closed_at).getTime() : null;
  const returns = (cacheGet("returns") || []).filter(r => {
    if (r.kind !== "sale" || r.status === "void") return false;
    const t = new Date(r.created_at || r.return_date || 0).getTime();
    return t >= opened && (!closed || t <= closed);
  });

  const cash = (cacheGet("cash_movements") || []).filter(m => m.shift_id === shiftId && m.account === "cash");
  let cashIn = cash.filter(m => m.kind === "in").reduce((a, m) => a + Number(m.amount || 0), 0);
  let cashOut = cash.filter(m => m.kind === "out").reduce((a, m) => a + Number(m.amount || 0), 0);

  let salesTotal = sales.reduce((a, s) => a + Number(s.total || 0), 0);
  let creditTotal = sales.filter(s => Number(s.due) > 0).reduce((a, s) => a + Number(s.due || 0), 0);
  let count = sales.length;

  // الفواتير المعلّقة في الطابور بتزود مبيعات الوردية والكاش المتوقع
  queued.forEach(p => {
    const pays = Array.isArray(p.payments) ? p.payments : [];
    const cashPart = pays.filter(x => x && x.method === "cash").reduce((a, x) => a + Number(x.amount || 0), 0);
    const creditPart = pays.filter(x => x && x.method === "credit").reduce((a, x) => a + Number(x.amount || 0), 0);
    const total = Number(p.paid || 0) + creditPart;
    salesTotal += total; count += 1; creditTotal += creditPart; cashIn += cashPart;
  });

  return { ok: true, shift,
    sales_total: offR2(salesTotal), sales_count: count,
    returns_total: offR2(returns.reduce((a, r) => a + Number(r.total || 0), 0)),
    credit_total: offR2(creditTotal),
    cash_in: offR2(cashIn), cash_out: offR2(cashOut),
    // العهدة الافتتاحية مسجلة كحركة دخول، فالمتوقع = الداخل − الخارج (نفس api_shift_summary)
    expected_cash: offR2(cashIn - cashOut),
    local: true, queued_sales: queued.length };
}
