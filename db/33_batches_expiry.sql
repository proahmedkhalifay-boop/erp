-- 33: باتشات وتواريخ صلاحية + FEFO + تنبيه قرب الانتهاء
alter table public.items add column if not exists track_expiry boolean default false;
alter table public.store_settings add column if not exists expiry_alert_days int default 30;

create table if not exists public.item_batches (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  batch_no text,
  expiry_date date,
  qty numeric not null default 0,
  unit_cost numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists item_batches_idx on public.item_batches(store_id, item_id, warehouse_id, expiry_date);

alter table public.item_batches enable row level security;
drop policy if exists batches_read on public.item_batches;
create policy batches_read on public.item_batches for select using (
  public.is_super() or (store_id = public.current_store() and public.in_scope_wh(warehouse_id)));
drop policy if exists batches_write on public.item_batches;
create policy batches_write on public.item_batches for all using (
  public.is_super() or (store_id = public.current_store() and public.can_write_stock()));

-- استلام باتش (يستخدم مع الاستلام أو إدخال رصيد افتتاحي لصنف له صلاحية)
create or replace function public.api_batch_add(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_id uuid; v_wh uuid;
begin
  if v_store is null or not public.can_write_stock() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  v_wh := coalesce(nullif(p->>'warehouse_id','')::uuid, public.current_warehouse());
  if v_wh is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse'); end if;
  insert into public.item_batches(store_id, warehouse_id, item_id, batch_no, expiry_date, qty, unit_cost)
  values (v_store, v_wh, (p->>'item_id')::uuid, p->>'batch_no', nullif(p->>'expiry_date','')::date,
          coalesce((p->>'qty')::numeric,0), coalesce((p->>'unit_cost')::numeric,0))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'batch_id', v_id);
end $$;

-- استهلاك FEFO من الباتشات (الأقرب انتهاءً أولاً)
create or replace function public.consume_batches_fefo(p_item uuid, p_wh uuid, p_qty numeric) returns numeric
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); b record; v_left numeric := p_qty; v_take numeric;
begin
  if p_qty is null or p_qty <= 0 then return 0; end if;
  for b in select * from public.item_batches
            where store_id = v_store and item_id = p_item and warehouse_id = p_wh and qty > 0
            order by expiry_date nulls last, created_at
  loop
    exit when v_left <= 0;
    v_take := least(b.qty, v_left);
    update public.item_batches set qty = qty - v_take where id = b.id;
    v_left := v_left - v_take;
  end loop;
  return p_qty - v_left;
end $$;

-- تقرير الباتشات القريبة من الانتهاء / المنتهية
create or replace function public.api_report_expiry(p_days int default 30) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_days int := coalesce(p_days, 30);
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  return jsonb_build_object('ok', true,
    'rows', coalesce((select jsonb_agg(row_to_json(x) order by x.expiry_date)
      from (
        select i.name, w.name as warehouse, b.batch_no, b.expiry_date, b.qty, b.unit_cost,
               round(b.qty * b.unit_cost, 2) as value,
               (b.expiry_date - (now() at time zone 'Africa/Cairo')::date) as days_left
          from public.item_batches b
          join public.items i on i.id = b.item_id
          join public.warehouses w on w.id = b.warehouse_id
         where b.store_id = v_store and b.qty > 0 and b.expiry_date is not null
           and b.expiry_date <= (now() at time zone 'Africa/Cairo')::date + v_days
      ) x), '[]'::jsonb),
    'summary', (select jsonb_build_object(
      'batches', count(*),
      'qty', coalesce(sum(qty),0),
      'value', round(coalesce(sum(qty * unit_cost),0), 2),
      'expired', count(*) filter (where expiry_date < (now() at time zone 'Africa/Cairo')::date))
      from public.item_batches
      where store_id = v_store and qty > 0 and expiry_date is not null
        and expiry_date <= (now() at time zone 'Africa/Cairo')::date + v_days));
end $$;

grant execute on function public.api_batch_add, public.consume_batches_fefo, public.api_report_expiry to authenticated;
