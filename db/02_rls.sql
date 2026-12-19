-- 02 الأمان: دوال الجلسة + سياسات RLS
create or replace function public.current_store() returns uuid
language sql stable security definer set search_path = public as $$
  select s.store_id from public.sessions s
  where s.token = nullif(current_setting('request.headers', true)::json->>'x-store-token','')::uuid
    and s.expires_at > now()
$$;

create or replace function public.current_user_id() returns uuid
language sql stable security definer set search_path = public as $$
  select s.user_id from public.sessions s
  where s.token = nullif(current_setting('request.headers', true)::json->>'x-store-token','')::uuid
    and s.expires_at > now()
$$;

create or replace function public.current_role() returns text
language sql stable security definer set search_path = public as $$
  select u.role from public.app_users u where u.id = public.current_user_id()
$$;

create or replace function public.current_warehouse() returns uuid
language sql stable security definer set search_path = public as $$
  select s.warehouse_id from public.sessions s
  where s.token = nullif(current_setting('request.headers', true)::json->>'x-store-token','')::uuid
    and s.expires_at > now()
$$;

create or replace function public.is_super() returns boolean
language sql stable as $$ select coalesce(public.current_role() = 'super_admin', false) $$;

create or replace function public.can_manage() returns boolean
language sql stable as $$ select coalesce(public.current_role() in ('super_admin','store_manager'), false) $$;

create or replace function public.can_write_stock() returns boolean
language sql stable as $$
  select coalesce(public.current_role() in ('super_admin','store_manager','warehouse'), false) $$;

create or replace function public.can_write_sales() returns boolean
language sql stable as $$
  select coalesce(public.current_role() in ('super_admin','store_manager','cashier','accountant'), false) $$;

grant execute on function public.current_store, public.current_user_id, public.current_role,
  public.current_warehouse, public.is_super, public.can_manage, public.can_write_stock,
  public.can_write_sales to anon, authenticated;

-- تفعيل RLS على كل الجداول
do $$
declare t text;
begin
  foreach t in array array['plans','stores','app_users','warehouses','sessions','categories','units','items','item_units','item_barcodes','customers','suppliers','store_settings']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- plans
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select using (public.current_store() is not null or public.is_super());
drop policy if exists plans_write on public.plans;
create policy plans_write on public.plans for all using (public.is_super()) with check (public.is_super());

-- stores
drop policy if exists stores_read on public.stores;
create policy stores_read on public.stores for select
  using (public.is_super() or id = public.current_store());
drop policy if exists stores_write on public.stores;
create policy stores_write on public.stores for all using (public.is_super()) with check (public.is_super());

-- app_users
drop policy if exists users_read on public.app_users;
create policy users_read on public.app_users for select
  using (public.is_super() or id = public.current_user_id()
         or (store_id = public.current_store() and public.can_manage()));
drop policy if exists users_insert on public.app_users;
create policy users_insert on public.app_users for insert
  with check (public.is_super()
    or (store_id = public.current_store() and public.can_manage() and role <> 'super_admin'));
drop policy if exists users_update on public.app_users;
create policy users_update on public.app_users for update
  using (public.is_super() or (store_id = public.current_store() and public.can_manage() and role <> 'super_admin'))
  with check (public.is_super() or (store_id = public.current_store() and public.can_manage() and role <> 'super_admin'));

-- مخازن / أقسام / وحدات / أصناف / باركودات / وحدات الأصناف
do $$
declare t text;
begin
  foreach t in array array['warehouses','categories','units','items','item_units','item_barcodes']
  loop
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select using (store_id = public.current_store())', t, t);
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format('create policy %I_write on public.%I for all using (store_id = public.current_store() and public.can_write_stock()) with check (store_id = public.current_store() and public.can_write_stock())', t, t);
  end loop;
end $$;

-- عملاء / موردين
do $$
declare t text;
begin
  foreach t in array array['customers','suppliers']
  loop
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select using (store_id = public.current_store())', t, t);
    execute format('drop policy if exists %I_write on public.%I', t, t);
    execute format('create policy %I_write on public.%I for all using (store_id = public.current_store() and public.can_write_sales()) with check (store_id = public.current_store() and public.can_write_sales())', t, t);
  end loop;
end $$;

-- store_settings
drop policy if exists settings_read on public.store_settings;
create policy settings_read on public.store_settings for select using (store_id = public.current_store());
drop policy if exists settings_write on public.store_settings;
create policy settings_write on public.store_settings for all
  using (store_id = public.current_store() and public.can_manage())
  with check (store_id = public.current_store() and public.can_manage());

-- sessions: ممنوع الوصول المباشر (كل الدخول عبر الدوال)
drop policy if exists sessions_none on public.sessions;
