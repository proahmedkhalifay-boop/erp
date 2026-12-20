/* prices.js — قوائم الأسعار (قطاعي/جملة/أي قائمة) */
async function renderPriceLists(mount) {
  drawPriceLists(mount);
  if (!window.__plRefreshing) {
    window.__plRefreshing = true;
    refreshAll(["price_lists", "item_prices"])
      .then(() => { window.__plRefreshing = false; if (document.querySelector("#pl-add")) drawPriceLists(mount); })
      .catch(() => { window.__plRefreshing = false; });
  }
}

function drawPriceLists(mount) {
  const lists = cacheGet("price_lists");
  const items = cacheGet("items").filter(i => i.active !== false);

  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>قوائم الأسعار</h3><div class="spacer"></div>
        <button class="btn btn-primary btn-sm" id="pl-add">+ قائمة جديدة</button></div>
      <div class="panel-body" style="padding:16px">
        <p class="muted">كل قائمة بتحدد سعر مختلف لنفس الصنف. العميل ممكن يتحدد له قائمة، والكاشير يقدر يختار القائمة وقت البيع.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>القائمة</th><th>النوع</th><th>أصناف لها سعر</th><th>افتراضية</th><th></th></tr></thead>
          <tbody>${lists.map(l => {
            const n = cacheGet("item_prices").filter(p => p.price_list_id === l.id).length;
            return `<tr data-id="${esc(l.id)}">
              <td><b>${esc(l.name)}</b></td>
              <td>${l.kind === "wholesale" ? "جملة" : "قطاعي"}</td>
              <td>${num(n, 0)}</td>
              <td>${l.is_default ? "✔" : ""}</td>
              <td><button class="btn btn-ghost btn-sm" data-prices>تعديل الأسعار</button>
                  <button class="icon-btn" data-edit title="تعديل الاسم">${ic("settings", 14)}</button></td>
            </tr>`;
          }).join("") || `<tr><td colspan="5"><div class="empty">مفيش قوائم — اعمل قائمة جديدة</div></td></tr>`}
          </tbody></table></div>
      </div></div>`;

  mount.querySelector("#pl-add").onclick = () => {
    const name = prompt("اسم القائمة (مثال: جملة، جملة كبار، موظفين):");
    if (!name) return;
    const kind = confirm("دي قائمة جملة؟ (موافق = جملة، إلغاء = قطاعي)") ? "wholesale" : "retail";
    rest("price_lists", { method: "POST", body: { store_id: storeId(), name, kind }, prefer: "return=representation" })
      .then(async () => { await refreshAll(["price_lists", "item_prices"]); renderPriceLists(mount); toast("اتضافت ✅"); })
      .catch(e => toast(e.message, "err"));
  };

  mount.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
    const id = b.closest("tr").dataset.id;
    const l = lists.find(x => x.id === id);
    const name = prompt("اسم القائمة:", l.name);
    if (!name) return;
    rest("price_lists", { method: "PATCH", filters: "id=eq." + id, body: { name }, prefer: "return=representation" })
      .then(async () => { await refreshAll(["price_lists"]); renderPriceLists(mount); })
      .catch(e => toast(e.message, "err"));
  });

  mount.querySelectorAll("[data-prices]").forEach(b => b.onclick = () => {
    const id = b.closest("tr").dataset.id;
    openListPrices(id, mount);
  });
}

function openListPrices(listId, mount) {
  const list = cacheGet("price_lists").find(l => l.id === listId);
  const items = cacheGet("items").filter(i => i.active !== false);
  const prices = cacheGet("item_prices").filter(p => p.price_list_id === listId);
  const priceOf = (itemId) => {
    const p = prices.find(x => x.item_id === itemId && !x.unit_id);
    return p ? p.price : "";
  };
  const m = modal({
    title: "أسعار — " + (list ? list.name : ""),
    wide: true,
    body: `<p class="muted">سيب السعر فاضي لو الصنف هياخد سعر البيع الأساسي.</p>
      <div class="table-wrap" style="max-height:60vh;overflow:auto"><table>
        <thead><tr><th>الصنف</th><th>سعر البيع الأساسي</th><th>سعر القائمة</th></tr></thead>
        <tbody>${items.map(i => `<tr data-item="${esc(i.id)}">
          <td class="wrap">${esc(i.name)}</td>
          <td class="muted">${money(i.sale_price)}</td>
          <td><input type="number" step="0.01" data-price value="${priceOf(i.id)}" style="width:120px"></td>
        </tr>`).join("")}</tbody></table></div>`,
    footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>حفظ الأسعار</button>`
  });
  m.foot.querySelector("[data-save]").onclick = async () => {
    const rows = [...m.body.querySelectorAll("tr[data-item]")];
    let ok = 0;
    for (const tr of rows) {
      const itemId = tr.dataset.item;
      const val = tr.querySelector("[data-price]").value.trim();
      const existing = prices.find(p => p.item_id === itemId && !p.unit_id);
      try {
        if (!val) {
          if (existing) await rest("item_prices", { method: "DELETE", filters: "id=eq." + existing.id });
        } else if (existing) {
          await rest("item_prices", { method: "PATCH", filters: "id=eq." + existing.id, body: { price: Number(val) }, prefer: "return=representation" });
        } else {
          await rest("item_prices", { method: "POST", body: { store_id: storeId(), price_list_id: listId, item_id: itemId, price: Number(val) }, prefer: "return=representation" });
        }
        ok++;
      } catch (e) { /* نكمل */ }
    }
    await refreshAll(["item_prices"]);
    m.close(); toast("اتحفظت أسعار " + ok + " صنف ✅");
    if (mount) renderPriceLists(mount);
  };
}

/* العروض */
async function renderPromotions(mount) {
  try { await refreshAll(["promotions"]); } catch (e) {}
  const promos = cacheGet("promotions") || [];
  const items = cacheGet("items") || [];
  const cats = cacheGet("categories") || [];
  const target = p => p.item_id ? (items.find(i => i.id === p.item_id) || {}).name || "—" : (cats.find(c => c.id === p.category_id) || {}).name || "كل الأصناف";
  mount.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>العروض</h3><div class="spacer"></div>
        <button class="btn btn-primary btn-sm" id="pr-add">+ عرض جديد</button></div>
      <div class="panel-body" style="padding:16px">
        <p class="muted">العروض بتتطبق تلقائي في الكاشير وقت البيع.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>الاسم</th><th>النوع</th><th>على</th><th>التفاصيل</th><th>الحالة</th><th></th></tr></thead>
          <tbody>${promos.map(p => `<tr data-id="${esc(p.id)}">
            <td>${esc(p.name)}</td>
            <td>${p.kind === "bxgy" ? "اشتري وخد" : "خصم %"}</td>
            <td>${esc(target(p))}</td>
            <td>${p.kind === "bxgy" ? `اشتري ${num(p.buy_qty,0)} وخد ${num(p.free_qty,0)}` : `خصم ${num(p.percent,0)}%`}</td>
            <td>${p.active !== false ? '<span class="badge badge-green">مفعّل</span>' : '<span class="badge badge-gray">موقوف</span>'}</td>
            <td><button class="icon-btn" data-toggle>${p.active !== false ? "⏸️" : "▶️"}</button>
                <button class="icon-btn" data-del>🗑️</button></td></tr>`).join("")
            || `<tr><td colspan="6"><div class="empty">مفيش عروض</div></td></tr>`}</tbody></table></div>
      </div></div>`;
  mount.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => {
    const row = promos.find(p => p.id === b.closest("tr").dataset.id);
    await rest("promotions", { method: "PATCH", filters: "id=eq." + row.id, body: { active: !(row.active !== false) } });
    renderPromotions(mount);
  });
  mount.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    if (!confirm("حذف العرض؟")) return;
    await rest("promotions", { method: "DELETE", filters: "id=eq." + b.closest("tr").dataset.id });
    renderPromotions(mount);
  });
  mount.querySelector("#pr-add").onclick = () => {
    const m = modal({
      title: "عرض جديد",
      body: `<label class="field"><span>اسم العرض</span><input id="pr-name" placeholder="اشتري ٢ وخد ١"></label>
        <div class="grid3">
          <label class="field"><span>النوع</span><select id="pr-kind">
            <option value="bxgy">اشتري X وخد Y</option><option value="percent">خصم نسبة %</option></select></label>
          <label class="field"><span>الصنف</span><select id="pr-item"><option value="">— كل الأصناف في القسم —</option>
            ${items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join("")}</select></label>
          <label class="field"><span>أو القسم</span><select id="pr-cat"><option value="">—</option>
            ${cats.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label>
        </div>
        <div class="grid3">
          <label class="field"><span>اشتري (كمية)</span><input id="pr-buy" type="number" value="2"></label>
          <label class="field"><span>خد (كمية مجانًا)</span><input id="pr-free" type="number" value="1"></label>
          <label class="field"><span>نسبة الخصم %</span><input id="pr-pct" type="number" value="0"></label>
        </div>`,
      footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-go>حفظ</button>`
    });
    m.foot.querySelector("[data-go]").onclick = async () => {
      const name = m.body.querySelector("#pr-name").value.trim() || "عرض";
      try {
        await rest("promotions", { method: "POST", body: {
          store_id: storeId(), name, kind: m.body.querySelector("#pr-kind").value,
          item_id: m.body.querySelector("#pr-item").value || null,
          category_id: m.body.querySelector("#pr-cat").value || null,
          buy_qty: Number(m.body.querySelector("#pr-buy").value || 0),
          free_qty: Number(m.body.querySelector("#pr-free").value || 0),
          percent: Number(m.body.querySelector("#pr-pct").value || 0), active: true
        }, prefer: "return=representation" });
        m.close(); toast("العرض اتضاف ✅"); renderPromotions(mount);
      } catch (e) { toast(e.message, "err"); }
    };
  };
}
