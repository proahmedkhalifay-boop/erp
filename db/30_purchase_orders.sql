-- 30: أوامر الشراء → استلام → فاتورة مورد + تالف وقت الاستلام + أسعار الموردين
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  po_no text,
  supplier_id uuid references public.suppliers(id),
  warehouse_id uuid references public.warehouses(id),
  order_date date not null default current_date,
  expected_date date,
  status text not null default 'draft',   -- draft | confirmed | partial | received | cancelled
  total numeric not null default 0,
  notes text,
  user_id uuid references public.app_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  item_id uuid not null references public.items(id),
  unit_id uuid references public.units(id),
  qty numeric not null default 0,
  factor numeric not null default 1,
  unit_price numeric not null default 0,
  received_qty numeric not null default 0,
  damaged_qty numeric not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.supplier_item_prices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  last_price numeric not null default 0,
  last_date date,
  updated_at timestamptz not null default now(),
  unique (supplier_id, item_id)
);

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.supplier_item_prices enable row level security;

drop policy if exists po_read on public.purchase_orders;
create policy po_read on public.purchase_orders for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists po_write on public.purchase_orders;
create policy po_write on public.purchase_orders for all using (
  public.is_super() or (store_id = public.current_store() and public.has_perm('purchases.create')));

drop policy if exists poi_read on public.purchase_order_items;
create policy poi_read on public.purchase_order_items for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists poi_write on public.purchase_order_items;
create policy poi_write on public.purchase_order_items for all using (
  public.is_super() or (store_id = public.current_store() and public.has_perm('purchases.create')));

drop policy if exists sip_read on public.supplier_item_prices;
create policy sip_read on public.supplier_item_prices for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists sip_write on public.supplier_item_prices;
create policy sip_write on public.supplier_item_prices for all using (
  public.is_super() or (store_id = public.current_store() and (public.has_perm('purchases.create') or public.can_manage())));

create or replace function public.api_po_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_items jsonb := coalesce(p->'items','[]'::jsonb);
  v_it jsonb; v_total numeric := 0; v_no text; v_status text := coalesce(p->>'status','draft');
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.has_perm('purchases.create') then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بالمشتريات');
  end if;
  if jsonb_array_length(v_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'أمر الشراء فاضي');
  end if;
  if exists (select 1 from public.purchase_orders where id = v_id) then
    delete from public.purchase_order_items where po_id = v_id;
    update public.purchase_orders set supplier_id = nullif(p->>'supplier_id','')::uuid,
      warehouse_id = nullif(p->>'warehouse_id','')::uuid,
      order_date = coalesce((p->>'order_date')::date, order_date),
      expected_date = nullif(p->>'expected_date','')::date,
      status = v_status, notes = p->>'notes', updated_at = now()
     where id = v_id;
  else
    v_no := 'PO-' || lpad(public.next_number(v_store, 'po')::text, 5, '0');
    insert into public.purchase_orders(id, store_id, po_no, supplier_id, warehouse_id, order_date, expected_date, status, notes, user_id)
    values (v_id, v_store, v_no, nullif(p->>'supplier_id','')::uuid, nullif(p->>'warehouse_id','')::uuid,
            coalesce((p->>'order_date')::date, current_date), nullif(p->>'expected_date','')::date, v_status, p->>'notes',
            public.current_user_id());
  end if;
  for v_it in select value from jsonb_array_elements(v_items) loop
    insert into public.purchase_order_items(store_id, po_id, item_id, unit_id, qty, factor, unit_price)
    values (v_store, v_id, (v_it->>'item_id')::uuid, nullif(v_it->>'unit_id','')::uuid,
            coalesce((v_it->>'qty')::numeric,0), coalesce((v_it->>'factor')::numeric,1),
            coalesce((v_it->>'unit_price')::numeric,0));
    v_total := v_total + round(coalesce((v_it->>'qty')::numeric,0) * coalesce((v_it->>'unit_price')::numeric,0), 2);
  end loop;
  update public.purchase_orders set total = v_total where id = v_id;
  select po_no into v_no from public.purchase_orders where id = v_id;
  return jsonb_build_object('ok', true, 'po_id', v_id, 'po_no', v_no, 'total', v_total);
end $$;

-- استلام: بيعمل فاتورة مورد بالكميات السليمة، ويسجل التالف، ويحدّث أسعار المورد
create or replace function public.api_po_receive(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_po public.purchase_orders;
  v_wh uuid;
  v_lines jsonb := coalesce(p->'items','[]'::jsonb);
  v_line jsonb; v_poi public.purchase_order_items;
  v_payload_items jsonb := '[]'::jsonb;
  v_good numeric; v_damaged numeric; v_total numeric := 0;
  v_res jsonb; v_inv uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.has_perm('purchases.create') then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بالمشتريات');
  end if;
  select * into v_po from public.purchase_orders where id = (p->>'po_id')::uuid and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'أمر الشراء مش موجود'); end if;
  if v_po.status in ('received','cancelled') then
    return jsonb_build_object('ok', false, 'error', 'closed', 'message', 'أمر الشراء مقفول');
  end if;
  v_wh := coalesce(nullif(p->>'warehouse_id','')::uuid, v_po.warehouse_id, public.current_warehouse());
  if v_wh is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse', 'message', 'اختر المخزن'); end if;

  for v_line in select value from jsonb_array_elements(v_lines) loop
    select * into v_poi from public.purchase_order_items
     where id = (v_line->>'po_item_id')::uuid and po_id = v_po.id;
    if not found then continue; end if;
    v_good := coalesce((v_line->>'received_qty')::numeric, 0);
    v_damaged := coalesce((v_line->>'damaged_qty')::numeric, 0);
    if v_good > 0 then
      v_payload_items := v_payload_items || jsonb_build_object(
        'item_id', v_poi.item_id, 'unit_id', v_poi.unit_id, 'qty', v_good,
        'factor', coalesce(v_poi.factor, 1), 'unit_price', coalesce(v_poi.unit_price, 0),
        'batch_no', v_line->>'batch_no', 'expiry_date', v_line->>'expiry_date');
      v_total := v_total + round(v_good * coalesce(v_poi.unit_price,0), 2);
      update public.purchase_order_items
         set received_qty = received_qty + v_good, damaged_qty = damaged_qty + v_damaged
       where id = v_poi.id;
      insert into public.supplier_item_prices(store_id, supplier_id, item_id, last_price, last_date, updated_at)
      values (v_store, v_po.supplier_id, v_poi.item_id, coalesce(v_poi.unit_price,0), current_date, now())
      on conflict (supplier_id, item_id) do update
        set last_price = excluded.last_price, last_date = excluded.last_date, updated_at = now();
    elsif v_damaged > 0 then
      update public.purchase_order_items set damaged_qty = damaged_qty + v_damaged where id = v_poi.id;
    end if;
  end loop;

  if jsonb_array_length(v_payload_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'مفيش كميات مستلمة');
  end if;

  v_res := public.api_post_purchase(jsonb_build_object(
    'warehouse_id', v_wh,
    'supplier_id', v_po.supplier_id,
    'purchase_date', coalesce(nullif(p->>'purchase_date','')::date, current_date),
    'items', v_payload_items,
    'notes', 'استلام أمر شراء ' || coalesce(v_po.po_no,''),
    'paid', coalesce((p->>'paid')::numeric, 0),
    'po_id', v_po.id));
  if not coalesce((v_res->>'ok')::boolean, false) then
    return v_res;
  end if;
  v_inv := (v_res->>'purchase_id')::uuid;

  -- حالة الأمر
  if exists (select 1 from public.purchase_order_items where po_id = v_po.id and (received_qty + damaged_qty) < qty) then
    update public.purchase_orders set status = 'partial', updated_at = now() where id = v_po.id;
  else
    update public.purchase_orders set status = 'received', updated_at = now() where id = v_po.id;
  end if;

  return jsonb_build_object('ok', true, 'purchase_id', v_inv, 'invoice_no', v_res->>'invoice_no',
    'total', v_res->>'total', 'status', (select status from public.purchase_orders where id = v_po.id));
end $$;

create or replace function public.api_po_cancel(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.has_perm('purchases.create') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  update public.purchase_orders set status = 'cancelled', updated_at = now()
   where id = p_id and store_id = v_store and status in ('draft','confirmed','partial');
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.api_po_save, public.api_po_receive, public.api_po_cancel to authenticated;
