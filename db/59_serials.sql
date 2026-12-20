-- 59: الأرقام التسلسلية (IMEI/سيريال) + الضمان
alter table public.items add column if not exists track_serials boolean not null default false;
alter table public.items add column if not exists warranty_months int not null default 0;

create table if not exists public.item_serials (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete set null,
  serial text not null,
  status text not null default 'in_stock' check (status in ('in_stock','sold','returned','damaged','reserved')),
  cost numeric not null default 0,
  purchase_id uuid references public.purchases(id) on delete set null,
  sale_id uuid references public.sales(id) on delete set null,
  purchase_date date,
  sale_date date,
  warranty_months int not null default 0,
  warranty_end date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists item_serials_uq on public.item_serials(store_id, lower(serial));
create index if not exists item_serials_item_idx on public.item_serials(store_id, item_id, status);
alter table public.item_serials enable row level security;
drop policy if exists serials_read on public.item_serials;
create policy serials_read on public.item_serials for select using (store_id = public.current_store());
drop policy if exists serials_write on public.item_serials;
create policy serials_write on public.item_serials for all using (store_id = public.current_store() and public.can_write_stock())
  with check (store_id = public.current_store() and public.can_write_stock());

-- ============ استلام سيريالات ============
create or replace function public.api_serials_add(p_item uuid, p_warehouse uuid, p_serials text[],
  p_cost numeric default 0, p_warranty_months int default null, p_purchase_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_item public.items; v_s text; v_ok int := 0; v_dup text[] := '{}'::text[];
  v_wm int; v_end date;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح'); end if;
  select * into v_item from public.items where id = p_item and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'bad_item'); end if;
  v_wm := coalesce(p_warranty_months, v_item.warranty_months, 0);
  foreach v_s in array p_serials loop
    v_s := trim(v_s);
    continue when v_s = '';
    begin
      v_end := case when v_wm > 0 then current_date + (v_wm || ' months')::interval else null end;
      insert into public.item_serials(store_id, item_id, warehouse_id, serial, status, cost, purchase_id, purchase_date, warranty_months, warranty_end)
      values (v_store, p_item, p_warehouse, v_s, 'in_stock', coalesce(p_cost,0), p_purchase_id, current_date, v_wm, v_end::date);
      v_ok := v_ok + 1;
    exception when unique_violation then
      v_dup := v_dup || v_s;
    end;
  end loop;
  update public.items set track_serials = true where id = p_item and track_serials = false;
  return jsonb_build_object('ok', true, 'added', v_ok, 'duplicates', to_jsonb(v_dup));
end $$;

-- ============ قائمة/بحث ============
create or replace function public.api_serials_list(p_item uuid default null, p_status text default null, p_q text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_rows jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'serial', s.serial, 'status', s.status,
      'item_id', s.item_id, 'item_name', i.name, 'warehouse_id', s.warehouse_id,
      'cost', s.cost, 'sale_id', s.sale_id, 'purchase_id', s.purchase_id,
      'sale_date', s.sale_date, 'warranty_months', s.warranty_months, 'warranty_end', s.warranty_end,
      'invoice_no', sa.invoice_no, 'note', s.note
    ) order by s.created_at desc), '[]'::jsonb) into v_rows
  from public.item_serials s
  join public.items i on i.id = s.item_id
  left join public.sales sa on sa.id = s.sale_id
  where s.store_id = v_store
    and (p_item is null or s.item_id = p_item)
    and (p_status is null or s.status = p_status)
    and (p_q is null or s.serial ilike '%' || p_q || '%' or i.name ilike '%' || p_q || '%')
  limit 500;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end $$;

create or replace function public.api_serial_search(p_serial text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_row jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_build_object('serial', s.serial, 'status', s.status, 'item_id', s.item_id, 'item_name', i.name,
      'sale_date', s.sale_date, 'invoice_no', sa.invoice_no, 'warranty_end', s.warranty_end,
      'customer', c.name, 'cost', s.cost)
    into v_row
  from public.item_serials s
  join public.items i on i.id = s.item_id
  left join public.sales sa on sa.id = s.sale_id
  left join public.customers c on c.id = sa.customer_id
  where s.store_id = v_store and lower(s.serial) = lower(trim(p_serial))
  limit 1;
  if v_row is null then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'مفيش سيريال بالرقم ده'); end if;
  return jsonb_build_object('ok', true) || v_row;
end $$;

-- ============ بيع: تحقق + وسم السيريالات ============
create or replace function public.api_post_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store();
  v_lines jsonb := '[]'::jsonb;
  v_paid numeric; v_due numeric; v_disc numeric; v_sub numeric; v_cost numeric;
  v_method text := coalesce(p->>'payment_method','cash');
  v_it jsonb; v_serial text; v_item uuid; v_sid uuid; v_bad text[] := '{}'; v_qty numeric;
begin
  -- تحقق مسبق من السيريالات قبل أي ترحيل
  for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    continue when jsonb_array_length(coalesce(v_it->'serials','[]'::jsonb)) = 0;
    v_item := (v_it->>'item_id')::uuid;
    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    if jsonb_array_length(v_it->'serials') <> v_qty then
      return jsonb_build_object('ok', false, 'error', 'serial_count',
        'message', 'عدد السيريالات لازم يساوي الكمية المطلوبة');
    end if;
    for v_serial in select jsonb_array_elements_text(v_it->'serials') loop
      select id into v_sid from public.item_serials
        where store_id = v_store and lower(serial) = lower(trim(v_serial)) and item_id = v_item and status = 'in_stock';
      if v_sid is null then v_bad := v_bad || v_serial; end if;
    end loop;
  end loop;
  if array_length(v_bad, 1) is not null then
    return jsonb_build_object('ok', false, 'error', 'serial_unavailable',
      'message', 'السيريالات دي مش متاحة للبيع: ' || array_to_string(v_bad, ', '));
  end if;

  r := public.api_post_sale_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or coalesce((r->>'duplicate')::boolean,false) then
    return r;
  end if;

  -- وسم السيريالات كمباعة
  for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    continue when jsonb_array_length(coalesce(v_it->'serials','[]'::jsonb)) = 0;
    for v_serial in select jsonb_array_elements_text(v_it->'serials') loop
      update public.item_serials
         set status = 'sold', sale_id = (r->>'sale_id')::uuid, sale_date = current_date, updated_at = now()
       where store_id = v_store and lower(serial) = lower(trim(v_serial))
         and item_id = (v_it->>'item_id')::uuid and status = 'in_stock';
    end loop;
  end loop;

  -- القيد المحاسبي
  v_paid := coalesce((r->>'paid')::numeric,0);
  v_due := coalesce((r->>'due')::numeric,0);
  v_disc := coalesce((r->>'discount')::numeric,0);
  v_sub := coalesce((r->>'subtotal')::numeric,0);
  select coalesce(sum(cost_price*base_qty),0) into v_cost from public.sale_items where sale_id = (r->>'sale_id')::uuid;
  if v_paid > 0 then
    v_lines := v_lines || jsonb_build_object('account', case when v_method='card' then 'bank' else 'cash' end,
      'debit', v_paid, 'memo', 'تحصيل فاتورة');
  end if;
  if v_due > 0 then v_lines := v_lines || jsonb_build_object('account','ar','debit',v_due,'memo','آجل فاتورة'); end if;
  if v_disc > 0 then v_lines := v_lines || jsonb_build_object('account','sales_discount','debit',v_disc,'memo','خصم مسموح به'); end if;
  if v_cost > 0 then
    v_lines := v_lines || jsonb_build_object('account','cogs','debit',v_cost,'memo','تكلفة المبيعات');
    v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_cost,'memo','صرف مخزون');
  end if;
  if v_sub > 0 then v_lines := v_lines || jsonb_build_object('account','sales','credit',v_sub,'memo','مبيعات'); end if;
  perform public.ledger_post(v_store, current_date, 'sale', (r->>'sale_id')::uuid,
    'فاتورة بيع ' || coalesce(r->>'invoice_no',''), v_lines);
  return r;
end $$;
grant execute on function public.api_post_sale(jsonb) to authenticated;
grant execute on function public.api_serials_add(uuid, uuid, text[], numeric, int, uuid) to authenticated;
grant execute on function public.api_serials_list(uuid, text, text) to authenticated;
grant execute on function public.api_serial_search(text) to authenticated;

-- مرتجع بيع: رجّع السيريالات «متاح» تلقائيًا
create or replace function public.trg_return_serials() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'sale' then
    update public.item_serials s
       set status = 'in_stock', sale_id = null, sale_date = null, updated_at = now()
     where s.store_id = new.store_id and s.sale_id = new.sale_id and s.status = 'sold';
  end if;
  return new;
end $$;
drop trigger if exists trg_return_serials on public.returns;
create trigger trg_return_serials after insert on public.returns
for each row execute function public.trg_return_serials();
