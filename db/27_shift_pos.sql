-- 27: ورديات الكاشير + دفع مقسّم + تعليق فواتير + موافقات مدير + فحص سعر
alter table public.app_users add column if not exists pin_hash text;
alter table public.store_settings add column if not exists max_discount_pct numeric default 10;
alter table public.store_settings add column if not exists allow_negative_stock boolean default false;
alter table public.sales add column if not exists shift_id uuid;
alter table public.sales add column if not exists discount_approved_by uuid;
alter table public.sales add column if not exists void_approved_by uuid;
alter table public.cash_movements add column if not exists shift_id uuid;

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id),
  user_id uuid references public.app_users(id),
  opened_at timestamptz not null default now(),
  opening_float numeric not null default 0,
  closed_at timestamptz,
  expected_cash numeric,
  counted_cash numeric,
  difference numeric,
  status text not null default 'open',
  notes text,
  closed_by uuid references public.app_users(id),
  period_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists shifts_store_idx on public.shifts(store_id, status);

create table if not exists public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  method text not null,
  amount numeric not null default 0,
  account_id uuid references public.accounts(id),
  created_at timestamptz not null default now()
);
create index if not exists sale_payments_sale_idx on public.sale_payments(sale_id);

create table if not exists public.holds (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id),
  user_id uuid references public.app_users(id),
  label text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists holds_store_idx on public.holds(store_id, created_at desc);

alter table public.shifts enable row level security;
alter table public.sale_payments enable row level security;
alter table public.holds enable row level security;

drop policy if exists shifts_read on public.shifts;
create policy shifts_read on public.shifts for select using (
  public.is_super() or (store_id = public.current_store()
    and (user_id = public.current_user_id() or public.has_perm('reports.view') or public.can_manage()))
);
drop policy if exists shifts_write on public.shifts;
create policy shifts_write on public.shifts for all using (
  public.is_super() or (store_id = public.current_store() and public.can_write_sales())
);

drop policy if exists sale_payments_read on public.sale_payments;
create policy sale_payments_read on public.sale_payments for select using (
  public.is_super() or store_id = public.current_store()
);
drop policy if exists sale_payments_write on public.sale_payments;
create policy sale_payments_write on public.sale_payments for all using (
  public.is_super() or (store_id = public.current_store() and public.can_write_sales())
);

drop policy if exists holds_read on public.holds;
create policy holds_read on public.holds for select using (
  public.is_super() or (store_id = public.current_store() and public.can_write_sales())
);
drop policy if exists holds_write on public.holds;
create policy holds_write on public.holds for all using (
  public.is_super() or (store_id = public.current_store() and public.can_write_sales())
);

create or replace function public.api_set_pin(p_user_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store();
begin
  if not (public.is_super() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if p_pin is null or length(p_pin) < 4 then
    return jsonb_build_object('ok', false, 'error', 'bad_pin', 'message', 'الـPIN ٤ أرقام على الأقل');
  end if;
  update public.app_users set pin_hash = crypt(p_pin, gen_salt('bf', 10))
   where id = p_user_id and (v_store is null or store_id = v_store);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_verify_pin(p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); u public.app_users;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into u from public.app_users
   where store_id = v_store and active and pin_hash is not null and pin_hash = crypt(p_pin, pin_hash)
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'bad_pin', 'message', 'الـPIN غلط'); end if;
  if not (u.role = 'store_manager' or coalesce((u.permissions->>'items.price')::boolean, false)
          or coalesce((u.permissions->>'pos.override')::boolean, false)) then
    return jsonb_build_object('ok', false, 'error', 'no_perm', 'message', 'المستخدم ده مش معاه صلاحية الموافقة');
  end if;
  return jsonb_build_object('ok', true, 'user_id', u.id, 'name', u.full_name);
end $$;

create or replace function public.api_shift_current() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into s from public.shifts
   where store_id = v_store and user_id = public.current_user_id() and status = 'open'
   order by opened_at desc limit 1;
  if not found then return jsonb_build_object('ok', true, 'shift', null); end if;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s));
end $$;

create or replace function public.api_shift_open(p_opening_float numeric, p_warehouse_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_wh uuid := coalesce(p_warehouse_id, public.current_warehouse());
  s public.shifts; v_id uuid;
begin
  if v_store is null or not public.can_write_sales() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select * into s from public.shifts
   where store_id = v_store and user_id = public.current_user_id() and status = 'open' limit 1;
  if found then return jsonb_build_object('ok', true, 'shift', to_jsonb(s), 'already', true); end if;
  insert into public.shifts(store_id, warehouse_id, user_id, opening_float, status, period_id)
  values (v_store, v_wh, public.current_user_id(), coalesce(p_opening_float,0), 'open', public.open_period(v_store))
  returning id into v_id;
  if coalesce(p_opening_float,0) > 0 then
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, shift_id)
    values (v_store, 'cash', 'in', p_opening_float, 'shifts', v_id, public.open_period(v_store), public.current_user_id(), 'عهدة افتتاحية', v_id);
  end if;
  select * into s from public.shifts where id = v_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s));
end $$;

create or replace function public.api_shift_summary(p_shift_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_sales numeric := 0; v_returns numeric := 0; v_cash_in numeric := 0; v_cash_out numeric := 0;
  v_count int := 0; v_credit numeric := 0;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select coalesce(sum(total),0), count(*) into v_sales, v_count
    from public.sales where shift_id = s.id and status = 'posted';
  select coalesce(sum(total),0) into v_returns from public.returns
    where store_id = v_store and kind = 'sale' and status <> 'void'
      and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at);
  select coalesce(sum(total),0) into v_credit from public.sales
    where shift_id = s.id and status = 'posted' and due > 0;
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_cash_in, v_cash_out
    from public.cash_movements where shift_id = s.id and account = 'cash';
  return jsonb_build_object('ok', true,
    'shift', to_jsonb(s),
    'sales_total', v_sales, 'sales_count', v_count, 'returns_total', v_returns,
    'credit_total', v_credit,
    'cash_in', v_cash_in, 'cash_out', v_cash_out,
    'expected_cash', round(s.opening_float + v_cash_in - v_cash_out, 2));
end $$;

create or replace function public.api_shift_close(p_shift_id uuid, p_counted_cash numeric, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_in numeric := 0; v_out numeric := 0; v_expected numeric;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if s.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'closed', 'message', 'الوردية مقفولة بالفعل'); end if;
  if not (s.user_id = public.current_user_id() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_in, v_out from public.cash_movements where shift_id = s.id and account = 'cash';
  v_expected := round(s.opening_float + v_in - v_out, 2);
  update public.shifts set status='closed', closed_at=now(), expected_cash=v_expected,
    counted_cash=p_counted_cash, difference=round(p_counted_cash - v_expected,2),
    notes=p_notes, closed_by=public.current_user_id()
   where id = s.id;
  select * into s from public.shifts where id = p_shift_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s),
    'expected_cash', v_expected, 'counted_cash', p_counted_cash,
    'difference', round(p_counted_cash - v_expected, 2));
end $$;

create or replace function public.api_hold_save(p_label text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null or not public.can_write_sales() then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  insert into public.holds(store_id, warehouse_id, user_id, label, payload)
  values (v_store, public.current_warehouse(), public.current_user_id(), p_label, p_payload)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_hold_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from public.holds where id = p_id and store_id = public.current_store()
    and (user_id = public.current_user_id() or public.can_manage());
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_price_check(p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); i public.items; b public.item_barcodes; v_unit_name text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into b from public.item_barcodes where store_id = v_store and barcode = p_code limit 1;
  if found then
    select * into i from public.items where id = b.item_id;
    select name into v_unit_name from public.units where id = b.unit_id;
  else
    select * into i from public.items where store_id = v_store and (code = p_code or name = p_code) limit 1;
  end if;
  if i.id is null then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'الصنف مش موجود'); end if;
  return jsonb_build_object('ok', true, 'item', jsonb_build_object(
    'id', i.id, 'name', i.name, 'code', i.code, 'sale_price', i.sale_price,
    'unit_name', v_unit_name,
    'stock', coalesce((select sum(qty) from public.item_stock where item_id = i.id and store_id = v_store), 0)));
end $$;

create or replace function public.api_sale_receipt(p_sale_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.sales;
begin
  select * into s from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'sale', to_jsonb(s),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'name', i.name, 'qty', si.qty, 'unit_price', si.unit_price, 'discount', si.discount,
        'total', si.total, 'unit', (select name from public.units where id = si.unit_id)))
      from public.sale_items si join public.items i on i.id = si.item_id where si.sale_id = s.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(sp)) from public.sale_payments sp where sp.sale_id = s.id), '[]'::jsonb));
end $$;

create or replace function public.api_void_sale_line(p_sale_id uuid, p_item_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.sales; si public.sale_items;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.has_perm('docs.edit') or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بتعديل المستندات');
  end if;
  select * into s from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if s.status = 'void' then return jsonb_build_object('ok', false, 'error', 'voided', 'message', 'الفاتورة ملغية'); end if;
  select * into si from public.sale_items where id = p_item_id and sale_id = s.id;
  if not found then return jsonb_build_object('ok', false, 'error', 'line_not_found'); end if;

  insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, user_id, note)
  values (v_store, s.warehouse_id, si.item_id, si.unit_id, si.base_qty, si.cost_price, 'return_in', 'sale_void_line', s.id, public.current_user_id(), coalesce(p_reason,'إلغاء بند'));
  insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
  values (v_store, s.warehouse_id, si.item_id, si.base_qty, si.cost_price)
  on conflict (store_id, warehouse_id, item_id) do update set qty = public.item_stock.qty + si.base_qty, updated_at = now();

  delete from public.sale_items where id = si.id;

  update public.sales s2 set
    subtotal = coalesce((select sum(total) from public.sale_items where sale_id = s2.id), 0),
    total = round(coalesce((select sum(total) from public.sale_items where sale_id = s2.id), 0) - s2.discount + s2.tax, 2),
    paid = case when s2.payment_method = 'credit' then s2.paid
                else round(coalesce((select sum(total) from public.sale_items where sale_id = s2.id), 0) - s2.discount + s2.tax, 2) end
   where s2.id = s.id;
  update public.sales s2 set due = round(s2.total - s2.paid, 2) where s2.id = s.id;

  if not exists (select 1 from public.sale_items where sale_id = s.id) then
    update public.sales set status = 'void', void_reason = coalesce(p_reason,'كل البنود اتلغت'), voided_at = now() where id = s.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;
