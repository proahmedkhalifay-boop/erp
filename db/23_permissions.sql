-- 23_permissions: صلاحيات دقيقة + نطاق مخازن/خزائن + حماية الأسعار
alter table public.app_users add column if not exists warehouse_ids uuid[];
alter table public.app_users add column if not exists account_ids uuid[];

create or replace function public.has_perm(p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when u.role in ('super_admin','store_manager') then true
      else coalesce((u.permissions -> p_perm)::boolean, (u.permissions ? p_perm), false)
    end
    from public.app_users u where u.id = public.current_user_id()), false)
$$;

create or replace function public.in_scope_wh(p_wh uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when u.role in ('super_admin','store_manager') then true
      when u.warehouse_ids is null or array_length(u.warehouse_ids,1) is null then true
      else p_wh = any(u.warehouse_ids)
    end
    from public.app_users u where u.id = public.current_user_id()), false)
$$;

create or replace function public.in_scope_acc(p_acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when u.role in ('super_admin','store_manager') then true
      when u.account_ids is null or array_length(u.account_ids,1) is null then true
      else p_acc is null or p_acc = any(u.account_ids)
    end
    from public.app_users u where u.id = public.current_user_id()), false)
$$;

-- صلاحيات افتراضية للمستخدمين الحاليين حسب الدور
update public.app_users set permissions = case role
    when 'cashier' then '{"pos.sell":true,"returns.sale":true}'::jsonb
    when 'warehouse' then '{"purchases.create":true,"returns.purchase":true,"stocktake.do":true}'::jsonb
    when 'accountant' then '{"reports.view":true,"cash.vouchers":true}'::jsonb
    when 'store_manager' then '{"pos.sell":true,"returns.sale":true,"returns.purchase":true,"purchases.create":true,"reports.view":true,"items.price":true,"stocktake.do":true,"cash.vouchers":true,"docs.edit":true,"settings.manage":true}'::jsonb
    else coalesce(permissions, '{}'::jsonb)
  end
where permissions is null or permissions = 'null'::jsonb or permissions = '{}'::jsonb;

-- حماية تغيير الأسعار
create or replace function public.items_price_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.sale_price is distinct from old.sale_price or new.purchase_price is distinct from old.purchase_price)
     and not public.has_perm('items.price') then
    raise exception 'مش مسموح لك بتعديل أسعار الأصناف' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists items_price_guard on public.items;
create trigger items_price_guard before update on public.items
  for each row execute function public.items_price_guard();

-- نطاق المخازن على المخزون وحركاته
drop policy if exists item_stock_read on public.item_stock;
create policy item_stock_read on public.item_stock for select
  using (store_id = public.current_store() and public.in_scope_wh(warehouse_id));
drop policy if exists item_stock_write on public.item_stock;
create policy item_stock_write on public.item_stock for all
  using (store_id = public.current_store() and public.can_write_stock() and public.in_scope_wh(warehouse_id))
  with check (store_id = public.current_store() and public.can_write_stock() and public.in_scope_wh(warehouse_id));

drop policy if exists stock_moves_read on public.stock_moves;
create policy stock_moves_read on public.stock_moves for select
  using (store_id = public.current_store() and public.in_scope_wh(warehouse_id));
drop policy if exists stock_moves_write on public.stock_moves;
create policy stock_moves_write on public.stock_moves for all
  using (store_id = public.current_store() and public.can_write_stock() and public.in_scope_wh(warehouse_id))
  with check (store_id = public.current_store() and public.can_write_stock() and public.in_scope_wh(warehouse_id));

-- نطاق الخزائن على الحركات والسندات
drop policy if exists cash_movements_read on public.cash_movements;
create policy cash_movements_read on public.cash_movements for select
  using (store_id = public.current_store() and public.in_scope_acc(account_id));
drop policy if exists cash_movements_write on public.cash_movements;
create policy cash_movements_write on public.cash_movements for all
  using (store_id = public.current_store() and public.can_write_sales() and public.in_scope_acc(account_id))
  with check (store_id = public.current_store() and public.can_write_sales() and public.in_scope_acc(account_id));

drop policy if exists vouchers_read on public.vouchers;
create policy vouchers_read on public.vouchers for select
  using (public.is_super() or (store_id = public.current_store() and public.in_scope_acc(account_id)));
drop policy if exists vouchers_write on public.vouchers;
create policy vouchers_write on public.vouchers for all
  using (public.is_super() or (store_id = public.current_store() and public.can_write_sales() and public.in_scope_acc(account_id)))
  with check (public.is_super() or (store_id = public.current_store() and public.can_write_sales() and public.in_scope_acc(account_id)));

grant execute on function public.has_perm, public.in_scope_wh, public.in_scope_acc to authenticated;
