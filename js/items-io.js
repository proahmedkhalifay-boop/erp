/* items-io.js — تصدير واستيراد الأصناف (Excel / CSV) */
const ITEM_IO_COLS = ["الصنف", "الكود", "الباركود", "القسم", "الوحدة", "سعر الشراء", "سعر البيع", "الحد الأدنى", "الكمية الحالية"];

function itemExportRows() {
  const cats = cacheGet("categories"), units = cacheGet("units"), bcs = cacheGet("item_barcodes"), st = cacheGet("item_stock");
  return cacheGet("items").map(i => {
    const cat = cats.find(c => c.id === i.category_id);
    const bc = bcs.find(b => b.item_id === i.id);
    const qty = st.filter(s => s.item_id === i.id).reduce((a, s) => a + Number(s.qty || 0), 0);
    return [i.name, i.code || "", bc ? bc.barcode : "", cat ? cat.name : "", (units[0] || {}).name || "",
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

function parseCsv(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (ch !== "\r") cur += ch;
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ""));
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
    const text = await f.text();
    const raw = /<table/i.test(text) ? parseHtmlTable(text) : parseCsv(text);
    if (!raw.length) { out.innerHTML = `<div class="alert alert-red">الملف فاضي أو مش مقروء</div>`; go.disabled = true; return; }
    const header = raw[0].map(c => String(c).trim());
    const start = header.some(h => /صنف|name/i.test(h)) ? 1 : 0;
    parsed = raw.slice(start).map(r => ({
      name: String(r[0] || "").trim(),
      code: String(r[1] || "").trim(),
      barcode: String(r[2] || "").trim(),
      category: String(r[3] || "").trim(),
      unit: String(r[4] || "").trim(),
      purchase_price: Number(String(r[5] || "0").replace(/[^\d.\-]/g, "")) || 0,
      sale_price: Number(String(r[6] || "0").replace(/[^\d.\-]/g, "")) || 0,
      min_qty: Number(String(r[7] || "0").replace(/[^\d.\-]/g, "")) || 0
    })).filter(r => r.name);
    out.innerHTML = `<div class="alert alert-green">اتقرأ ${parsed.length} صنف. أول ٣: ${parsed.slice(0, 3).map(p => esc(p.name)).join(" · ")}</div>`;
    go.disabled = parsed.length === 0;
  };

  go.onclick = async () => {
    go.disabled = true; go.textContent = "جارٍ الاستيراد…";
    const cats = cacheGet("categories").slice();
    const units = cacheGet("units");
    let added = 0, failed = 0;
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
    for (const p of parsed) {
      try {
        const catId = await ensureCat(p.category);
        const payload = {
          store_id: storeId(), name: p.name, code: p.code || null, category_id: catId,
          purchase_price: p.purchase_price, sale_price: p.sale_price, min_qty: p.min_qty, active: true
        };
        const created = await rest("items", { method: "POST", body: payload, prefer: "return=representation" });
        const item = created && created[0];
        if (!item) { failed++; continue; }
        if (p.barcode) {
          try { await rest("item_barcodes", { method: "POST", body: { store_id: storeId(), item_id: item.id, barcode: p.barcode, unit_id: null } }); } catch (e) { /* باركود مكرر */ }
        }
        added++;
      } catch (e) { failed++; }
    }
    await refreshAll(["items", "item_barcodes", "categories", "item_stock"]);
    m.close();
    toast(`تم استيراد ${added} صنف${failed ? " — فشل " + failed : ""} ✅`, failed ? "warn" : "");
    if (after) after(); else route();
  };
}
