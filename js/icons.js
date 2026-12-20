/* icons.js — أيقونات SVG خفيفة (بدون إيموجي عشان تشتغل على أي ويندوز) */
const ICONS = {
  home: "M3 11l9-8 9 8v9a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2z",
  box: "M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  store: "M3 9l2-5h14l2 5M3 9h18v11H3zM8 20v-6h8v6",
  folder: "M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  scale: "M12 3v18M5 8h14M7 8l-3 6h6zM17 8l-3 6h6zM8 21h8",
  users: "M16 20v-2a4 4 0 0 0-8 0v2M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M21 20v-2a3 3 0 0 0-2-2.8",
  truck: "M3 7h11v9H3zM14 10h4l3 3v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  bag: "M6 7h12l1 13H5zM9 7V5a3 3 0 0 1 6 0v2",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  wallet: "M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7V6a2 2 0 0 1 2-2h11M17 14h.01",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M5 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 12a7 7 0 0 0-.1-1l2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1L14.4 3H9.6l-.4 2.6a7 7 0 0 0-1.7 1l-2.4-1-2 3.4L5.1 11a7 7 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 2.6h4.8l.4-2.6a7 7 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6z",
  buildings: "M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M15 9h3a2 2 0 0 1 2 2v10M8 7h3M8 11h3M8 15h3M18 13h1M18 17h1",
  card: "M2 7h20v10H2zM2 11h20M6 15h4",
  plus: "M12 5v14M5 12h14",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4",
  edit: "M4 20h4l10-10-4-4L4 16zM14 6l4 4",
  trash: "M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6",
  refresh: "M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5",
  key: "M15 7a4 4 0 1 1-3.5 6l-1.5 1.5H8v2H6v2H3v-3l7-7A4 4 0 0 1 15 7",
  pause: "M8 5v14M16 5v14",
  play: "M6 4l14 8-14 8z",
  open: "M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1M3 7v11a2 2 0 0 0 2 2h13l3-8H6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  barcode: "M3 5v14M6 5v14M9 5v10M12 5v14M15 5v10M18 5v14M21 5v14",
  printer: "M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 13h10v8H7zM17 10h.01",
  check: "M4 12l6 6L20 6",
  alert: "M12 3l9 17H3zM12 9v5M12 17h.01",
  menu: "M4 7h16M4 12h16M4 17h16",
  cart: "M3 4h2l2.5 11h11L21 7H6M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2M18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2"
};

function ic(name, size) {
  const d = ICONS[name] || ICONS.box;
  const s = size || 18;
  return `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}
