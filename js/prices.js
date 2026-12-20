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
