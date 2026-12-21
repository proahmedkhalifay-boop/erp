/* printer.js — طباعة صامتة على طابعة إيصالات 80mm عبر WebUSB / Web Serial (ESC/POS)
   + فتح درج النقود. لو مفيش طابعة متوصلة، كل حاجة بترجع للطباعة العادية window.print(). */

const EP = {
  cfg: null,
  device: null,          // USBDevice
  port: null,            // SerialPort
  endpoint: null,        // OUT endpoint number
  iface: null,
  connected: false,
  busy: false
};

/* ---------- الإعدادات ---------- */
function epCfg() {
  if (EP.cfg) return EP.cfg;
  EP.cfg = Object.assign({
    enabled: false,
    mode: "usb",          // usb | serial
    width_mm: 80,         // 80 | 58
    drawer: true,         // فتح الدرج مع الدفع الكاش
    vendor_id: null,
    product_id: null,
    baud: 9600,
    silent_receipt: true  // طباعة الإيصالات صامتة
  }, LS.get("sm.printer", {}) || {});
  return EP.cfg;
}
function epSave(patch) {
  EP.cfg = Object.assign(epCfg(), patch || {});
  LS.set("sm.printer", EP.cfg);
  return EP.cfg;
}
function epSupported() {
  return !!(navigator.usb || navigator.serial);
}
function epStatus() {
  if (!epSupported()) return { ok: false, text: "المتصفح ده مش بيدعم الطباعة المباشرة — استخدم كروم على ويندوز" };
  if (EP.connected) return { ok: true, text: "متوصلة" };
  const c = epCfg();
  if (c.vendor_id && c.mode === "usb") return { ok: false, text: "متسجلة — اضغط «توصيل» لفتح الاتصال" };
  return { ok: false, text: "مش متوصلة" };
}

/* ---------- الاتصال ---------- */
async function epConnect() {
  const c = epCfg();
  if (c.mode === "serial") return epConnectSerial();
  if (!navigator.usb) throw new Error("المتصفح مش بيدعم USB — استخدم كروم");
  let device = null;
  try {
    device = await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] });
  } catch (e) {
    // طابعات كتير بتتعرف كـvendor-specific — بنسأل المستخدم يختارها من القايمة كلها
    if (e && e.name === "NotFoundError") {
      device = await navigator.usb.requestDevice({ filters: [{ classCode: 255 }, { classCode: 7 }, { classCode: 0 }] });
    } else throw e;
  }
  if (!device) throw new Error("مفيش طابعة اتختارت");
  await epOpenUsb(device);
  epSave({ vendor_id: device.vendorId, product_id: device.productId, enabled: true, mode: "usb" });
  return epStatus();
}

async function epOpenUsb(device) {
  await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const iface = device.configuration.interfaces
    .find(i => i.alternate && i.alternate.interfaceClass === 7) || device.configuration.interfaces[0];
  await device.claimInterface(iface.interfaceNumber);
  const alt = iface.alternate || (iface.alternates && iface.alternates[0]);
  const ep = (alt && alt.endpoints || []).find(e => e.direction === "out");
  if (!ep) throw new Error("الطابعة ملهاش منفذ إخراج");
  EP.device = device; EP.iface = iface.interfaceNumber; EP.endpoint = ep.endpointNumber;
  EP.connected = true;
  return true;
}

async function epReconnect() {
  const c = epCfg();
  if (c.mode === "serial") return epReconnectSerial();
  if (!navigator.usb || !c.vendor_id) return false;
  try {
    const devices = await navigator.usb.getDevices();
    const d = devices.find(x => x.vendorId === c.vendor_id && (!c.product_id || x.productId === c.product_id));
    if (!d) return false;
    await epOpenUsb(d);
    return true;
  } catch (e) { EP.connected = false; return false; }
}

async function epConnectSerial() {
  if (!navigator.serial) throw new Error("المتصفح مش بيدعم Serial — استخدم كروم");
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: Number(epCfg().baud) || 9600 });
  EP.port = port; EP.connected = true;
  epSave({ enabled: true, mode: "serial" });
  return epStatus();
}
async function epReconnectSerial() {
  if (!navigator.serial) return false;
  try {
    const ports = await navigator.serial.getPorts();
    if (!ports.length) return false;
    const p = ports[0];
    await p.open({ baudRate: Number(epCfg().baud) || 9600 });
    EP.port = p; EP.connected = true; return true;
  } catch (e) { return false; }
}

/* ---------- إرسال خام ---------- */
async function epWrite(bytes) {
  if (!EP.connected) {
    const ok = await epReconnect();
    if (!ok) throw new Error("الطابعة مش متوصلة");
  }
  if (EP.port) {
    const w = EP.port.writable.getWriter();
    await w.write(bytes); w.releaseLock();
    return true;
  }
  await EP.device.transferOut(EP.endpoint, bytes);
  return true;
}

const EP_ESC = {
  init: [0x1B, 0x40],
  feed: (n) => [0x1B, 0x64, n || 1],
  cut: [0x1D, 0x56, 0x42, 0x00],
  drawer: [0x1B, 0x70, 0x00, 0x19, 0xFA]
};

async function epKickDrawer() {
  await epWrite(new Uint8Array(EP_ESC.drawer));
  return true;
}

/* ---------- تحويل الإيصال لصورة أحادية ثم ESC/POS raster ---------- */
async function epCssText() {
  if (EP.css) return EP.css;
  try {
    const res = await fetch("css/app.css", { cache: "force-cache" });
    EP.css = await res.text();
  } catch (e) { EP.css = ""; }
  return EP.css;
}

async function epLogoDataUrl(html) {
  // اللوجو لازم يتحول data:URL عشان يتنرسم جوه الصورة
  const m = html.match(/src="([^"]+)"/g) || [];
  let out = html;
  for (const tag of m) {
    const url = tag.slice(5, -1);
    if (url.startsWith("data:")) continue;
    try {
      const r = await fetch(url, { mode: "cors" });
      const b = await r.blob();
      const data = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
      out = out.split(url).join(data);
    } catch (e) { /* لو اللوجو مش قابل للقراءة نكمّل من غيره */ }
  }
  return out;
}

/* SVG foreignObject لازم XHTML صحيح: نغلق الوسوم الفردية ونهرّب & */
function epXhtml(html, css) {
  const cssBlock = String(css || "").replace(/]]>/g, "]]&gt;");
  let out = String(html || "");
  out = out.replace(/<style>[\s\S]*?<\/style>/g, "");
  out = out.replace(/<(br|hr)\s*>/gi, "<$1/>");
  out = out.replace(/<(img|input|meta|link)([^>]*?)\/?>/gi, "<$1$2/>");
  out = out.replace(/&(?!(#\d+|[a-zA-Z][a-zA-Z0-9]*);)/g, "&amp;");
  return `<style><![CDATA[${cssBlock}]]></style>` + out;
}

async function epRenderCanvas(html, widthMm) {
  const dots = Math.round((Number(widthMm) || 80) / 25.4 * 203 / 8) * 8; // عرض الطباعة بالـdots (مضاعف 8)
  const css = await epCssText();
  const withLogo = await epLogoDataUrl(html);
  const inner = `<style>${css}
    html,body{background:#fff;margin:0;padding:0}
    .pd{width:${dots}px;box-sizing:border-box;padding:0 8px;background:#fff;color:#000;font-family:Tahoma,"Segoe UI",Arial,sans-serif;font-size:12px}
    .pd table{width:100%;border-collapse:collapse}
    .pd th,.pd td{padding:2px 0;font-size:12px}
    .pd .row-between{display:flex;justify-content:space-between;gap:8px}
    .pd .pd-by,.pd .muted{color:#333}
    .pc{page-break-after:always}
  </style>${withLogo}`;
  // نقيس الارتفاع الأول
  const measure = document.createElement("div");
  measure.style.cssText = `position:fixed;left:-99999px;top:0;width:${dots}px;background:#fff`;
  measure.innerHTML = inner;
  document.body.appendChild(measure);
  const h = Math.max(120, Math.ceil(measure.getBoundingClientRect().height));
  measure.remove();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${dots}" height="${h}">
      <foreignObject width="100%" height="100%">${epXhtml(inner, css)}</foreignObject>
    </svg>`;
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const canvas = document.createElement("canvas");
  canvas.width = dots; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, dots, h);
  ctx.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  return canvas;
}

function epCanvasToRaster(canvas) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext("2d");
  const data = ctx.getImageData(0, 0, w, h).data;
  const bytesPerRow = w / 8;
  const out = [];
  // GS v 0 m xL xH yL yH
  out.push(0x1D, 0x76, 0x30, 0x00, bytesPerRow & 0xFF, (bytesPerRow >> 8) & 0xFF, h & 0xFF, (h >> 8) & 0xFF);
  for (let y = 0; y < h; y++) {
    for (let bx = 0; bx < bytesPerRow; bx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit;
        const i = (y * w + x) * 4;
        const a = data[i + 3];
        const lum = a === 0 ? 255 : (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        if (lum < 128) byte |= (0x80 >> bit);
      }
      out.push(byte);
    }
  }
  return new Uint8Array(out);
}

/* ---------- الواجهة العامة ---------- */
async function epPrintHtml(html, opts) {
  const o = opts || {};
  if (!epSupported()) throw new Error("المتصفح مش بيدعم الطباعة المباشرة");
  if (EP.busy) throw new Error("فيه طباعة شغالة");
  EP.busy = true;
  try {
    const c = epCfg();
    const canvas = await epRenderCanvas(html, c.width_mm);
    const raster = epCanvasToRaster(canvas);
    const parts = [];
    parts.push(...EP_ESC.init);
    parts.push(...EP_ESC.feed(1));
    await epWrite(new Uint8Array(parts));
    await epWrite(raster);
    if (o.drawer && c.drawer) await epWrite(new Uint8Array(EP_ESC.drawer));
    await epWrite(new Uint8Array(EP_ESC.feed(3)));
    await epWrite(new Uint8Array(EP_ESC.cut));
    return { ok: true, width: canvas.width, height: canvas.height };
  } finally { EP.busy = false; }
}

async function epTest() {
  const st = (cacheGet("store_settings") || [])[0] || {};
  const html = `<div class="pd">
    <div style="text-align:center;font-weight:800;font-size:15px">${esc(st.store_name || "اختبار الطباعة")}</div>
    <div style="text-align:center;margin:4px 0 8px">صفحة تجريبية — El yaqeen ERP</div>
    <div class="row-between"><span>التاريخ</span><b dir="ltr">${new Date().toLocaleString("en-GB")}</b></div>
    <div class="row-between"><span>المقاس</span><b>${epCfg().width_mm}mm</b></div>
    <div class="row-between"><span>فتح الدرج</span><b>${epCfg().drawer ? "مفعّل" : "موقوف"}</b></div>
    <div style="border-top:1px dashed #000;margin:8px 0"></div>
    <div class="row-between"><span>أرز مصري ١ كجم × ٢</span><b>70.00 ج.م</b></div>
    <div class="row-between"><span>جبنة بيضاء × ١</span><b>120.00 ج.م</b></div>
    <div class="row-between total"><span>الإجمالي</span><b>190.00 ج.م</b></div>
    <div style="text-align:center;margin-top:8px">لو الورقة دي طلعت سليمة، الطباعة المباشرة شغالة ✅</div>
  </div>`;
  return epPrintHtml(html, { drawer: true });
}

/* هل نطبع صامت؟ (الإيصالات بس، ولما الطابعة تكون متسجلة ومتوصلة أو قابلة لإعادة الاتصال) */
function epTrySilent(part, html, opts) {
  const c = epCfg();
  if (!c.enabled || !c.silent_receipt) return false;
  if (part !== "receipt" && part !== "shift" && part !== "voucher") return false;
  if (!epSupported()) return false;
  epPrintHtml(html, opts || {}).catch(e => {
    try { toast("الطباعة المباشرة فشلت (" + e.message + ") — بنطبع بالطريقة العادية", "warn"); } catch (x) {}
    // احتياطي: نطبع بالديالوج العادي
    try { window.print(); } catch (x) {}
  });
  return true;
}
