-- نظام إدارة السوبر ماركت — 01 المخطط (متعدد المحلات)
create extension if not exists pgcrypto;

create or replace function public.tg_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  max_users int not null default 3,
  max_warehouses int not null default 1,
  price_monthly numeric(12,2) not null default 0,
  features jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  owner_name text,
  phone text,
  address text,
  plan_id uuid references public.plans(id),
  status text not null default 'active' check (status in ('active','suspended','trial')),
  max_users int not null default 5,
  max_warehouses int not null default 1,
  subscription_end date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references public.stores(id) on delete cascade,
  username text not null,
  password_hash text not null,
  full_name text not null,
  phone text,
  role text not null default 'cashier'
    check (role in ('super_admin','store_manager','cashier','warehouse','accountant')),
  permissions jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists app_users_store_username_uq
  on public.app_users(store_id, lower(username)) where deleted_at is null and store_id is not null;
create unique index if not exists app_users_super_username_uq
  on public.app_users(lower(username)) where deleted_at is null and store_id is null;

create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  code text,
  kind text not null default 'main' check (kind in ('main','branch','damaged')),
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists warehouses_store_name_uq
  on public.warehouses(store_id, lower(name)) where deleted_at is null;

create table if not exists public.sessions (
  token uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  store_id uuid references public.stores(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  device text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  parent_id uuid references public.categories(id) on delete set null,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  symbol text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text,
  name text not null,
  category_id uuid references public.categories(id) on delete set null,
  default_warehouse_id uuid references public.warehouses(id) on delete set null,
  base_unit_id uuid references public.units(id) on delete set null,
  purchase_price numeric(14,2) not null default 0,
  sale_price numeric(14,2) not null default 0,
  min_qty numeric(14,3) not null default 0,
  tax_rate numeric(5,2) not null default 0,
  image_url text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists items_store_code_uq
  on public.items(store_id, code) where deleted_at is null and code is not null;
create index if not exists items_store_name_idx on public.items(store_id, lower(name));

create table if not exists public.item_units (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete restrict,
  factor numeric(14,4) not null default 1,
  sale_price numeric(14,2),
  purchase_price numeric(14,2),
  barcode text,
  is_base boolean not null default false,
  is_default_sale boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists item_units_item_idx on public.item_units(item_id);

create table if not exists public.item_barcodes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  unit_id uuid references public.units(id) on delete set null,
  barcode text not null,
  kind text not null default 'fixed' check (kind in ('fixed','scale','supplier')),
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists item_barcodes_store_barcode_uq
  on public.item_barcodes(store_id, barcode);
create index if not exists item_barcodes_item_idx on public.item_barcodes(item_id);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  phone text,
  address text,
  opening_balance numeric(14,2) not null default 0,
  credit_limit numeric(14,2) not null default 0,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  phone text,
  address text,
  opening_balance numeric(14,2) not null default 0,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.store_settings (
  store_id uuid primary key references public.stores(id) on delete cascade,
  currency text not null default 'EGP',
  scale_barcode_enabled boolean not null default true,
  scale_barcode_prefix text not null default '',
  scale_item_digits int not null default 7,
  scale_value_digits int not null default 5,
  scale_value_type text not null default 'weight' check (scale_value_type in ('weight','price')),
  scale_weight_unit text not null default 'kg',
  default_tax_rate numeric(5,2) not null default 0,
  invoice_prefix text not null default 'INV',
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['stores','app_users','warehouses','categories','units','items','item_units','customers','suppliers']
  loop
    execute format('drop trigger if exists trg_touch_%1$s on public.%1$s', t);
    execute format('create trigger trg_touch_%1$s before update on public.%1$s for each row execute function public.tg_touch()', t);
  end loop;
end $$;
