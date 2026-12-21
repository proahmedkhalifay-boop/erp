/* docprint.js — طباعة المستندات: بيع، شراء، مرتجع، تحويل، أمر شراء، سند، قيد */
const DOC_STYLE = {
  sale: { label: "فاتورة مبيعات", cls: "doc-sale" },
  purchase: { label: "فاتورة مشتريات", cls: "doc-purchase" },
  return_sale: { label: "مرتجع بيع", cls: "doc-return" },
  return_purchase: { label: "مرتجع شراء", cls: "doc-return" },
  transfer: { label: "تحويل مخزني", cls: "doc-transfer" },
  purchase_order: { label: "أمر شراء", cls: "doc-po" },
  receipt: { label: "سند قبض", cls: "doc-receipt" },
  payment: { label: "سند صرف", cls: "doc-payment" },
  journal: { label: "قيد يومية", cls: "doc-journal" }
};

/* تفقيط المبلغ بالعربي */
function tafqit(num) {
  const n = Math.round(Number(num || 0) * 100) / 100;
  const int = Math.floor(n);
  const frac = Math.round((n - int) * 100);
  const ones = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة",
    "عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
  const tens = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
  const hundreds = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];
  const parts = [];
  const below1000 = (x) => {
    const out = [];
    const h = Math.floor(x / 100), r = x % 100;
    if (h) out.push(hundreds[h]);
    if (r) {
      if (r < 20) out.push(ones[r]);
      else { const t = Math.floor(r / 10), u = r % 10; out.push(u ? ones[u] + " و" + tens[t] : tens[t]); }
    }
    return out.join(" و");
  };
  const groups = [
    { v: 1e9, one: "مليار", two: "ملياران", many: "مليارات" },
    { v: 1e6, one: "مليون", two: "مليونان", many: "ملايين" },
    { v: 1e3, one: "ألف", two: "ألفان", many: "آلاف" }
  ];
  let rest = int;
  groups.forEach(g => {
    const c = Math.floor(rest / g.v);
    if (c) {
      if (c === 1) parts.push(g.one);
      else if (c === 2) parts.push(g.two);
      else if (c <= 10) parts.push(below1000(c) + " " + g.many);
      else parts.push(below1000(c) + " " + g.one);
      rest = rest % g.v;
    }
  });
  if (rest) parts.push(below1000(rest));
  const words = parts.length ? parts.join(" و") : "صفر";
  // صيغة العدد المعدود: ١ جنيه واحد، ٢ جنيهان، ٣–١٠ جنيهات، ١١+ جنيهًا
  const unit = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : (n >= 3 && n <= 10) ? few : many);
  let out = int === 1 ? "جنيه واحد" : int === 2 ? "جنيهان" : words + " " + unit(int, "جنيه", "جنيهان", "جنيهات", "جنيهًا");
  if (frac) {
    const fw = below1000(frac);
    out += " و" + (frac === 1 ? "قرش واحد" : frac === 2 ? "قرشان" : fw + " " + unit(frac, "قرش", "قرشان", "قروش", "قرشًا"));
  }
  return out + " فقط";
}

function docMetaTable(rows) {
  return `<table class="pd-meta">${rows.filter(r => r && r[1] !== undefined && r[1] !== null && r[1] !== "")
    .map(r => `<tr><th>${esc(r[0])}</th><td>${esc(String(r[1]))}</td></tr>`).join("")}</table>`;
}

function docItemsTable(headers, rows, footRows) {
  return `<table class="pd-items"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i === 0 ? ' style="text-align:start"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody>
    ${footRows && footRows.length ? `<tfoot>${footRows.map(f => `<tr>${f.map(c => `<th>${c}</th>`).join("")}</tr>`).join("")}</tfoot>` : ""}</table>`;
}

function docBody({ title, cls, meta, items, totals, amount, tafqitValue, notes }) {
  return `<div class="pd-doc ${cls}">
    <div class="pd-doc-title">${esc(title)}</div>
    ${meta ? docMetaTable(meta) : ""}
    ${items || ""}
    ${amount !== undefined && amount !== null ? `<div class="pd-amount"><span>المبلغ</span><b>${money(amount)}</b></div>` : ""}
    ${(totals && totals.length) || tafqitValue !== undefined && tafqitValue !== null ? `<div class="pd-sum">
      ${totals && totals.length ? `<table class="pd-totals">${totals.map(t => `<tr class="${t.strong ? "strong" : ""}"><th>${esc(t.label)}</th><td>${money(t.value)}</td></tr>`).join("")}</table>` : ""}
      ${tafqitValue !== undefined && tafqitValue !== null ? `<div class="pd-tafqit">${esc(tafqit(tafqitValue))}</div>` : ""}
    </div>` : ""}
    ${notes ? `<div class="pd-note">${esc(notes)}</div>` : ""}
    <div class="pd-sign"><span>توقيع المستلم: ____________</span><span>توقيع المسؤول: ____________</span></div>
  </div>`;
}

/* أسماء الأصناف: من الكاش، وأي صنف ناقص بنجيبه من السيرفر */
async function docItemsMap(ids) {
  const map = new Map();
  (cacheGet("items") || []).forEach(i => map.set(i.id, i));
  const missing = [...new Set((ids || []).filter(id => id && !map.has(id)))];
  if (missing.length) {
    try {
      const rows = await rest("items_view", { filters: "id=in.(" + missing.join(",") + ")" });
      (rows || []).forEach(i => map.set(i.id, i));
    } catch (e) { /* أوفلاين */ }
  }
  return map;
}

const DOC_ACCENT = {
  sale: "#0F4C3A", purchase: "#1D4ED8", return_sale: "#B4530A", return_purchase: "#B4530A",
  transfer: "#4338CA", purchase_order: "#0369A1", receipt: "#15803D", payment: "#B91C1C", journal: "#334155"
};

const DOC_FOOT = {
  receipt: "هذا السند صادر إلكترونيًا من نظام المحل ويُعد سندًا رسميًا بالمبلغ المذكور أعلاه.",
  payment: "هذا السند صادر إلكترونيًا من نظام المحل ويُعد سندًا رسميًا بالمبلغ المذكور أعلاه.",
  journal: "قيد محاسبي صادر من نظام المحل — يُستخدم لأغراض المراجعة والتدقيق.",
  transfer: "سند تحويل صادر من نظام المحل — يُعتمد بعد الاستلام والتوقيع.",
  purchase_order: "أمر شراء صادر من المحل — الأسعار والكميات قابلة للتأكيد عند الاستلام."
};

function docPrint(kind, bodyHtml) {
  try {
    document.documentElement.style.setProperty("--doc-accent", DOC_ACCENT[kind] || "#0F4C3A");
    setTimeout(() => document.documentElement.style.removeProperty("--doc-accent"), 2000);
  } catch (e) {}
  const cfg = printCfg();
  const part = (cfg.doc && printIsRoll(cfg.doc.size)) ? "receipt" : "doc";
  printDoc(part, bodyHtml, { docKind: kind });
}

/* ---------- فاتورة بيع ---------- */
async function printSaleDoc(saleId) {
  const [sale] = await rest("sales", { filters: "id=eq." + saleId });
  if (!sale) { toast("الفاتورة مش موجودة", "err"); return; }
  const lines = await rest("sale_items", { filters: "sale_id=eq." + saleId });
  const im = await docItemsMap(lines.map(l => l.item_id));
  const cust = (cacheGet("customers") || []).find(c => c.id === sale.customer_id);
  const wh = (cacheGet("warehouses") || []).find(w => w.id === sale.warehouse_id);
  const body = docBody({
    title: "فاتورة مبيعات", cls: DOC_STYLE.sale.cls,
    meta: [["رقم الفاتورة", sale.invoice_no], ["التاريخ", String(sale.sale_date || sale.created_at).slice(0, 10)],
      ["العميل", cust ? cust.name : "عميل نقدي"], ["المخزن", wh ? wh.name : ""],
      ["طريقة الدفع", sale.payment_method === "credit" ? "آجل" : sale.payment_method === "card" ? "فيزا" : "كاش"]],
    items: docItemsTable(["الصنف", "الكمية", "السعر", "خصم", "الإضافة", "الإجمالي"],
      lines.map(l => {
        const it = im.get(l.item_id) || {};
        return [esc(it.name || "—") + (l.unit_id ? ` <span class="muted">(${esc(unitName(l.unit_id))})</span>` : ""), num(l.qty, 2), money(l.unit_price), money(l.discount || 0),
          money(l.addition || 0), money(l.total)];
      })),
    totals: [
      { label: "الإجمالي قبل الخصم", value: sale.subtotal },
      { label: "الخصم", value: sale.discount },
      { label: "الإضافة", value: sale.addition || 0 },
      { label: "الإجمالي النهائي", value: sale.total, strong: true },
      { label: "المدفوع", value: sale.paid },
      { label: "المتبقي", value: sale.due },
      ...(Number(sale.paid || 0) > Number(sale.total || 0) + 0.004
        ? [{ label: "الباقي للعميل", value: Math.round((Number(sale.paid) - Number(sale.total)) * 100) / 100, strong: true }]
        : [])
    ],
    tafqitValue: sale.total,
    notes: sale.notes
  });
  docPrint("sale", body);
}

/* ---------- فاتورة شراء ---------- */
async function printPurchaseDoc(purchaseId) {
  const [p] = await rest("purchases", { filters: "id=eq." + purchaseId });
  if (!p) { toast("الفاتورة مش موجودة", "err"); return; }
  const lines = await rest("purchase_items", { filters: "purchase_id=eq." + purchaseId });
  const im = await docItemsMap(lines.map(l => l.item_id));
  const sup = (cacheGet("suppliers") || []).find(s => s.id === p.supplier_id);
  const wh = (cacheGet("warehouses") || []).find(w => w.id === p.warehouse_id);
  const body = docBody({
    title: "فاتورة مشتريات", cls: DOC_STYLE.purchase.cls,
    meta: [["رقم الفاتورة", p.invoice_no], ["التاريخ", String(p.purchase_date || p.created_at).slice(0, 10)],
      ["المورد", sup ? sup.name : "—"], ["المخزن", wh ? wh.name : ""],
      ["فاتورة المورد", p.supplier_invoice_no || "—"]],
    items: docItemsTable(["الصنف", "الكمية", "السعر", "خصم", "الإضافة", "الإجمالي"],
      lines.map(l => {
        const it = im.get(l.item_id) || {};
        return [esc(it.name || "—") + (l.unit_id ? ` <span class="muted">(${esc(unitName(l.unit_id))})</span>` : ""), num(l.qty, 2), money(l.unit_price), money(l.discount || 0),
          money(l.addition || 0), money(l.total)];
      })),
    totals: [
      { label: "الإجمالي قبل الخصم", value: p.subtotal },
      { label: "الخصم", value: p.discount },
      { label: "الإضافة", value: p.addition || 0 },
      { label: "الإجمالي النهائي", value: p.total, strong: true },
      { label: "المدفوع", value: p.paid },
      { label: "المتبقي", value: p.due }
    ],
    tafqitValue: p.total,
    notes: p.notes
  });
  docPrint("purchase", body);
}

/* ---------- مرتجع ---------- */
async function printReturnDoc(returnId) {
  const [r] = await rest("returns", { filters: "id=eq." + returnId });
  if (!r) { toast("المرتجع مش موجود", "err"); return; }
  const lines = await rest("return_items", { filters: "return_id=eq." + returnId });
  const im = await docItemsMap(lines.map(l => l.item_id));
  const kind = r.kind === "sale" ? "return_sale" : "return_purchase";
  const party = r.kind === "sale"
    ? (cacheGet("customers") || []).find(c => c.id === r.party_id)
    : (cacheGet("suppliers") || []).find(s => s.id === r.party_id);
  const body = docBody({
    title: DOC_STYLE[kind].label, cls: DOC_STYLE[kind].cls,
    meta: [["رقم المستند", r.return_no || r.id.slice(0, 8)], ["التاريخ", String(r.return_date || r.created_at).slice(0, 10)],
      [r.kind === "sale" ? "العميل" : "المورد", party ? party.name : "—"],
      ["السبب", r.reason || "—"]],
    items: docItemsTable(["الصنف", "الكمية", "السعر", "الإجمالي"],
      lines.map(l => {
        const it = im.get(l.item_id) || {};
        return [esc(it.name || "—") + (l.unit_id ? ` <span class="muted">(${esc(unitName(l.unit_id))})</span>` : ""), num(l.qty, 2), money(l.unit_price), money(l.total)];
      })),
    totals: [
      { label: "الخصم", value: r.discount || 0 },
      { label: "الإضافة", value: r.addition || 0 },
      { label: "الإجمالي", value: r.total, strong: true }
    ],
    tafqitValue: r.total
  });
  docPrint(kind, body);
}

/* ---------- تحويل مخزني ---------- */
async function printTransferDoc(transferId) {
  const [t] = await rest("transfers", { filters: "id=eq." + transferId });
  if (!t) { toast("التحويل مش موجود", "err"); return; }
  const lines = await rest("transfer_items", { filters: "transfer_id=eq." + transferId });
  const im = await docItemsMap(lines.map(l => l.item_id));
  const whs = cacheGet("warehouses") || [];
  const from = whs.find(w => w.id === t.from_warehouse_id), to = whs.find(w => w.id === t.to_warehouse_id);
  const cash = t.kind === "cash";
  const accs = cacheGet("accounts") || [];
  const accName = id => (accs.find(a => a.id === id) || {}).name || "—";
  const body = docBody({
    title: cash ? "سند تحويل خزينة" : "تحويل مخزني", cls: DOC_STYLE.transfer.cls,
    meta: [["رقم التحويل", t.transfer_no || t.id.slice(0, 8)], ["التاريخ", String(t.created_at || "").slice(0, 10)],
      cash ? ["من خزينة", accName(t.from_account_id)] : ["من مخزن", from ? from.name : "—"],
      cash ? ["إلى خزينة", accName(t.to_account_id)] : ["إلى مخزن", to ? to.name : "—"],
      ["استلم", t.received_by || "—"],
      ["الحالة", t.status === "received" || t.status === "posted" ? "مرحّل ومستلم" : t.status === "cancelled" ? "ملغي" : "مسودة"]],
    items: cash ? "" : docItemsTable(["الصنف", "الكمية"], lines.map(l => {
      const it = im.get(l.item_id) || {};
      return [esc(it.name || "—") + (l.unit_id ? ` <span class="muted">(${esc(unitName(l.unit_id))})</span>` : ""), num(l.qty, 2)];
    })),
    totals: cash ? [{ label: "المبلغ", value: t.amount, strong: true }] : null,
    tafqitValue: cash ? t.amount : null,
    notes: t.notes
  });
  docPrint("transfer", body);
}

/* ---------- أمر شراء ---------- */
async function printPODoc(poId) {
  const [po] = await rest("purchase_orders", { filters: "id=eq." + poId });
  if (!po) { toast("أمر الشراء مش موجود", "err"); return; }
  const lines = await rest("purchase_order_items", { filters: "po_id=eq." + poId });
  const im = await docItemsMap(lines.map(l => l.item_id));
  const sup = (cacheGet("suppliers") || []).find(s => s.id === po.supplier_id);
  const body = docBody({
    title: "أمر شراء", cls: DOC_STYLE.purchase_order.cls,
    meta: [["رقم الأمر", po.po_no || po.id.slice(0, 8)], ["التاريخ", String(po.order_date || po.created_at || "").slice(0, 10)],
      ["المورد", sup ? sup.name : "—"], ["الحالة", po.status || "—"]],
    items: docItemsTable(["الصنف", "الكمية", "السعر", "الإجمالي"],
      lines.map(l => {
        const it = im.get(l.item_id) || {};
        return [esc(it.name || "—") + (l.unit_id ? ` <span class="muted">(${esc(unitName(l.unit_id))})</span>` : ""), num(l.qty, 2), money(l.unit_price), money(l.qty * l.unit_price)];
      })),
    totals: [{ label: "الإجمالي", value: po.total || 0, strong: true }],
    tafqitValue: po.total || 0,
    notes: po.notes
  });
  docPrint("purchase_order", body);
}

/* ---------- سند قبض / صرف ---------- */
async function printVoucherDoc(voucherId) {
  const [v] = await rest("vouchers", { filters: "id=eq." + voucherId });
  if (!v) { toast("السند مش موجود", "err"); return; }
  let acc = (cacheGet("accounts") || []).find(a => a.id === v.account_id)
    || (cacheGet("coa_accounts") || []).find(a => a.id === v.account_id);
  if (!acc && v.account_id) {
    try { acc = (await rest("accounts", { filters: "id=eq." + v.account_id }) || [])[0]; } catch (e) {}
    if (!acc) { try { acc = (await rest("coa_accounts", { filters: "id=eq." + v.account_id }) || [])[0]; } catch (e) {} }
  }
  let partyName = v.party_name || "";
  if (!partyName && v.party_id) {
    const list = v.party_type === "customer" ? cacheGet("customers") : v.party_type === "supplier" ? cacheGet("suppliers")
      : v.party_type === "employee" ? (cacheGet("employees") || []) : [];
    const p = (list || []).find(x => x.id === v.party_id);
    if (p) partyName = p.name;
  }
  const kind = v.kind === "receipt" ? "receipt" : "payment";
  const body = docBody({
    title: DOC_STYLE[kind].label, cls: DOC_STYLE[kind].cls,
    meta: [["رقم السند", v.voucher_no], ["التاريخ", String(v.voucher_date || v.created_at).slice(0, 10)],
      ["الخزينة / الحساب", acc ? acc.name : "—"], ["الجهة", partyName || "—"],
      ["طريقة الدفع", v.mode === "bank" ? "بنك" : "نقدي"]],
    amount: v.amount,
    tafqitValue: v.amount,
    notes: v.note
  });
  docPrint(kind, body);
}

/* ---------- قيد يومية ---------- */
async function printJournalDoc(entryId) {
  const [e] = await rest("journal_entries", { filters: "id=eq." + entryId });
  if (!e) { toast("القيد مش موجود", "err"); return; }
  const lines = await rest("journal_lines", { filters: "entry_id=eq." + entryId });
  const accounts = await rest("coa_accounts", {});
  const body = docBody({
    title: "قيد يومية", cls: DOC_STYLE.journal.cls,
    meta: [["رقم القيد", e.entry_no], ["التاريخ", String(e.entry_date || "").slice(0, 10)],
      ["البيان", e.memo || "—"], ["المصدر", e.source || "—"]],
    items: docItemsTable(["الحساب", "مدين", "دائن", "بيان"],
      lines.map(l => {
        const a = accounts.find(x => x.id === l.account_id) || {};
        return [esc((a.code || "") + " " + (a.name || "")), Number(l.debit) ? money(l.debit) : "—",
          Number(l.credit) ? money(l.credit) : "—", esc(l.memo || "")];
      })),
    totals: [{ label: "الإجمالي", value: e.total, strong: true }]
  });
  docPrint("journal", body);
}

/* أي مستند من سجل المستندات: يوجّه للطابعة المناسبة */
function printAnyDoc(d) {
  if (!d) return;
  if (d.doc_type === "sales") return printSaleDoc(d.id);
  if (d.doc_type === "purchases") return printPurchaseDoc(d.id);
  if (d.doc_type === "vouchers") return printVoucherDoc(d.id);
  if (d.doc_type === "returns") return printReturnDoc(d.id);
  toast("النوع ده مش متاح للطباعة", "warn");
}

/* تحويل خزينة: نفس دالة التحويل المخزني */
