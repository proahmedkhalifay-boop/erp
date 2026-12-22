/* whatsapp.js — إرسال الإيصال وكشف الحساب على واتساب (مجاني، بدون أي API مدفوع) */

/* تحويل رقم مصري/دولي لصيغة wa.me (أرقام بس + كود الدولة) */
function waNormalize(raw) {
  let d = String(raw == null ? "" : raw).replace(/[^\d]/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "20" + d.slice(1);          // 01012345678 → 201012345678
  if (d.length === 10 && d.startsWith("1")) d = "20" + d; // 1012345678 → 201012345678
  if (d.length < 8) return null;
  return d;
}

function waStoreName() {
  const st = (cacheGet("store_settings") || [])[0] || {};
  const s = (S.session && S.session.store) || {};
  return st.store_name || s.name || "المحل";
}

/* فتح واتساب برسالة جاهزة */
function waOpen(phone, text, opts) {
  const p = waNormalize(phone);
  if (!p) { toast("العميل مالوش رقم واتساب مسجل — ضيفه من شاشة العملاء", "err"); return false; }
  const url = "https://wa.me/" + p + "?text=" + encodeURIComponent(text);
  const w = window.open(url, "_blank");
  if (!w) toast("المتصفح منع فتح واتساب — اسمح بالنوافذ المنبثقة", "warn");
  if (!(opts && opts.silent)) toast("اتفتح واتساب بالرسالة — اضغط إرسال");
  return true;
}

/* نص الإيصال من فاتورة */
function waReceiptText(r) {
  const s = r.sale || r;
  const items = r.items || [];
  const money2 = (v) => Number(v || 0).toFixed(2);
  const lines = [];
  lines.push("*" + waStoreName() + "*");
  lines.push("فاتورة: " + (s.invoice_no || "—"));
  lines.push("التاريخ: " + fmtDT(s.sale_date || s.created_at));
  const cust = (cacheGet("customers") || []).find(c => c.id === s.customer_id);
  if (cust) lines.push("العميل: " + cust.name);
  lines.push("----------------");
  items.forEach(it => {
    lines.push(`${it.name} — ${Number(it.qty || 0)} × ${money2(it.unit_price)} = ${money2(it.total)}`);
  });
  lines.push("----------------");
  if (Number(s.discount) > 0) lines.push("الخصم: " + money2(s.discount));
  if (Number(s.addition) > 0) lines.push("الإضافة: " + money2(s.addition));
  lines.push("*الإجمالي: " + money2(s.total) + "*");
  lines.push("المدفوع: " + money2(s.paid));
  if (Number(s.due) > 0) lines.push("*المتبقي: " + money2(s.due) + "*");
  lines.push("");
  lines.push("شكرًا لتعاملكم معنا 🌿");
  lines.push("تم بواسطة El yaqeen ERP system");
  return lines.join("\n");
}

/* إرسال إيصال فاتورة بالمعرّف */
async function waSendSale(saleId) {
  try {
    const r = await rpc("api_sale_receipt", { p_sale_id: saleId });
    if (!r || !r.ok) throw new Error((r && r.message) || "تعذر جلب الفاتورة");
    const cust = (cacheGet("customers") || []).find(c => c.id === (r.sale || {}).customer_id);
    const phone = (cust && cust.phone) || prompt("رقم واتساب العميل (لو مش مسجل):", "");
    if (!phone) return;
    waOpen(phone, waReceiptText(r));
  } catch (e) { toast(errMsg(e, "محتاج نت لجلب الفاتورة"), "err"); }
}

/* نص كشف الحساب */
function waStatementText(r) {
  const money2 = (v) => Number(v || 0).toFixed(2);
  const lines = [];
  lines.push("*" + waStoreName() + "*");
  lines.push("*كشف حساب* — " + (r.name || ""));
  lines.push("التاريخ: " + new Date().toLocaleDateString("en-GB"));
  lines.push("----------------");
  (r.rows || []).slice(0, 40).forEach(x => {
    lines.push(`${String(x.date || "").slice(0, 10)} · ${x.doc || "—"} · ${money2(x.total)} (مدفوع ${money2(x.paid)})`);
  });
  lines.push("----------------");
  lines.push("إجمالي الفواتير: " + money2(r.total));
  lines.push("المدفوع: " + money2(r.paid));
  lines.push("*المتبقي: " + money2(r.due) + "*");
  lines.push("");
  lines.push("لو فيه أي استفسار كلّمنا 🌿");
  return lines.join("\n");
}

async function waSendStatement(type, id) {
  try {
    const r = await rpc("api_party_statement", { p_type: type, p_id: id });
    if (!r || !r.ok) throw new Error((r && r.message) || "تعذر جلب الكشف");
    const table = type === "customer" ? "customers" : "suppliers";
    const party = (cacheGet(table) || []).find(x => x.id === id) || {};
    const phone = party.phone || r.phone || prompt("رقم واتساب (لو مش مسجل):", "");
    if (!phone) return;
    waOpen(phone, waStatementText(r));
  } catch (e) { toast(errMsg(e, "محتاج نت لجلب كشف الحساب"), "err"); }
}
