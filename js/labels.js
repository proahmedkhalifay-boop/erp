/* labels.js — طباعة ملصقات باركود (Code128) */
const CODE128 = (() => {
  const patterns = [
    "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
    "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
    "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
    "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
    "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
    "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
    "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
    "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
    "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
    "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
    "114131","311141","411131","211412","211214","211232","2331112"
  ];
  function encode(text) {
    const codes = [104]; // Start B
    for (const ch of String(text)) {
      const v = ch.charCodeAt(0);
      codes.push(v >= 32 && v <= 126 ? v - 32 : 0);
    }
    let sum = codes[0];
    for (let i = 1; i < codes.length; i++) sum += codes[i] * i;
    codes.push(sum % 103);
    codes.push(106); // stop
    return codes.map(c => patterns[c]).join("");
  }
  function svg(text, opts) {
    const o = Object.assign({ width: 1.6, height: 44, margin: 4 }, opts || {});
    const bits = encode(text);
    let x = o.margin, rects = "";
    for (let i = 0; i < bits.length; i++) {
      const w = Number(bits[i]) * o.width;
      if (i % 2 === 0) rects += `<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${o.height}" fill="#000"/>`;
      x += w;
    }
    const totalW = x + o.margin;
    return `<svg width="${totalW.toFixed(0)}" height="${o.height + 14}" viewBox="0 0 ${totalW.toFixed(2)} ${o.height + 14}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#fff"/>${rects}
      <text x="${(totalW / 2).toFixed(1)}" y="${o.height + 11}" font-size="10" text-anchor="middle" font-family="monospace">${esc(text)}</text></svg>`;
  }
  return { svg };
})();

async function renderLabels(mount) {
  const items = (cacheGet("items") || []).filter(i => i.active !== false);
  const bcs = cacheGet("item_barcodes") || [];
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>طباعة ملصقات باركود</h3><div class="spacer"></div>
        <label class="field" style="margin:0"><span>ملصق في الصف</span>
          <select id="lb-cols"><option>2</option><option selected>3</option><option>4</option><option>5</option></select></label>
        <button class="btn btn-primary btn-sm" id="lb-print">طباعة</button></div>
      <div class="panel-body" style="padding:16px">
        <div class="grid3" style="align-items:end">
          <label class="field" style="margin:0"><span>الصنف</span><select id="lb-item">
            ${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
          <label class="field" style="margin:0"><span>عدد الملصقات</span><input id="lb-qty" type="number" value="1" min="1"></label>
          <button class="btn btn-ghost" id="lb-add">+ إضافة للورقة</button>
        </div>
        <div id="lb-sheet" style="margin-top:16px;display:grid;gap:8px"></div>
      </div></div>`;

  const sheet = [];
  const drawSheet = () => {
    const cols = Number(mount.querySelector("#lb-cols").value || 3);
    const box = mount.querySelector("#lb-sheet");
    box.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    box.innerHTML = sheet.map((row, idx) => {
      const item = items.find(i => i.id === row.item_id) || {};
      const bc = row.barcode || (bcs.find(b => b.item_id === row.item_id && b.is_primary) || bcs.find(b => b.item_id === row.item_id) || {}).barcode || item.code || "";
      return `<div class="label-card" style="border:1px dashed #ccc;border-radius:8px;padding:6px;text-align:center;background:#fff">
        <div style="font-size:12px;font-weight:700;margin-bottom:2px">${esc(item.name || "")}</div>
        <div style="font-size:14px;color:#0F5132;font-weight:700">${money(item.sale_price)}</div>
        ${bc ? CODE128.svg(bc, { width: 1.4, height: 34 }) : `<div class="muted" style="font-size:11px">مفيش باركود</div>`}
        <button class="icon-btn" data-rm="${idx}" style="font-size:11px">🗑️</button>
      </div>`;
    }).join("");
    box.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { sheet.splice(+b.dataset.rm, 1); drawSheet(); });
  };

  mount.querySelector("#lb-add").onclick = () => {
    const id = mount.querySelector("#lb-item").value;
    const qty = Math.max(1, Number(mount.querySelector("#lb-qty").value || 1));
    for (let i = 0; i < qty; i++) sheet.push({ item_id: id });
    drawSheet();
  };
  mount.querySelector("#lb-cols").onchange = drawSheet;
  mount.querySelector("#lb-print").onclick = () => {
    if (!sheet.length) { toast("أضف ملصقات الأول", "err"); return; }
    const cols = Number(mount.querySelector("#lb-cols").value || 3);
    const cards = sheet.map(row => {
      const item = items.find(i => i.id === row.item_id) || {};
      const bc = (bcs.find(b => b.item_id === row.item_id && b.is_primary) || bcs.find(b => b.item_id === row.item_id) || {}).barcode || item.code || "";
      return `<div class="lbl">
        <div class="lbl-name">${esc(item.name || "")}</div>
        <div class="lbl-price">${money(item.sale_price)}</div>
        ${bc ? CODE128.svg(bc, { width: 1.4, height: 34 }) : ""}
      </div>`;
    }).join("");
    let box = document.getElementById("print-area");
    if (!box) { box = document.createElement("div"); box.id = "print-area"; document.body.appendChild(box); }
    box.innerHTML = `<style>
      #print-area .sheet { display:grid; grid-template-columns: repeat(${cols}, 1fr); gap:4mm; }
      #print-area .lbl { border:0.2mm dashed #999; border-radius:2mm; padding:1.5mm; text-align:center; page-break-inside:avoid; }
      #print-area .lbl-name { font-size:8pt; font-weight:700; }
      #print-area .lbl-price { font-size:10pt; color:#000; font-weight:700; }
      @media print { body > *:not(#print-area) { display:none !important; } #print-area { display:block !important; } }
    </style><div class="sheet">${cards}</div>`;
    window.print();
  };
  drawSheet();
}
