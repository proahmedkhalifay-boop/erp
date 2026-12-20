/* entities.js — تعريف الشاشات (حقول + عناوين) لتوليد الجداول والفورمات */
const ENTITIES = {
  warehouses: {
    table: "warehouses", title: "المخازن", icon: "store",
    sub: "المخازن اللي البضاعة بتتخزن فيها",
    fields: [
      { key: "name", label: "اسم المخزن", type: "text", required: true },
      { key: "code", label: "كود", type: "text" },
      { key: "kind", label: "النوع", type: "select", options: [["main", "رئيسي"], ["branch", "فرع"], ["damaged", "تالف"]] },
      { key: "address", label: "العنوان", type: "text", hideInTable: true },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  },
  categories: {
    table: "categories", title: "الأقسام", icon: "folder",
    sub: "أقسام الأصناف (ألبان، مشروبات، بقالة…)",
    fields: [
      { key: "name", label: "اسم القسم", type: "text", required: true },
      { key: "parent_id", label: "قسم أب", type: "ref", ref: "categories", refLabel: "name" },
      { key: "sort_order", label: "الترتيب", type: "number", hideInTable: true },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  },
  units: {
    table: "units", title: "الوحدات", icon: "scale",
    sub: "قطعة / كرتونة / كيلو / لتر — بمعامل تحويل لكل صنف",
    fields: [
      { key: "name", label: "اسم الوحدة", type: "text", required: true },
      { key: "symbol", label: "الرمز", type: "text" },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  },
  cost_centers: {
    table: "cost_centers", title: "مراكز التكلفة", icon: "wallet",
    sub: "أقسام المصروفات (إيجار، كهربا، مرتبات…) — كل مصروف يتسجل على مركز",
    fields: [
      { key: "name", label: "اسم المركز", type: "text", required: true },
      { key: "code", label: "كود", type: "text" },
      { key: "notes", label: "ملاحظات", type: "textarea", hideInTable: true },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  },
  items: {
    table: "items", title: "الأصناف", icon: "box",
    sub: "كل صنف: بياناته + باركوداته + وحداته",
    fields: [
      { key: "name", label: "اسم الصنف", type: "text", required: true },
      { key: "code", label: "كود الصنف", type: "text" },
      { key: "category_id", label: "القسم", type: "ref", ref: "categories", refLabel: "name" },
      { key: "default_warehouse_id", label: "المخزن", type: "ref", ref: "warehouses", refLabel: "name" },
      { key: "base_unit_id", label: "الوحدة الأساسية", type: "ref", ref: "units", refLabel: "name" },
      { key: "purchase_price", label: "سعر الشراء", type: "money" },
      { key: "sale_price", label: "سعر البيع", type: "money" },
      { key: "min_qty", label: "حد أدنى", type: "number" },
      { key: "tax_rate", label: "ضريبة %", type: "number", hideInTable: true },
      { key: "image_url", label: "رابط صورة الصنف", type: "text", hideInTable: true },
      { key: "track_serials", label: "متتبَّع بالسيريال/IMEI", type: "bool", hideInTable: true },
      { key: "no_price_change", label: "ممنوع تغيير سعر البيع (حتى لو المستخدم عنده الصلاحية)", type: "bool", hideInTable: true },
      { key: "track_expiry", label: "متتبَّع بالصلاحية (باتشات)", type: "bool", hideInTable: true },
      { key: "notes", label: "ملاحظات", type: "textarea", hideInTable: true },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  },
  customers: {
    table: "customers", title: "العملاء", icon: "users",
    sub: "العملاء وأرصدتهم الافتتاحية — الكود بيتولد تلقائي (CUST001)",
    fields: [
      { key: "code", label: "الكود", type: "text" },
      { key: "name", label: "اسم العميل", type: "text", required: true },
      { key: "phone", label: "تليفون", type: "text" },
      { key: "address", label: "العنوان", type: "text", hideInTable: true },
      { key: "opening_balance", label: "رصيد افتتاحي", type: "money" },
      { key: "credit_limit", label: "حد الائتمان", type: "money", hideInTable: true },
      { key: "notes", label: "ملاحظات", type: "textarea", hideInTable: true },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  },
  suppliers: {
    table: "suppliers", title: "الموردين", icon: "truck",
    sub: "الموردين وأرصدتهم الافتتاحية — الكود بيتولد تلقائي (SUP001)",
    fields: [
      { key: "code", label: "الكود", type: "text" },
      { key: "name", label: "اسم المورد", type: "text", required: true },
      { key: "phone", label: "تليفون", type: "text" },
      { key: "address", label: "العنوان", type: "text", hideInTable: true },
      { key: "opening_balance", label: "رصيد افتتاحي", type: "money" },
      { key: "notes", label: "ملاحظات", type: "textarea", hideInTable: true },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  }
};

/* تسميات الأدوار */
const ROLE_LABELS = {
  super_admin: "أدمن أعلى", store_manager: "مدير محل", cashier: "كاشير",
  warehouse: "مخازن", accountant: "حسابات"
};

const STATUS_LABELS = { active: "نشط", suspended: "موقوف", trial: "تجريبي" };

function refName(table, id) {
  if (!id) return "—";
  const row = cacheGet(table).find(r => r.id === id);
  return row ? (row.name || row.code || row.id) : "—";
}
