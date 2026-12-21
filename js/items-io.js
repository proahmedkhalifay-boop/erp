/* items-io.js — تصدير واستيراد الأصناف (Excel / CSV) */
const ITEM_IO_COLS = ["الصنف", "الكود", "الباركود", "القسم", "الوحدة", "سعر الشراء", "سعر البيع", "الحد الأدنى", "الكمية الحالية"];

function itemExportRows() {
  const cats = cacheGet("categories"), units = cacheGet("units"), bcs = cacheGet("item_barcodes"), st = cacheGet("item_stock");
  return cacheGet("items").map(i => {
    const cat = cats.find(c => c.id === i.category_id);
    const bc = bcs.find(b => b.item_id === i.id);
    const qty = st.filter(s => s.item_id === i.id).reduce((a, s) => a + Number(s.qty || 0), 0);
    const u = units.find(x => x.id === i.base_unit_id) || units[0] || {};
    return [i.name, i.code || "", bc ? bc.barcode : "", cat ? cat.name : "", u.name || "",
      Number(i.purchase_price || 0), Number(i.sale_price || 0), Number(i.min_qty || 0), qty];
  });
}

function itemExportExcel() {
  const rows = itemExportRows();
  if (!rows.length) { toast("مفيش أصناف للتصدير", "warn"); return; }
  const head = ITEM_IO_COLS.map(c => `<th>${esc(c)}</th>`).join("");
  const body = rows.map(r => `<tr>${r.map(c => `<td>${esc(String(c))}</td>`).join("")}</tr>`).join("");
  const html = `<html dir="rtl"><head><meta charset="utf-8"></head><body>
    <h3>${esc((S.session.store || {}).name || "الأصناف")} — الأصناف</h3>
    <table border="1" dir="rtl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`;
  const blob = new Blob(["\ufeff" + html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "items-" + today() + ".xls";
  document.body.appendChild(a); a.click(); a.remove();
  toast("تم تنزيل ملف الأصناف");
}

// أرقام عربية/فارسية → إنجليزية، وبعدين رقم آمن
function arDigits(s) {
  return String(s == null ? "" : s)
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/\u066B/g, ".").replace(/\u066C/g, "")
    .replace(/\u060C/g, " ");
}
function arNum(v) {
  const t = arDigits(v).replace(/[^\d.\-]/g, "").replace(/(?!^)-/g, "");
  const n = Number(t);
  return isFinite(n) ? n : 0;
}
// كشف الفاصل من أول سطر: فاصلة منقوطة (إكسل العربي) أو فاصلة أو تاب
function detectDelim(text) {
  const line = (text.split(/\r?\n/).find(l => l.trim()) || "");
  const counts = { ";": 0, ",": 0, "\t": 0 };
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (!q && counts[ch] !== undefined) counts[ch]++;
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || ",";
}
// CSV نضيف: UTF-8 بعلامة BOM، سطر نهاية CRLF، وتنصيص الحقول اللي فيها فاصلة أو سطر جديد
function csvCell(v) {
  const t = String(v == null ? "" : v);
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
function itemCsvText() {
  const rows = itemExportRows();
  const all = [ITEM_IO_COLS].concat(rows);
  return "\ufeff" + all.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
function itemExportCsv() {
  const rows = itemExportRows();
  if (!rows.length) { toast("مفيش أصناف للتصدير", "warn"); return; }
  const blob = new Blob([itemCsvText()], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "items-" + today() + ".csv";
  document.body.appendChild(a); a.click(); a.remove();
  toast("تم تنزيل ملف CSV");
}

function parseCsv(text, delim) {
  const D = delim || ",";
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === D) { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (ch !== "\r") cur += ch;
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ""));
}
// إكسل العربي بيصدّر غالبًا Windows-1256 مش UTF-8 — بنجرّب UTF-8 الأول ولو فشل نقرأ 1256
async function readFileText(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let text = "", enc = "UTF-8";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch (e) {
    try { text = new TextDecoder("windows-1256").decode(buf); enc = "Windows-1256"; }
    catch (e2) { text = new TextDecoder("utf-8").decode(buf); }
  }
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  return { text, enc };
}

function parseHtmlTable(text) {
  const doc = new DOMParser().parseFromString(text, "text/html");
  const table = doc.querySelector("table");
  if (!table) return [];
  return Array.from(table.querySelectorAll("tr")).map(tr =>
    Array.from(tr.querySelectorAll("td,th")).map(td => td.textContent.trim()));
}

async function itemImport(after) {
  const m = modal({
    title: "استيراد أصناف",
    wide: true,
    body: `<p class="muted">الملف يكون Excel (بامتداد .xls) أو CSV، وأول صف عناوين. الأعمدة بالترتيب: الصنف، الكود، الباركود، القسم، الوحدة، سعر الشراء، سعر البيع، الحد الأدنى.</p>
      <input type="file" id="imp-file" accept=".csv,.xls,.html,.txt" style="margin:10px 0">
      <div id="imp-out"></div>`,
    footer: `<button class="btn btn-ghost" data-close>إغلاق</button><button class="btn btn-primary" data-go disabled>استيراد</button>`
  });
  const out = m.body.querySelector("#imp-out");
  const go = m.foot.querySelector("[data-go]");
  let parsed = [];

  m.body.querySelector("#imp-file").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const { text, enc } = await readFileText(f);
    const delim = /<table/i.test(text) ? "," : detectDelim(text);
    const raw = /<table/i.test(text) ? parseHtmlTable(text) : parseCsv(text, delim);
    if (!raw.length) { out.innerHTML = `<div class="alert alert-red">الملف فاضي أو مش مقروء</div>`; go.disabled = true; return; }
    const header = raw[0].map(c => String(c).trim());
    const start = header.some(h => /صنف|name|item/i.test(h)) ? 1 : 0;
    parsed = raw.slice(start).map((r, idx) => ({
      row_no: idx + start + 1,
      name: String(r[0] || "").trim(),
      code: String(r[1] || "").trim(),
      barcode: arDigits(String(r[2] || "")).trim(),
      category: String(r[3] || "").trim(),
      unit: String(r[4] || "").trim(),
      purchase_price: arNum(r[5]),
      sale_price: arNum(r[6]),
      min_qty: arNum(r[7])
    })).filter(r => r.name);
    const delimName = delim === ";" ? "فاصلة منقوطة ;" : (delim === "\t" ? "تاب" : "فاصلة ,");
    out.innerHTML = `<div class="alert alert-green">اتقرأ ${parsed.length} صنف — الترميز: ${enc} · الفاصل: ${delimName}${start ? " · فيه سطر عناوين" : ""}
      <div class="muted" style="margin-top:6px">أول ٣: ${parsed.slice(0, 3).map(p => esc(p.name) + " (" + esc(String(p.sale_price)) + ")").join(" · ")}</div></div>`;
    go.disabled = parsed.length === 0;
  };

  go.onclick = async () => {
    go.disabled = true; go.textContent = "جارٍ الاستيراد…";
    const cats = cacheGet("categories").slice();
    const units = cacheGet("units").slice();
    const items = cacheGet("items").slice();
    const bcs = cacheGet("item_barcodes").slice();
    let added = 0, updated = 0, failed = 0;
    const fails = [];
    const fail = (p, why) => { failed++; fails.push({ row: p.row_no, name: p.name, why }); };
    const ensureCat = async (name) => {
      if (!name) return null;
      const found = cats.find(c => (c.name || "").trim() === name);
      if (found) return found.id;
      try {
        const created = await rest("categories", { method: "POST", body: { store_id: storeId(), name }, prefer: "return=representation" });
        if (created && created[0]) { cats.push(created[0]); return created[0].id; }
      } catch (e) { /* نتجاهل */ }
      return null;
    };
    const unitByName = (name) => {
      if (!name) return units[0] || null;
      return units.find(u => (u.name || "").trim() === name || (u.symbol || "").trim() === name) || units[0] || null;
    };
    for (const p of parsed) {
      try {
        const catId = await ensureCat(p.category);
        // لو الصنف موجود بنفس الكود أو الباركود: تحديث بدل ما نكرره
        let existing = p.code ? items.find(i => String(i.code || "").trim() === p.code) : null;
        if (!existing && p.barcode) {
          const bc = bcs.find(b => String(b.barcode || "").trim() === p.barcode);
          if (bc) existing = items.find(i => i.id === bc.item_id) || null;
        }
        const u = unitByName(p.unit);
        const payload = {
          store_id: storeId(), name: p.name, code: p.code || null, category_id: catId,
          base_unit_id: u ? u.id : null,
          purchase_price: p.purchase_price, sale_price: p.sale_price, min_qty: p.min_qty, active: true
        };
        if (existing) payload.id = existing.id;
        const saved = await rpc("api_item_save", { p: payload });
        const item = saved && saved.ok ? saved.item : null;
        if (!item) { fail(p, (saved && (saved.message || saved.error)) || "السيرفر رفض الحفظ"); continue; }
        if (existing) { Object.assign(existing, item); updated++; } else { items.push(item); added++; }
        if (p.barcode) {
          const has = bcs.some(b => b.item_id === item.id && String(b.barcode || "").trim() === p.barcode);
          if (!has) {
            try {
              const made = await rest("item_barcodes", { method: "POST", body: { store_id: storeId(), item_id: item.id, barcode: p.barcode, unit_id: u ? u.id : null }, prefer: "return=representation" });
              if (made && made[0]) bcs.push(made[0]);
            } catch (e) { /* باركود مكرر على صنف تاني — منخليش ده يفشل الصنف */ }
          }
        }
      } catch (e) { fail(p, e.message || "خطأ غير متوقع"); }
    }
    await refreshAll(["items", "item_barcodes", "categories", "item_stock"]);
    const summary = `تم استيراد ${added} صنف${updated ? " · تحديث " + updated : ""}${failed ? " · فشل " + failed : ""}`;
    if (!fails.length) { m.close(); toast(summary + " ✅", ""); if (after) after(); else route(); return; }
    // تقرير الصفوف اللي فشلت — بالسبب، وينفع ينسخه
    const rowsHtml = fails.map(f => `<tr><td>${f.row}</td><td>${esc(f.name)}</td><td>${esc(f.why)}</td></tr>`).join("");
    out.innerHTML = `<div class="alert alert-amber">${summary}</div>
      <div class="table-wrap" style="max-height:240px;overflow:auto"><table>
        <thead><tr><th>صف</th><th>الصنف</th><th>السبب</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
      <p class="muted" style="margin-top:8px">الأصناف اللي نجحت اتحفظت خلاص. صلّح الصفوف دي في الملف واستوردها لوحدها.</p>`;
    go.disabled = true; go.textContent = "استيراد";
    toast(summary, "warn");
    if (after) after();
  };
}
