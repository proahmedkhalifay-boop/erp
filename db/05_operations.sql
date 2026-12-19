-- 05 جداول العمليات (جاهزة للمراحل الجاية: مبيعات/مشتريات/مرتجعات/مخزون/خزينة/فترات)
-- ============ الفترات المالية ============
create table if not exists public.periods (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open','closed')),
  closed_at timestamptz,
  closed_by uuid references public.app_users(id),
  opening_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists periods_open_uq on public.periods(store_id) where status = 'open';

-- ============ المبيعات ============
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id),
  customer_id uuid references public.customers(id),
  invoice_no text,
  period_id uuid references public.periods(id),
  sale_date timestamptz not null default now(),
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  paid numeric(14,2) not null default 0,
  due numeric(14,2) not null default 0,
  payment_method text not null default 'cash' check (payment_method in ('cash','card','wallet','credit')),
  status text not null default 'posted' check (status in ('draft','posted','void')),
  user_id uuid references public.app_users(id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sales_store_date_idx on public.sales(store_id, sale_date desc);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  item_id uuid not null references public.items(id),
  unit_id uuid references public.units(id),
  qty numeric(14,3) not null default 0,
  factor numeric(14,4) not null default 1,
  base_qty numeric(14,3) not null default 0,
  unit_price numeric(14,2) not null default 0,
  cost_price numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  barcode_used text,
  created_at timestamptz not null default now()
);
create index if not exists sale_items_sale_idx on public.sale_items(sale_id);

-- ============ المشتريات ============
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id),
  supplier_id uuid references public.suppliers(id),
  invoice_no text,
  supplier_invoice_no text,
  period_id uuid references public.periods(id),
  purchase_date timestamptz not null default now(),
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  paid numeric(14,2) not null default 0,
  due numeric(14,2) not null default 0,
  status text not null default 'posted' check (status in ('draft','posted','void')),
  user_id uuid references public.app_users(id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists purchases_store_date_idx on public.purchases(store_id, purchase_date desc);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  item_id uuid not null references public.items(id),
  unit_id uuid references public.units(id),
  qty numeric(14,3) not null default 0,
  factor numeric(14,4) not null default 1,
  base_qty numeric(14,3) not null default 0,
  unit_price numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0,
  tax numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists purchase_items_purchase_idx on public.purchase_items(purchase_id);

-- ============ المرتجعات ============
create table if not exists public.returns (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (kind in ('sale','purchase')),
  sale_id uuid references public.sales(id) on delete set null,
  purchase_id uuid references public.purchases(id) on delete set null,
  warehouse_id uuid references public.warehouses(id),
  party_id uuid,
  return_date timestamptz not null default now(),
  total numeric(14,2) not null default 0,
  reason text,
  status text not null default 'posted' check (status in ('draft','posted','void')),
  user_id uuid references public.app_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists returns_store_date_idx on public.returns(store_id, return_date desc);

create table if not exists public.return_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  return_id uuid not null references public.returns(id) on delete cascade,
  item_id uuid not null references public.items(id),
  unit_id uuid references public.units(id),
  qty numeric(14,3) not null default 0,
  base_qty numeric(14,3) not null default 0,
  unit_price numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

-- ============ حركة المخزون والأرصدة ============
create table if not exists public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id),
  item_id uuid not null references public.items(id),
  unit_id uuid references public.units(id),
  qty numeric(14,3) not null default 0,          -- موجب دخول، سالب خروج (بالوحدة الأساسية)
  unit_cost numeric(14,4) not null default 0,
  kind text not null check (kind in ('sale','purchase','return_in','return_out','adjust','transfer_in','transfer_out','stocktake','opening')),
  ref_table text,
  ref_id uuid,
  period_id uuid references public.periods(id),
  moved_at timestamptz not null default now(),
  user_id uuid references public.app_users(id),
  note text
);
create index if not exists stock_moves_store_item_idx on public.stock_moves(store_id, item_id, moved_at desc);
create index if not exists stock_moves_wh_idx on public.stock_moves(store_id, warehouse_id);

create table if not exists public.item_stock (
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  qty numeric(14,3) not null default 0,
  avg_cost numeric(14,4) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (store_id, warehouse_id, item_id)
);

-- ============ الجرد ============
create table if not exists public.stocktakes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id),
  period_id uuid references public.periods(id),
  take_date date not null default current_date,
  status text not null default 'draft' check (status in ('draft','approved')),
  user_id uuid references public.app_users(id),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.stocktake_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  stocktake_id uuid not null references public.stocktakes(id) on delete cascade,
  item_id uuid not null references public.items(id),
  book_qty numeric(14,3) not null default 0,
  actual_qty numeric(14,3) not null default 0,
  diff_qty numeric(14,3) generated always as (actual_qty - book_qty) stored,
  unit_cost numeric(14,4) not null default 0,
  diff_value numeric(14,2) generated always as ((actual_qty - book_qty) * unit_cost) stored
);
create index if not exists stocktake_items_st_idx on public.stocktake_items(stocktake_id);

-- ============ الخزينة والبنك ============
create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  account text not null default 'cash' check (account in ('cash','bank')),
  kind text not null check (kind in ('in','out','transfer')),
  amount numeric(14,2) not null default 0,
  ref_table text,
  ref_id uuid,
  period_id uuid references public.periods(id),
  move_date timestamptz not null default now(),
  user_id uuid references public.app_users(id),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists cash_moves_store_idx on public.cash_movements(store_id, move_date desc);

-- ============ RLS على جداول العمليات ============
do $$
declare t text;
begin
  foreach t in array array['periods','sales','sale_items','purchases','purchase_items','returns','return_items',
                           'stock_moves','item_stock','stocktakes','stocktake_items','cash_movements']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select using (store_id = public.current_store())', t, t);
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format('create policy %I_write on public.%I for all using (store_id = public.current_store() and public.can_write_sales()) with check (store_id = public.current_store() and public.can_write_sales())', t, t);
  end loop;
end $$;

-- حركة المخزون والجرد: صلاحية مخازن
do $$
declare t text;
begin
  foreach t in array array['stock_moves','item_stock','stocktakes','stocktake_items']
  loop
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format('create policy %I_write on public.%I for all using (store_id = public.current_store() and public.can_write_stock()) with check (store_id = public.current_store() and public.can_write_stock())', t, t);
  end loop;
end $$;
