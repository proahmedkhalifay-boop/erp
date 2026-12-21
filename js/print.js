/* print.js — إعدادات الطباعة لكل محل + محرك طباعة فعلي (@page + @media print) */

const PRINT_SIZES = [
  ["58", "ريسيت ٥٨ مم"], ["80", "ريسيت ٨٠ مم"],
  ["A6", "A6"], ["A5", "A5"], ["A4", "A4"], ["A3", "A3"], ["Letter", "Letter"]
];
const PRINT_SHEETS = [["A4", "A4"], ["A5", "A5"], ["A3", "A3"], ["Letter", "Letter"]];

const PRINT_DEF = {
  receipt: {
    size: "80", orientation: "portrait",
    margin: { t: 3, r: 3, b: 3, l: 3 },
    font: 11, copies: 1, mono: false,
    logo_size: 9, logo_align: "start", phones: "", show_phones: true, tax_no: "", show_tax: true,
    notes_top: "", notes_mid: "", notes_bottom: "",
    show_day: true, show_date: true, show_time: true, show_cashier: true, show_customer: true, show_invoice_no: true,
    show_logo: true, logo_url: "",
    show_footer: true, footer_text: "",
    show_notes: false, notes_text: "",
    show_qr: false, qr_content: "invoice", qr_custom: "", qr_size: 22
  },
  doc: {
    size: "A4", orientation: "portrait",
    margin: { t: 12, r: 12, b: 12, l: 12 },
    font: 12, copies: 1, mono: false,
    logo_size: 16, logo_align: "start", phones: "", show_phones: true, tax_no: "", show_tax: true,
    notes_top: "", notes_mid: "", notes_bottom: "",
    show_logo: true, logo_url: "",
    show_footer: true, footer_text: "",
    show_notes: true, notes_text: "",
    show_qr: false, qr_content: "invoice", qr_custom: "", qr_size: 24
  },
  label: {
    sheet: "A4", orientation: "portrait",
    margin: { t: 8, r: 8, b: 8, l: 8 },
    label_w: 50, label_h: 30, cols: 3, gap_x: 3, gap_y: 3,
    barcode_h: 14, font: 8, start_index: 1, copies: 1,
    show_name: true, show_price: true, show_code: true, guide: true
  }
};

function printIsRoll(size) { return size === "58" || size === "80"; }

function printStoreKey(storeKey) {
  if (storeKey) return storeKey;
  try { return storeId(); } catch (e) { return (S.session && S.session.store && S.session.store.id) || null; }
}

/* ---------- قراءة وحفظ الإعدادات (لكل محل صف مستقل في screen_settings) ---------- */
function printCfg(storeKey) {
  const key = printStoreKey(storeKey);
  const row = (cacheGet("screen_settings") || []).find(x => x.screen === "print" && (!key || x.store_id === key));
  const saved = (row && row.settings) || {};
  const out = { saved_at: saved.saved_at || null };
  ["receipt", "doc", "label"].forEach(part => {
    const d = PRINT_DEF[part], s = saved[part] || {};
    out[part] = Object.assign({}, d, s, { margin: Object.assign({}, d.margin, s.margin || {}) });
  });
  return out;
}

async function printSave(storeKey, patch) {
  const key = printStoreKey(storeKey);
  const cur = printCfg(key);
  const merged = { receipt: cur.receipt, doc: cur.doc, label: cur.label, saved_at: new Date().toISOString() };
  Object.keys(patch || {}).forEach(part => {
    const prev = merged[part] || {};
    merged[part] = Object.assign({}, prev, patch[part], { margin: Object.assign({}, prev.margin, (patch[part] || {}).margin || {}) });
  });
  const r = await rpc("api_screen_settings_set", { p_screen: "print", p_settings: merged, p_store: key || null });
  if (!r || !r.ok) throw new Error((r && r.message) || "تعذر حفظ إعدادات الطباعة");
  await refreshAll(["screen_settings"]);
  printApply(printStoreKey(storeKey));
  return merged;
}

/* ---------- توليد CSS الصفحة على المقاس المطلوب ---------- */
function printPageCss(part, cfg, pageHeightMm) {
  const p = (cfg || printCfg())[part] || PRINT_DEF[part] || PRINT_DEF.doc;
  const m = p.margin || { t: 0, r: 0, b: 0, l: 0 };
  const mt = Number(m.t) || 0, mr = Number(m.r) || 0, mb = Number(m.b) || 0, ml = Number(m.l) || 0;
  const isLabel = part === "label";
  const paper = isLabel ? (p.sheet || "A4") : p.size;
  const roll = printIsRoll(paper);
  const sizeCss = roll
    ? `${paper}mm ${Math.max(30, Number(pageHeightMm) || 150)}mm`
    : `${paper} ${p.orientation || "portrait"}`;
  const width = roll ? `calc(${paper}mm - ${(ml + mr)}mm)` : "100%";
  return `@page{size:${sizeCss};margin:${mt}mm ${mr}mm ${mb}mm ${ml}mm}
@media print{
  #print-area{width:${width};max-width:none;font-size:${Number(p.font) || 11}pt;padding:0}
  #print-area .pc{page-break-after:always;break-after:page}
  #print-area .pc:last-child{page-break-after:auto;break-after:auto}
}`;
}

function printStyleEl() {
  let el = document.getElementById("print-page-style");
  if (!el) { el = document.createElement("style"); el.id = "print-page-style"; document.head.appendChild(el); }
  return el;
}

/* يطبّق مقاس الورق على أي طباعة قادمة (بدون ما يطبع) */
function printApply(storeKey) {
  printStyleEl().textContent = printPageCss("doc", printCfg(storeKey));
}

/* ---------- QR ---------- */
function printQrBytes(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

function qrSvg(text, sizeMm) {
  try {
    const qr = qrcode(0, "M");
    qr.addData(printQrBytes(text), "Byte");
    qr.make();
    const n = qr.getModuleCount(), q = 2, total = n + q * 2;
    let d = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizeMm}mm" height="${sizeMm}mm" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  } catch (e) { return ""; }
}

function printQrText(p, data) {
  const d = data || {};
  const store = (S.session && S.session.store) || {};
  const st = (cacheGet("store_settings") || [])[0] || {};
  if (p.qr_content === "store") return [store.name || st.receipt_header || "", st.receipt_phone || ""].filter(Boolean).join(" — ");
  if (p.qr_content === "total") return "TOTAL " + Number(d.total || 0).toFixed(2) + " " + (st.currency || CFG.CURRENCY);
  if (p.qr_content === "url") return d.url || (location.origin + location.pathname);
  if (p.qr_content === "custom") return p.qr_custom || "";
  return d.invoice_no || d.title || store.code || "";
}

/* ---------- هيكل المستند: لوجو، اسم المحل، ملاحظات، تذييل، QR ---------- */
function printMultiline(s) { return esc(String(s || "")).replace(/\n/g, "<br>"); }

/* لوجو المحل من الإعدادات العامة (يُستخدم لو إعدادات الطباعة ملهاش لوجو) */
function storeLogoUrl() {
  try {
    const rows = cacheGet("store_settings") || [];
    const key = (typeof storeId === "function" ? storeId() : null);
    const row = rows.find(x => !key || x.store_id === key) || rows[0];
    return (row && row.logo_url) || "";
  } catch (e) { return ""; }
}

function printLogo(p, name) {
  const size = Math.max(6, Math.min(45, Number(p.logo_size) || (printIsRoll(p.size) ? 9 : 16)));
  const logo = p.logo_url || storeLogoUrl();
  if (logo) return `<img class="pd-logo" src="${esc(logo)}" alt="" style="width:${size}mm;height:${size}mm">`;
  const ch = String(name || "").trim().charAt(0) || "م";
  return `<div class="pd-logo pd-mono" style="width:${size}mm;height:${size}mm;font-size:${Math.round(size * 1.15)}pt">${esc(ch)}</div>`;
}

/* أرقام التواصل والسجل الضريبي للمحل (من إعدادات الطباعة، وبترجع لبيانات المحل لو فاضية) */
function printContacts(p) {
  const st = (cacheGet("store_settings") || [])[0] || {};
  let phones = String(p.phones || "").split(/[\n,،;/]+/).map(x => x.trim()).filter(Boolean);
  if (!phones.length) phones = [st.receipt_phone, st.phone].filter(Boolean);
  const taxNo = String(p.tax_no || st.tax_no || "").trim();
  const rows = [];
  if (p.show_phones !== false && phones.length) rows.push(`<div class="pd-contact" dir="ltr">${phones.map(esc).join(" · ")}</div>`);
  if (p.show_tax !== false && taxNo) rows.push(`<div class="pd-contact">السجل الضريبي: <span dir="ltr">${esc(taxNo)}</span></div>`);
  return rows.join("");
}

/* ملاحظات حرة: فوق / وسط / آخر الورقة */
function printNoteBlock(txt) {
  if (!txt) return "";
  return `<div class="pd-block">${printMultiline(txt)}</div>`;
}

function printHeadHtml(p, data) {
  const st = (cacheGet("store_settings") || [])[0] || {};
  const store = (S.session && S.session.store) || {};
  const name = store.name || st.receipt_header || "";
  const title = data && data.title ? `<div class="pd-title">${esc(data.title)}</div>` : "";
  if (!(p.show_logo || name || title)) return "";
  const roll = printIsRoll(p.size);
  const align = ["center", "end"].includes(p.logo_align) ? p.logo_align : "start";
  // علامة المنصة بتتشال من الورقة: لو المحل مش رافع لوجو يظهر بديل واحد بس (أول حرف من اسم المحل)
  return `<div class="pd-head pd-head-${align}">${p.show_logo ? printLogo(p, name) : ""}<div class="pd-hd"><div class="pd-store">${esc(name)}</div>${printContacts(p)}${title}</div></div>`;
}

function printFootHtml(p, data) {
  const st = (cacheGet("store_settings") || [])[0] || {};
  const qr = p.show_qr ? `<div class="pd-qr">${qrSvg(printQrText(p, data), Number(p.qr_size) || 22)}</div>` : "";
  const notes = p.show_notes && p.notes_text ? `<div class="pd-notes">${printMultiline(p.notes_text)}</div>` : "";
  const kind = data && data.docKind;
  const saleLike = !kind || kind === "sale" || kind === "return_sale" || kind === "return_purchase";
  const kindDefault = (typeof DOC_FOOT === "object" && DOC_FOOT[kind]) || "";
  const footText = p.footer_text || (saleLike ? (st.receipt_footer || "") : kindDefault);
  const foot = p.show_footer && footText ? `<div class="pd-foot">${printMultiline(footText)}</div>` : "";
  const by = `<div class="pd-by">تم بواسطة ${esc(CFG.APP_NAME || "El yaqeen ERP system")}</div>`;
  return qr + notes + foot + by;
}

function printChrome(p, bodyHtml, data) {
  return `<div class="pd${p && p.mono ? " pd-mono" : ""}">${printHeadHtml(p, data)}
    ${printNoteBlock(p.notes_top)}
    <div class="pd-body">${bodyHtml}</div>
    ${printNoteBlock(p.notes_mid)}
    ${printFootHtml(p, data)}
    ${printNoteBlock(p.notes_bottom)}</div>`;
}

function printCopies(p) { return Math.max(1, Math.min(9, Number(p.copies) || 1)); }

/* ---------- الطباعة الفعلية ---------- */
function printBox() {
  let box = document.getElementById("print-area");
  if (!box) { box = document.createElement("div"); box.id = "print-area"; document.body.appendChild(box); }
  return box;
}

/* طباعة بلوك مستقل (إيصال، سند تحويل، تقفيل وردية...) على مقاس الإيصال أو المستند */
function printDoc(part, bodyHtml, data) {
  const cfg = printCfg();
  const p = cfg[part] || cfg.doc;
  const copies = printCopies(p);
  const one = `<div class="pc">${printChrome(p, bodyHtml, data)}</div>`;
  const box = printBox();
  const m = p.margin || { t: 0, r: 0, b: 0, l: 0 };
  let pageH = null;
  if (printIsRoll(p.size)) pageH = printMeasureRoll(box, one, p, m);
  printStyleEl().textContent = printPageCss(part, cfg, pageH);
  document.body.classList.add("printing-area");
  box.innerHTML = new Array(copies).fill(one).join("");
  // طباعة صامتة على طابعة الإيصالات لو متوصلة (بدل ديالوج المتصفح)
  if (typeof epTrySilent === "function" && epTrySilent(part, one, { drawer: !!data && data.cash === true })) return;
  try { window.addEventListener("afterprint", printExit, { once: true }); } catch (e) {}
  window.print();
  // احتياطي لو afterprint مش مدعوم (بعض متصفحات الموبايل)
  setTimeout(printExit, 4000);
}

/* قياس طول الإيصال الحراري عشان صفحة الطباعة تطلع على قد المحتوى بالظبط */
function printMeasureRoll(box, one, p, m) {
  const mt = Number(m.t) || 0, mr = Number(m.r) || 0, mb = Number(m.b) || 0, ml = Number(m.l) || 0;
  document.body.classList.add("print-measure");
  box.style.cssText = `position:absolute;top:0;left:-9999px;visibility:hidden;width:calc(${p.size}mm - ${ml + mr}mm);font-size:${Number(p.font) || 11}pt`;
  box.innerHTML = one;
  const hPx = box.getBoundingClientRect().height || 0;
  const hMm = Math.ceil(hPx * 25.4 / 96 + mt + mb + 2);
  box.style.cssText = "";
  box.innerHTML = "";
  document.body.classList.remove("print-measure");
  return Math.max(40, hMm);
}

function printExit() {
  document.body.classList.remove("printing-area");
  const h = document.getElementById("print-head"), f = document.getElementById("print-foot");
  if (h) h.remove();
  if (f) f.remove();
}

/* طباعة الصفحة الحالية (تقارير، قوائم) مع مقاس المستند + رأس وتذييل حسب الإعدادات */
function printPage(part) {
  const cfg = printCfg();
  const p = cfg[part || "doc"] || cfg.doc;
  printStyleEl().textContent = printPageCss(part || "doc", cfg);
  document.body.classList.remove("printing-area");
  printExit();
  const host = document.querySelector(".page") || document.body;
  const head = document.createElement("div");
  head.id = "print-head"; head.className = "print-only";
  head.innerHTML = printHeadHtml(p, null);
  host.insertBefore(head, host.firstChild);
  const foot = document.createElement("div");
  foot.id = "print-foot"; foot.className = "print-only";
  foot.innerHTML = printFootHtml(p, null);
  host.appendChild(foot);
  try { window.addEventListener("afterprint", printExit, { once: true }); } catch (e) {}
  window.print();
  // احتياطي لو afterprint مش مدعوم (بعض متصفحات الموبايل)
  setTimeout(printExit, 4000);
}

/* ---------- ملصقات الباركود ---------- */
function printLabels(rows) {
  const cfg = printCfg();
  const p = cfg.label;
  const items = cacheGet("items") || [];
  const bcs = cacheGet("item_barcodes") || [];
  const cols = Math.max(1, Math.min(8, Number(p.cols) || 3));
  const start = Math.max(1, Number(p.start_index) || 1);
  const blanks = start - 1;
  const cells = [];
  for (let i = 0; i < blanks; i++) cells.push(`<div class="lbl lbl-blank" style="height:${Number(p.label_h)}mm"></div>`);
  (rows || []).forEach(row => {
    const item = items.find(i => i.id === row.item_id) || {};
    const bc = (bcs.find(b => b.item_id === row.item_id && b.is_primary) ||
      bcs.find(b => b.item_id === row.item_id) || {}).barcode || item.code || "";
    cells.push(`<div class="lbl" style="height:${Number(p.label_h)}mm">
      ${p.show_name ? `<div class="lbl-name">${esc(item.name || "")}</div>` : ""}
      ${p.show_price ? `<div class="lbl-price">${money(item.sale_price)}</div>` : ""}
      ${bc ? CODE128.svg(bc, { heightMm: Number(p.barcode_h) || 14 }) : ""}
      ${p.show_code ? `<div class="lbl-code" dir="ltr">${esc(bc)}</div>` : ""}
    </div>`);
  });
  const copies = printCopies(p);
  let sheets = "";
  for (let c = 0; c < copies; c++) {
    sheets += `<div class="pc"><div class="sheet" style="grid-template-columns:repeat(${cols},${Number(p.label_w)}mm);column-gap:${Number(p.gap_x)}mm;row-gap:${Number(p.gap_y)}mm">${cells.join("")}</div></div>`;
  }
  printStyleEl().textContent = printPageCss("label", cfg);
  document.body.classList.add("printing-area");
  printBox().innerHTML = `<style>
    #print-area{font-size:${Number(p.font) || 8}pt}
    #print-area .sheet{display:grid;justify-content:start}
    #print-area .lbl{box-sizing:border-box;padding:1mm;text-align:center;overflow:hidden;page-break-inside:avoid;break-inside:avoid}
    #print-area .lbl:not(.lbl-blank){border:0.2mm dashed #999}
    #print-area .lbl-name{font-size:1em;font-weight:700;line-height:1.2;max-height:2.4em;overflow:hidden}
    #print-area .lbl-price{font-size:1.25em;font-weight:800;color:#000;line-height:1.15}
    #print-area .lbl-code{font-size:.85em;font-family:monospace;letter-spacing:.2px}
    #print-area svg{display:block;margin:0 auto}
  </style>${sheets}`;
  try { window.addEventListener("afterprint", printExit, { once: true }); } catch (e) {}
  window.print();
  // احتياطي لو afterprint مش مدعوم (بعض متصفحات الموبايل)
  setTimeout(printExit, 4000);
}

/* ---------- صفحات تجريبية (زرار «طباعة تجريبية») ---------- */
function printSampleBody() {
  const st = (cacheGet("store_settings") || [])[0] || {};
  const rows = [["أرز مصري ١ كجم", 2, 25.5], ["جبنة بيضاء ٥٠٠ جم", 1, 18], ["زيت عافية ١ لتر", 3, 42.75], ["كوكاكولا ١ لتر", 2, 12]]
    .map(r => `<tr><td>${esc(r[0])}</td><td>${num(r[1], 3)}</td><td>${money(r[1] * r[2])}</td></tr>`).join("");
  const total = 25.5 * 2 + 18 + 42.75 * 3 + 12 * 2;
  return { total, html: `<div class="receipt" style="display:block">
      <p class="muted" style="text-align:center;margin:0 0 6px">صفحة تجريبية — إعدادات الطباعة</p>
      <p class="muted">فاتورة: TEST-0001 — ${esc(new Date().toLocaleString("en-GB"))}</p>
      <table><thead><tr><th>الصنف</th><th>كمية</th><th>إجمالي</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="row-between"><span>الإجمالي</span><b>${money(total)}</b></div>
      <div class="row-between"><span>مدفوع نقدًا</span><b>${money(total)}</b></div>
    </div>` };
}

function printTest(part) {
  if (part === "label") {
    const items = (cacheGet("items") || []).filter(i => i.active !== false).slice(0, 4);
    const rows = [];
    items.forEach(i => { rows.push({ item_id: i.id }); rows.push({ item_id: i.id }); });
    if (!rows.length) { toast("مفيش أصناف للطباعة التجريبية", "err"); return; }
    printLabels(rows);
    return;
  }
  const s = printSampleBody();
  printDoc(part === "receipt" ? "receipt" : "doc", s.html, { title: "فاتورة تجريبية", invoice_no: "TEST-0001", total: s.total });
}

/* ================= واجهة إعدادات الطباعة ================= */
const PRINT_PAGE_MM = { A6: [105, 148], A5: [148, 210], A4: [210, 297], A3: [297, 420], Letter: [216, 279] };

function printPageSizeMm(p) {
  if (printIsRoll(p.size)) return [Number(p.size), 160];
  const base = PRINT_PAGE_MM[p.size] || PRINT_PAGE_MM.A4;
  return p.orientation === "landscape" ? [base[1], base[0]] : [base[0], base[1]];
}

function printPreview(part, storeKey) {
  const cfg = printCfg(storeKey);
  const p = cfg[part];
  const [wmm, hmm] = printPageSizeMm(p);
  const m = p.margin;
  const px = 3.7795;
  const w = wmm * px, h = hmm * px;
  const scale = Math.min(1, 540 / w);
  let inner = "";
  if (part === "label") {
    const items = (cacheGet("items") || []).filter(i => i.active !== false).slice(0, 4);
    const bcs = cacheGet("item_barcodes") || [];
    const cells = [];
    const startIdx = Math.max(1, Number(p.start_index) || 1);
    for (let i = 1; i < startIdx; i++) cells.push(`<div class="lbl lbl-blank" style="width:${p.label_w}mm;height:${p.label_h}mm"></div>`);
    (items.length ? items : [{ name: "صنف تجريبي", sale_price: 12.5 }]).forEach(item => {
      const bc = (bcs.find(b => b.item_id === item.id && b.is_primary) || {}).barcode || item.code || "6221031000015";
      cells.push(`<div class="lbl" style="width:${p.label_w}mm;height:${p.label_h}mm">
        ${p.show_name ? `<div class="lbl-name">${esc(item.name || "")}</div>` : ""}
        ${p.show_price ? `<div class="lbl-price">${money(item.sale_price)}</div>` : ""}
        ${CODE128.svg(bc, { heightMm: Number(p.barcode_h) || 14 })}
        ${p.show_code ? `<div class="lbl-code" dir="ltr">${esc(bc)}</div>` : ""}
      </div>`);
    });
    inner = `<div class="sheet" style="grid-template-columns:repeat(${Number(p.cols) || 3},${p.label_w}mm);column-gap:${p.gap_x}mm;row-gap:${p.gap_y}mm;font-size:${Number(p.font) || 8}pt">${cells.join("")}</div>`;
  } else {
    const s = printSampleBody();
    inner = printChrome(p, s.html, { title: "فاتورة تجريبية", invoice_no: "TEST-0001", total: s.total });
  }
  return `<div class="print-preview" style="height:${Math.round(Math.min(h * scale, 330)) + 20}px">
    <div style="width:${Math.round(w * scale)}px;height:${Math.round(h * scale)}px;margin:0 auto;overflow:hidden">
      <div class="sheetpage" style="width:${Math.round(w)}px;min-height:${Math.round(h)}px;transform:scale(${scale});padding:${m.t * px}px ${m.r * px}px ${m.b * px}px ${m.l * px}px;font-size:${(Number(p.font) || 11) * 1.333}px">${inner}</div>
    </div></div>`;
}

function printOptsHtml(p, part) {
  const sel = (k, list, val) => `<select data-p="${k}">${list.map(([v, l]) => `<option value="${v}" ${String(val) === String(v) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  const onoff = (k, val, l) => `<label class="field"><span>${esc(l)}</span>${sel(k, [["true", "مفعّل"], ["false", "موقوف"]], String(val !== false))}</label>`;
  const numIn = (k, val, extra) => `<input data-p="${k}" type="number" step="0.1" value="${esc(val)}" ${extra || ""}>`;
  return `<div class="grid3">
      <label class="field"><span>حجم الورق</span>${sel("size", part === "receipt" ? [["58", "ريسيت ٥٨ مم"], ["80", "ريسيت ٨٠ مم"], ["A5", "A5 (ليزر)"]] : PRINT_SHEETS.concat([["A6", "A6"], ["A3", "A3"]]), p.size)}</label>
      ${part === "receipt" ? "" : `<label class="field"><span>اتجاه الصفحة</span>${sel("orientation", [["portrait", "طولي"], ["landscape", "عرضي"]], p.orientation)}</label>`}
      <label class="field"><span>حجم الخط (pt)</span>${numIn("font", p.font)}</label>
      <label class="field"><span>عدد النسخ</span>${numIn("copies", p.copies, 'min="1" max="9"')}</label>
      <label class="field"><span>ألوان المستند</span>${sel("mono", [["false", "ملوّن (لون لكل نوع مستند)"], ["true", "أبيض وأسود"]], String(!!p.mono))}</label>
    </div>
    <div class="grid4" style="margin-top:10px">
      <label class="field"><span>هامش أعلى (مم)</span>${numIn("margin.t", p.margin.t)}</label>
      <label class="field"><span>هامش يمين (مم)</span>${numIn("margin.r", p.margin.r)}</label>
      <label class="field"><span>هامش أسفل (مم)</span>${numIn("margin.b", p.margin.b)}</label>
      <label class="field"><span>هامش شمال (مم)</span>${numIn("margin.l", p.margin.l)}</label>
    </div>
    <div class="grid3" style="margin-top:10px">
      ${onoff("show_logo", p.show_logo, "اللوجو")}
      ${onoff("show_footer", p.show_footer, "التذييل")}
      ${onoff("show_notes", p.show_notes, "ملاحظات")}
      ${onoff("show_qr", p.show_qr, "QR")}
      <label class="field"><span>محتوى QR</span>${sel("qr_content", [["invoice", "رقم الفاتورة"], ["total", "الإجمالي"], ["store", "اسم وتليفون المحل"], ["url", "رابط النظام"], ["custom", "نص مخصص"]], p.qr_content)}</label>
      <label class="field"><span>حجم QR (مم)</span>${numIn("qr_size", p.qr_size)}</label>
    </div>
    <div class="grid3" style="margin-top:10px">
      <label class="field"><span>مقاس اللوجو (مم)</span><input data-p="logo_size" type="number" min="6" max="45" step="1" value="${esc(p.logo_size || (part === "receipt" ? 9 : 16))}"></label>
      <label class="field"><span>مكان اللوجو</span>${sel("logo_align", [["start", "يمين"], ["center", "وسط"], ["end", "شمال"]], p.logo_align || "start")}</label>
      <label class="field"><span>أرقام التواصل (سطر أو مفصولة بفاصلة)</span><input data-p="phones" dir="ltr" value="${esc(p.phones || "")}" placeholder="01000000000, 0223456789"></label>
      <label class="field"><span>إظهار أرقام التواصل</span>${sel("show_phones", [["true", "يظهر"], ["false", "مخفي"]], String(p.show_phones !== false))}</label>
      <label class="field"><span>السجل / الرقم الضريبي</span><input data-p="tax_no" dir="ltr" value="${esc(p.tax_no || "")}" placeholder="اتركه فاضي لبيانات المحل"></label>
      <label class="field"><span>إظهار السجل الضريبي</span>${sel("show_tax", [["true", "يظهر لو متسجل"], ["false", "مخفي"]], String(p.show_tax !== false))}</label>
    </div>
    <h3 style="font-size:14px;margin:16px 0 8px">ملاحظات وتعليمات حرة (أكتر من سطر)</h3>
    <div class="grid3">
      <label class="field"><span>فوق الورقة (قبل الأصناف)</span><textarea data-p="notes_top" rows="3">${esc(p.notes_top || "")}</textarea></label>
      <label class="field"><span>تحت الأصناف (قبل الإجماليات)</span><textarea data-p="notes_mid" rows="3">${esc(p.notes_mid || "")}</textarea></label>
      <label class="field"><span>آخر الورقة (تحت التذييل)</span><textarea data-p="notes_bottom" rows="3">${esc(p.notes_bottom || "")}</textarea></label>
    </div>
    ${part === "receipt" ? `<h3 style="font-size:14px;margin:16px 0 8px">بيانات الإيصال الحراري (الكاشير)</h3>
    <div class="grid3">
      <label class="field"><span>اليوم (مثال: الأحد)</span>${sel("show_day", [["true", "يظهر"], ["false", "مخفي"]], String(p.show_day !== false))}</label>
      <label class="field"><span>التاريخ</span>${sel("show_date", [["true", "يظهر"], ["false", "مخفي"]], String(p.show_date !== false))}</label>
      <label class="field"><span>الساعة</span>${sel("show_time", [["true", "يظهر"], ["false", "مخفي"]], String(p.show_time !== false))}</label>
      <label class="field"><span>اسم البائع / الكاشير</span>${sel("show_cashier", [["true", "يظهر"], ["false", "مخفي"]], String(p.show_cashier !== false))}</label>
      <label class="field"><span>اسم العميل</span>${sel("show_customer", [["true", "يظهر"], ["false", "مخفي"]], String(p.show_customer !== false))}</label>
      <label class="field"><span>رقم الفاتورة</span>${sel("show_invoice_no", [["true", "يظهر"], ["false", "مخفي"]], String(p.show_invoice_no !== false))}</label>
    </div>` : ""}
    <div class="grid2" style="margin-top:10px">
      <label class="field"><span>لوجو الإيصال (اتركه فاضي لاسم المحل)</span><input data-p="logo_url" dir="ltr" value="${esc(p.logo_url || "")}" placeholder="https://.../logo.png"></label>
      <label class="field"><span>نص التذييل (لو فاضي بياخد «تذييل الإيصال» من الإعدادات ← عام)</span><input data-p="footer_text" value="${esc(p.footer_text || "")}"></label>
      <label class="field"><span>ملاحظات تُطبع تحت الفاتورة</span><input data-p="notes_text" value="${esc(p.notes_text || "")}" placeholder="مثال: البضاعة المباعة لا تُرد إلا خلال ١٤ يوم"></label>
      <label class="field"><span>نص QR المخصص</span><input data-p="qr_custom" value="${esc(p.qr_custom || "")}"></label>
    </div>`;
}

let PRINT_TAB_FRESH = false;
function renderPrintTab(body, storeKey) {
  if (!PRINT_TAB_FRESH) {
    PRINT_TAB_FRESH = true;
    refreshAll(["screen_settings"]).then(() => {
      const active = document.querySelector('#set-tabs .tab.active');
      if (document.body.contains(body) && active && active.dataset.tab === "print") renderPrintTab(body, storeKey);
    }).catch(() => {});
  }
  const editable = (typeof can === "function" ? can("settings.manage") : true) || (S.session.user && S.session.user.role === "super_admin");
  const cfg = printCfg(storeKey);
  const lock = editable ? "" : "disabled";
  body.innerHTML = `
    ${printSilentCard(editable)}
    <div class="alert alert-green">الإعدادات دي بتتحفظ <b>لكل محل لوحده</b> وبتتطبق على الطباعة الحقيقية (مقاس الورق، الهوامش، الخط، اللوجو، التذييل، الـQR، عدد النسخ). جرّب بـ«طباعة تجريبية» قبل ما تطبع فواتير حقيقية.</div>
    ${[["receipt", "الإيصالات (حراري ٥٨/٨٠ مم)"], ["doc", "المستندات والتقارير (A4/A5/A3)"], ["label", "ملصقات الباركود"]].map(([part, title]) => `
      <div class="panel" data-part="${part}">
        <div class="panel-head"><h3>${ic("printer")} ${esc(title)}</h3><div class="spacer"></div>
          <button class="btn btn-ghost btn-sm" data-test="${part}">طباعة تجريبية</button>
          <button class="btn btn-primary btn-sm" data-save="${part}" ${lock}>حفظ</button></div>
        <div class="panel-body" style="padding:16px">
          ${part === "label" ? printLabelOpts(cfg.label, lock) : printOptsHtml(cfg[part], part)}
          <div id="pv-${part}" style="margin-top:14px">${printPreview(part, storeKey)}</div>
        </div>
      </div>`).join("")}`;
  if (!editable) body.querySelectorAll("[data-part] input,[data-part] select,[data-save]").forEach(e => { e.disabled = true; });
  wireSilentCard(body, editable);
  body.querySelectorAll('[data-p="logo_url"]').forEach(el => { if (editable) wireImageField(el, { maxDim: 600, clearLabel: "شيل اللوجو" }); });
  body.querySelectorAll("[data-part] select,[data-part] input").forEach(el => {
    if (el.hasAttribute("disabled")) return;
    el.onchange = () => { const part = el.closest("[data-part]").dataset.part; const box = body.querySelector("#pv-" + part); if (box) box.innerHTML = printPreview(part, storeKey); };
  });
  body.querySelectorAll("[data-test]").forEach(b => b.onclick = () => { printPreview(b.dataset.test, storeKey); printTest(b.dataset.test); });
  body.querySelectorAll("[data-save]").forEach(b => b.onclick = async () => {
    const part = b.dataset.save, panel = b.closest("[data-part]"), patch = {};
    panel.querySelectorAll("[data-p]").forEach(el => {
      const k = el.dataset.p;
      let v = el.value;
      if (el.tagName === "SELECT") { if (v === "true" || v === "false") v = (v === "true"); }
      else if (el.type === "number") v = Number(v || 0);
      if (k.indexOf(".") > -1) { const [a, c] = k.split("."); patch[a] = patch[a] || {}; patch[a][c] = v; }
      else patch[k] = v;
    });
    try {
      await printSave(storeKey, { [part]: patch });
      body.querySelector("#pv-" + part).innerHTML = printPreview(part, storeKey);
      toast("تم حفظ إعدادات الطباعة ✅");
    } catch (e) { toast(e.message, "err"); }
  });
}

function wireSilentCard(body, editable) {
  const q = (id) => body.querySelector(id);
  const save = () => epSave({
    enabled: q("#ep-enabled") && q("#ep-enabled").value === "true",
    mode: q("#ep-mode") ? q("#ep-mode").value : "usb",
    width_mm: Number(q("#ep-width") ? q("#ep-width").value : 80),
    drawer: q("#ep-drawer") ? q("#ep-drawer").value === "true" : true,
    silent_receipt: q("#ep-silent") ? q("#ep-silent").value === "true" : true
  });
  ["#ep-enabled", "#ep-mode", "#ep-width", "#ep-drawer", "#ep-silent"].forEach(sel => {
    const el = q(sel);
    if (el && editable) el.onchange = () => { save(); toast("اتحفظت إعدادات الطابعة ✅"); };
  });
  const conn = q("#ep-connect");
  if (conn) conn.onclick = async () => {
    try { conn.disabled = true; await epConnect(); toast("الطابعة اتوصلت ✅"); renderPrintTab(body, (S.session.store || {}).id); }
    catch (e) { toast("تعذر توصيل الطابعة: " + (e.message || ""), "err"); conn.disabled = false; }
  };
  const t = q("#ep-test");
  if (t) t.onclick = async () => {
    try { await epTest(); toast("اتبعثت ورقة تجريبية 🖨️"); }
    catch (e) { toast("الطباعة المباشرة مش شغالة: " + (e.message || "") + " — هنطبع بالديالوج", "warn"); try { printTest("receipt"); } catch (x) {} }
  };
  const k = q("#ep-kick");
  if (k) k.onclick = async () => {
    try { await epKickDrawer(); toast("اتفتح الدرج 💵"); }
    catch (e) { toast("تعذر فتح الدرج: " + (e.message || ""), "err"); }
  };
}

/* كارت الطباعة المباشرة (بدون ديالوج) + درج النقود */
function printSilentCard(editable) {
  const c = epCfg();
  const st = epStatus();
  const sup = epSupported();
  return `<div class="panel" id="silent-print-card">
    <div class="panel-head"><h3>${ic("printer")} طابعة الإيصالات — طباعة مباشرة (بدون ديالوج)</h3><div class="spacer"></div>
      <span class="badge ${st.ok ? "badge-green" : "badge-amber"}">${esc(st.text)}</span></div>
    <div class="panel-body" style="padding:16px">
      ${sup ? "" : `<div class="alert alert-amber">المتصفح ده مش بيدعم الطباعة المباشرة. استخدم <b>كروم على ويندوز</b> (USB) — الطباعة العادية شغالة عادي.</div>`}
      <div class="grid3">
        <label class="field"><span>تشغيل الطباعة المباشرة</span>
          <select id="ep-enabled" ${editable ? "" : "disabled"}>
            <option value="true" ${c.enabled ? "selected" : ""}>مفعّلة</option>
            <option value="false" ${c.enabled ? "" : "selected"}>موقوفة (نستخدم ديالوج الطباعة)</option></select></label>
        <label class="field"><span>طريقة التوصيل</span>
          <select id="ep-mode" ${editable ? "" : "disabled"}>
            <option value="usb" ${c.mode === "usb" ? "selected" : ""}>USB (WebUSB)</option>
            <option value="serial" ${c.mode === "serial" ? "selected" : ""}>منفذ Serial / COM</option></select></label>
        <label class="field"><span>عرض ورق الإيصال</span>
          <select id="ep-width" ${editable ? "" : "disabled"}>
            <option value="80" ${Number(c.width_mm) === 80 ? "selected" : ""}>80 مم</option>
            <option value="58" ${Number(c.width_mm) === 58 ? "selected" : ""}>58 مم</option></select></label>
        <label class="field"><span>فتح درج النقود مع الدفع الكاش</span>
          <select id="ep-drawer" ${editable ? "" : "disabled"}>
            <option value="true" ${c.drawer ? "selected" : ""}>مفعّل</option>
            <option value="false" ${c.drawer ? "" : "selected"}>موقوف</option></select></label>
        <label class="field"><span>الإيصالات صامتة</span>
          <select id="ep-silent" ${editable ? "" : "disabled"}>
            <option value="true" ${c.silent_receipt ? "selected" : ""}>مفعّلة</option>
            <option value="false" ${c.silent_receipt ? "" : "selected"}>موقوفة</option></select></label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-primary btn-sm" id="ep-connect" ${sup && editable ? "" : "disabled"}>توصيل الطابعة</button>
        <button class="btn btn-ghost btn-sm" id="ep-test" ${editable ? "" : "disabled"}>طباعة تجريبية (ورقة + درج)</button>
        <button class="btn btn-ghost btn-sm" id="ep-kick" ${editable ? "" : "disabled"}>فتح الدرج</button>
      </div>
      <div class="alert alert-amber" style="margin-top:12px">
        الطباعة المباشرة بتشتغل على <b>كروم/إيدج على ويندوز</b> مع طابعة إيصالات USB بتفهم ESC/POS.
        أول مرة بتختار الطابعة من نافذة المتصفح مرة واحدة وبعدها بيفتكرها. لو الطابعة شبكة (Wi-Fi/LAN) أو مش متوصلة،
        البرنامج بيرجع تلقائيًا لديالوج الطباعة العادي — مفيش فاتورة بتضيع.
      </div>
    </div>
  </div>`;
}

function printLabelOpts(p, lock) {
  const numIn = (k, val, extra) => `<input data-p="${k}" type="number" step="0.5" value="${esc(val)}" ${extra || ""} ${lock}>`;
  const onoff = (k, val, l) => `<label class="field"><span>${esc(l)}</span><select data-p="${k}" ${lock}><option value="true" ${val !== false ? "selected" : ""}>مفعّل</option><option value="false" ${val === false ? "selected" : ""}>موقوف</option></select></label>`;
  return `<div class="grid3">
      <label class="field"><span>شيت الطباعة</span><select data-p="sheet" ${lock}>${PRINT_SHEETS.map(([v, l]) => `<option value="${v}" ${p.sheet === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="field"><span>اتجاه الشيت</span><select data-p="orientation" ${lock}><option value="portrait" ${p.orientation !== "landscape" ? "selected" : ""}>طولي</option><option value="landscape" ${p.orientation === "landscape" ? "selected" : ""}>عرضي</option></select></label>
      <label class="field"><span>عرض الملصق (مم)</span>${numIn("label_w", p.label_w)}</label>
      <label class="field"><span>ارتفاع الملصق (مم)</span>${numIn("label_h", p.label_h)}</label>
      <label class="field"><span>ملصقات في الصف</span>${numIn("cols", p.cols, 'min="1" max="8"')}</label>
      <label class="field"><span>المسافة الأفقي (مم)</span>${numIn("gap_x", p.gap_x)}</label>
      <label class="field"><span>المسافة الرأسي (مم)</span>${numIn("gap_y", p.gap_y)}</label>
      <label class="field"><span>ارتفاع الباركود (مم)</span>${numIn("barcode_h", p.barcode_h)}</label>
      <label class="field"><span>حجم الخط (pt)</span>${numIn("font", p.font)}</label>
      <label class="field"><span>البداية من ملصق رقم</span>${numIn("start_index", p.start_index, 'min="1"')}</label>
      <label class="field"><span>عدد النسخ</span>${numIn("copies", p.copies, 'min="1" max="9"')}</label>
    </div>
    <div class="grid3" style="margin-top:10px">
      ${onoff("show_name", p.show_name, "اسم الصنف")}
      ${onoff("show_price", p.show_price, "السعر")}
      ${onoff("show_code", p.show_code, "الباركود مكتوب")}
    </div>
    <div class="grid4" style="margin-top:10px">
      <label class="field"><span>هامش أعلى (مم)</span>${numIn("margin.t", p.margin.t)}</label>
      <label class="field"><span>هامش يمين (مم)</span>${numIn("margin.r", p.margin.r)}</label>
      <label class="field"><span>هامش أسفل (مم)</span>${numIn("margin.b", p.margin.b)}</label>
      <label class="field"><span>هامش شمال (مم)</span>${numIn("margin.l", p.margin.l)}</label>
    </div>
    <p class="muted" style="margin-top:8px">«البداية من ملصق رقم» بيستخدم لو الشيت بيتطبع على ورق ملصقات نصه مستعمل — بيتساب فراغات قبل أول ملصق.</p>`;
}
