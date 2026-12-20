-- 31: تحويل مخزن→مخزن، تحويل خزينة→خزينة، تسويات مخزون (تالف/زيادة/نقص)
create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  transfer_no text,
  kind text not null default 'warehouse',     -- warehouse | cash
  from_warehouse_id uuid references public.warehouses(id),
  to_warehouse_id uuid references public.warehouses(id),
  from_account_id uuid references public.accounts(id),
  to_account_id uuid references public.accounts(id),
  amount numeric not null default 0,
  status text not null default 'draft',       -- draft | posted | cancelled
  received_by text,
  notes text,
  user_id uuid references public.app_users(id),
  posted_at timestamptz,
  period_id uuid,
  created_at timestamptz not null default now()
);
create table if not exists public.transfer_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  transfer_id uuid not null references public.transfers(id) on delete cascade,
  item_id uuid not null references public.items(id),
  unit_id uuid references public.units(id),
  qty numeric not null default 0,
  factor numeric not null default 1,
  unit_cost numeric not null default 0
);

alter table public.transfers enable row level security;
alter table public.transfer_items enable row level security;
drop policy if exists transfers_read on public.transfers;
create policy transfers_read on public.transfers for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists transfers_write on public.transfers;
create policy transfers_write on public.transfers for all using (
  public.is_super() or (store_id = public.current_store() and public.can_write_stock()));
drop policy if exists transfer_items_read on public.transfer_items;
create policy transfer_items_read on public.transfer_items for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists transfer_items_write on public.transfer_items;
create policy transfer_items_write on public.transfer_items for all using (
  public.is_super() or (store_id = public.current_store() and public.can_write_stock()));

create or replace function public.api_transfer_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_kind text := coalesce(p->>'kind','warehouse');
  v_no text; v_items jsonb := coalesce(p->'items','[]'::jsonb); v_it jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if v_kind = 'warehouse' then
    if nullif(p->>'from_warehouse_id','') is null or nullif(p->>'to_warehouse_id','') is null then
      return jsonb_build_object('ok', false, 'error', 'no_wh', 'message', 'اختر المخزن المرسل والمستقبل');
    end if;
    if (p->>'from_warehouse_id') = (p->>'to_warehouse_id') then
      return jsonb_build_object('ok', false, 'error', 'same_wh', 'message', 'المخزن المرسل والمستقبل نفس المخزن');
    end if;
    if jsonb_array_length(v_items) = 0 then
      return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'مفيش أصناف');
    end if;
  else
    if coalesce((p->>'amount')::numeric, 0) <= 0 then
      return jsonb_build_object('ok', false, 'error', 'no_amount', 'message', 'اكتب مبلغ التحويل');
    end if;
  end if;
  if exists (select 1 from public.transfers where id = v_id) then
    if (select status from public.transfers where id = v_id) <> 'draft' then
      return jsonb_build_object('ok', false, 'error', 'posted', 'message', 'التحويل مرحّل بالفعل');
    end if;
    delete from public.transfer_items where transfer_id = v_id;
    update public.transfers set kind = v_kind,
      from_warehouse_id = nullif(p->>'from_warehouse_id','')::uuid,
      to_warehouse_id = nullif(p->>'to_warehouse_id','')::uuid,
      from_account_id = nullif(p->>'from_account_id','')::uuid,
      to_account_id = nullif(p->>'to_account_id','')::uuid,
      amount = coalesce((p->>'amount')::numeric, 0),
      received_by = p->>'received_by', notes = p->>'notes'
     where id = v_id;
  else
    v_no := (case when v_kind = 'cash' then 'CT-' else 'TR-' end) || lpad(public.next_number(v_store, case when v_kind='cash' then 'cash_transfer' else 'transfer' end)::text, 5, '0');
    insert into public.transfers(id, store_id, transfer_no, kind, from_warehouse_id, to_warehouse_id,
      from_account_id, to_account_id, amount, received_by, notes, user_id)
    values (v_id, v_store, v_no, v_kind, nullif(p->>'from_warehouse_id','')::uuid, nullif(p->>'to_warehouse_id','')::uuid,
      nullif(p->>'from_account_id','')::uuid, nullif(p->>'to_account_id','')::uuid,
      coalesce((p->>'amount')::numeric, 0), p->>'received_by', p->>'notes', public.current_user_id());
  end if;
  for v_it in select value from jsonb_array_elements(v_items) loop
    insert into public.transfer_items(store_id, transfer_id, item_id, unit_id, qty, factor)
    values (v_store, v_id, (v_it->>'item_id')::uuid, nullif(v_it->>'unit_id','')::uuid,
            coalesce((v_it->>'qty')::numeric,0), coalesce((v_it->>'factor')::numeric,1));
  end loop;
  select transfer_no into v_no from public.transfers where id = v_id;
  return jsonb_build_object('ok', true, 'transfer_id', v_id, 'transfer_no', v_no);
end $$;

create or replace function public.api_transfer_post(p_id uuid, p_received_by text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store(); t public.transfers; it record;
  v_cost numeric; v_period uuid; v_avail numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select * into t from public.transfers where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if t.status <> 'draft' then return jsonb_build_object('ok', false, 'error', 'posted', 'message', 'التحويل مرحّل بالفعل'); end if;
  v_period := public.open_period(v_store);

  if t.kind = 'warehouse' then
    for it in select * from public.transfer_items where transfer_id = t.id loop
      select coalesce(avg_cost, 0) into v_cost from public.item_stock
        where store_id = v_store and warehouse_id = t.from_warehouse_id and item_id = it.item_id;
      select coalesce(qty, 0) into v_avail from public.item_stock
        where store_id = v_store and warehouse_id = t.from_warehouse_id and item_id = it.item_id;
      if coalesce(v_avail,0) < it.qty * it.factor then
        return jsonb_build_object('ok', false, 'error', 'insufficient_stock', 'message',
          'الرصيد مش كافي في المخزن المرسل للصنف: ' || (select name from public.items where id = it.item_id));
      end if;
      update public.transfer_items set unit_cost = coalesce(v_cost,0) where id = it.id;

      insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id, note)
      values (v_store, t.from_warehouse_id, it.item_id, it.unit_id, -(it.qty*it.factor), coalesce(v_cost,0), 'transfer_out', 'transfers', t.id, v_period, public.current_user_id(), 'تحويل صادر ' || coalesce(t.transfer_no,''));
      insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id, note)
      values (v_store, t.to_warehouse_id, it.item_id, it.unit_id, (it.qty*it.factor), coalesce(v_cost,0), 'transfer_in', 'transfers', t.id, v_period, public.current_user_id(), 'تحويل وارد ' || coalesce(t.transfer_no,''));

      insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
      values (v_store, t.from_warehouse_id, it.item_id, -(it.qty*it.factor), coalesce(v_cost,0))
      on conflict (store_id, warehouse_id, item_id) do update set qty = public.item_stock.qty - (it.qty*it.factor), updated_at = now();

      insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
      values (v_store, t.to_warehouse_id, it.item_id, (it.qty*it.factor), coalesce(v_cost,0))
      on conflict (store_id, warehouse_id, item_id) do update set qty = public.item_stock.qty + (it.qty*it.factor), updated_at = now();
    end loop;
  else
    insert into public.cash_movements(store_id, account, account_id, kind, amount, ref_table, ref_id, period_id, user_id, note)
    values (v_store, 'cash', t.from_account_id, 'out', t.amount, 'transfers', t.id, v_period, public.current_user_id(),
      'تحويل صادر ' || coalesce(t.transfer_no,''));
    insert into public.cash_movements(store_id, account, account_id, kind, amount, ref_table, ref_id, period_id, user_id, note)
    values (v_store, 'cash', t.to_account_id, 'in', t.amount, 'transfers', t.id, v_period, public.current_user_id(),
      'تحويل وارد ' || coalesce(t.transfer_no,''));
  end if;

  update public.transfers set status = 'posted', posted_at = now(), period_id = v_period,
    received_by = coalesce(nullif(p_received_by,''), received_by)
   where id = t.id;
  return jsonb_build_object('ok', true, 'transfer_no', t.transfer_no, 'status', 'posted');
end $$;

create or replace function public.api_transfer_cancel(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  update public.transfers set status = 'cancelled'
   where id = p_id and store_id = public.current_store() and status = 'draft';
  return jsonb_build_object('ok', true);
end $$;

-- تسويات المخزون: تالف / زيادة / نقص
create or replace function public.api_stock_adjust(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_wh uuid := nullif(p->>'warehouse_id','')::uuid;
  v_kind text := coalesce(p->>'kind','damage');
  v_reason text := nullif(p->>'reason','');
  v_items jsonb := coalesce(p->'items','[]'::jsonb);
  v_it jsonb; v_sign numeric; v_cost numeric; v_period uuid; v_adj uuid := gen_random_uuid();
  v_avail numeric; v_count int := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.has_perm('stocktake.do') then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بتسويات المخزون');
  end if;
  if v_wh is null then v_wh := public.current_warehouse(); end if;
  if v_wh is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse', 'message', 'اختر المخزن'); end if;
  if v_reason is null then return jsonb_build_object('ok', false, 'error', 'no_reason', 'message', 'اكتب سبب التسوية'); end if;
  if v_kind not in ('damage','shortage','surplus') then
    return jsonb_build_object('ok', false, 'error', 'bad_kind', 'message', 'نوع التسوية غلط');
  end if;
  v_sign := case when v_kind = 'surplus' then 1 else -1 end;
  v_period := public.open_period(v_store);
  for v_it in select value from jsonb_array_elements(v_items) loop
    if coalesce((v_it->>'qty')::numeric,0) <= 0 then continue; end if;
    select coalesce(avg_cost,0) into v_cost from public.item_stock
      where store_id = v_store and warehouse_id = v_wh and item_id = (v_it->>'item_id')::uuid;
    v_cost := coalesce(v_cost, (select purchase_price from public.items where id = (v_it->>'item_id')::uuid), 0);
    if v_sign < 0 then
      select coalesce(qty,0) into v_avail from public.item_stock
        where store_id = v_store and warehouse_id = v_wh and item_id = (v_it->>'item_id')::uuid;
      if coalesce(v_avail,0) < (v_it->>'qty')::numeric then
        return jsonb_build_object('ok', false, 'error', 'insufficient_stock', 'message',
          'الرصيد مش كافي للصنف: ' || (select name from public.items where id = (v_it->>'item_id')::uuid));
      end if;
    end if;
    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id, note)
    values (v_store, v_wh, (v_it->>'item_id')::uuid, nullif(v_it->>'unit_id','')::uuid,
            v_sign * (v_it->>'qty')::numeric, v_cost,
            case v_kind when 'damage' then 'damage' when 'surplus' then 'adjust_in' else 'adjust_out' end,
            'stock_adjustments', v_adj, v_period, public.current_user_id(),
            case v_kind when 'damage' then 'تالف: ' when 'surplus' then 'زيادة: ' else 'نقص: ' end || v_reason);
    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    values (v_store, v_wh, (v_it->>'item_id')::uuid, v_sign * (v_it->>'qty')::numeric, v_cost)
    on conflict (store_id, warehouse_id, item_id) do update
      set qty = public.item_stock.qty + (v_sign * (v_it->>'qty')::numeric), updated_at = now();
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'مفيش كميات'); end if;
  return jsonb_build_object('ok', true, 'adjustment_id', v_adj, 'lines', v_count);
end $$;

grant execute on function public.api_transfer_save, public.api_transfer_post, public.api_transfer_cancel, public.api_stock_adjust to authenticated;
