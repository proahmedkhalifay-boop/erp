/* entities.js — تعريف الشاشات (حقول + عناوين) لتوليد الجداول والفورمات */
const ENTITIES = {
  warehouses: {
    table: "warehouses", title: "المخازن", icon: "store",
    sub: "المخازن اللي البضاعة بتتخزن فيها",
    formNote: "المخزن بيحدد أرصدة الأصناف والتقارير. تقدر تخلي لكل فرع/مخزن رصيده المستقل، والتحويل بينهم من شاشة التحويلات.",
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
    formNote: "القسم بيتنسب لكل صنف، وبتقدر تعمل أقسام فرعية من «قسم أب». الاسم لازم يكون مختلف عن أي قسم تاني في نفس المحل.",
    fields: [
      { key: "name", label: "اسم القسم", type: "text", required: true },
      { key: "parent_id", label: "قسم أب", type: "ref", ref: "categories", refLabel: "name" },
      { key: "sort_order", label: "الترتيب", type: "number", hideInTable: true },
      { key: "active", label: "مفعّل", type: "bool" }
    ]
  },
  units: {
    table: "units", title: "الوحدات", icon: "scale",
    sub: "قائمة وحدات المحل — المعامل والأسعار بتتحدد لكل صنف على حدة",
    pageNote: "<b>الوحدات هنا قائمة عامة للمحل (قطعة / كرتونة / كيلو / بالته…).</b> المعامل والأسعار مش هنا — بتتحدد جوه كل صنف في تبويب «الوحدات»: الوحدة الأساسية + كام منها في الكرتونة/البالته. أي وحدة تضيفها هنا بتظهر كاقتراح في كل الأصناف.",
    formNote: "اسم الوحدة هنا مجرد تعريف للمحل. المعامل (كام قطعة في الكرتونة) وسعر كل وحدة بيتحددوا جوه الصنف نفسه، لأن نفس الكرتونة ممكن تكون ١٢ في صنف و٢٤ في صنف تاني.",
    fields: [
      { key: "name", label: "اسم الوحدة", type: "text", required: true },
      { key: "symbol", label: "الرمز", type: "text" },
      { key: "used", label: "مستخدمة في", type: "text", compute: (r) => {
          const n = (cacheGet("item_units") || []).filter(u => u.unit_id === r.id).length;
          return n ? n + " صنف" : "لسه ما استخدمتش";
        } },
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
    formNote: "الكود بيتولد تلقائي (CUST001) وتقدر تعدّله. الاسم لازم يكون مختلف عن أي عميل تاني في نفس المحل — التكرار بيترفض.",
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
    formNote: "الكود بيتولد تلقائي (SUP001) وتقدر تعدّله. الاسم لازم يكون مختلف عن أي مورد تاني في نفس المحل.",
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
