/* رفع صور الهوية (لوجو المحل وأي صورة في الإعدادات) — ضغط في المتصفح + بكِت عام للقراءة */

async function brandReadFile(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error("تعذر قراءة الملف"));
    r.readAsDataURL(file);
  });
}

/* يضغط الصورة ويحوّلها لحجم صغير قبل الرفع (يفضل أقصى بعد ٦٠٠ بكسل) */
async function brandCompress(file, maxDim, quality) {
  maxDim = maxDim || 600;
  quality = quality || 0.86;
  const dataUrl = await brandReadFile(file);
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("الملف مش صورة صالحة"));
    i.src = dataUrl;
  });
  let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error("الملف مش صورة صالحة");
  const scale = Math.min(1, maxDim / Math.max(w, h));
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  const keepAlpha = /png|webp/i.test(file.type || "");
  if (!keepAlpha) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(img, 0, 0, w, h);
  const mime = keepAlpha ? "image/png" : "image/jpeg";
  const out = c.toDataURL(mime, quality);
  const blob = await (await fetch(out)).blob();
  return { blob: blob, mime: mime, width: w, height: h };
}

/* يرفع الصورة على بكِت branding ويرجّع الرابط العام */
async function brandUpload(blob, mime) {
  const ext = mime === "image/png" ? "png" : (mime === "image/webp" ? "webp" : "jpg");
  const name = "logo-" + (storeId() || "owner") + "-" + Date.now() + "." + ext;
  const res = await fetch(CFG.SUPABASE_URL + "/storage/v1/object/branding/" + name, {
    method: "POST",
    headers: {
      apikey: CFG.SUPABASE_ANON_KEY,
      Authorization: "Bearer " + CFG.SUPABASE_ANON_KEY,
      "x-store-token": (typeof token === "function" ? token() : "") || "",
      "content-type": mime,
      "x-upsert": "true",
      "cache-control": "max-age=31536000"
    },
    body: blob
  });
  if (!res.ok) {
    let msg = "";
    try { const j = await res.json(); msg = j.message || j.error || ""; } catch (e) {}
    throw new Error(msg || ("تعذر رفع الصورة (" + res.status + ")"));
  }
  return CFG.SUPABASE_URL + "/storage/v1/object/public/branding/" + name;
}

/* يحذف صورة قديمة من البكِت (تنضيف اختياري، مش شرط) */
async function brandDelete(url) {
  try {
    const m = /\/object\/public\/branding\/(.+)$/.exec(url || "");
    if (!m) return;
    await fetch(CFG.SUPABASE_URL + "/storage/v1/object/branding/" + m[1], {
      method: "DELETE",
      headers: {
        apikey: CFG.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + CFG.SUPABASE_ANON_KEY,
        "x-store-token": (typeof token === "function" ? token() : "") || ""
      }
    });
  } catch (e) {}
}

/* يضيف زر «اختر صورة من جهازك» + معاينة + «شيل الصورة» جنب أي خانة رابط صورة */
function wireImageField(input, opts) {
  opts = opts || {};
  if (!input || input._imgWired) return;
  input._imgWired = true;
  const label = opts.clearLabel || "شيل اللوجو";
  const box = document.createElement("div");
  box.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px";
  const pick = document.createElement("button");
  pick.type = "button"; pick.className = "btn btn-ghost btn-sm"; pick.textContent = "اختر صورة من جهازك";
  const clear = document.createElement("button");
  clear.type = "button"; clear.className = "btn btn-ghost btn-sm"; clear.textContent = label;
  const file = document.createElement("input");
  file.type = "file"; file.accept = "image/png,image/jpeg,image/webp"; file.style.display = "none";
  const prev = document.createElement("img");
  prev.alt = ""; prev.style.cssText = "width:54px;height:54px;object-fit:contain;border-radius:8px;background:#fff;border:1px solid #e5e7eb;display:none";
  box.append(pick, clear, file, prev);
  const host = input.closest("label") || input.parentElement;
  host.appendChild(box);

  const drawPrev = () => {
    const v = (input.value || "").trim();
    if (v) { prev.src = v; prev.style.display = ""; } else { prev.removeAttribute("src"); prev.style.display = "none"; }
  };
  drawPrev();
  input.addEventListener("input", drawPrev);

  pick.onclick = (e) => { e.preventDefault(); e.stopPropagation(); file.click(); };
  clear.onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!(input.value || "").trim()) { toast("مفيش صورة محفوظة", "warn"); return; }
    input.value = "";
    drawPrev();
    toast("اتشالت — اضغط حفظ الإعدادات عشان تتثبت");
  };
  file.onchange = async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(f.type || "")) { toast("الملف لازم يكون صورة PNG أو JPG أو WEBP", "err"); return; }
    if (f.size > 3145728) { toast("الحد الأقصى ٣ ميجا", "err"); return; }
    pick.disabled = true; const oldTxt = pick.textContent; pick.textContent = "بيرفع…";
    try {
      const out = await brandCompress(f, opts.maxDim || 600, opts.quality || 0.86);
      const url = await brandUpload(out.blob, out.mime);
      input.value = url;
      drawPrev();
      toast("الصورة اترفعت ✅ — اضغط حفظ الإعدادات");
      if (typeof opts.onDone === "function") opts.onDone(url);
    } catch (err) {
      toast(errMsg(err, "تعذر رفع الصورة"), "err");
    } finally { pick.disabled = false; pick.textContent = oldTxt; }
  };
}
