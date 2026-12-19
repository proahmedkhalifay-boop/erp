-- 06 المبيعات والمشتريات: عدادات، ترحيل بيع، ترحيل شراء (متوسط مرجح)
create table if not exists public.counters (
  store_id uuid not null references public.stores(id) on delete cascade,
  key text not null,
  value int not null default 0,
  primary key (store_id, key)
);

create or replace function public.next_number(p_store uuid, p_key text) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.counters(store_id, key, value) values (p_store, p_key, 1)
  on conflict (store_id, key) do update set value = public.counters.value + 1
  returning value into v;
  return v;
end $$;

create or replace function public.open_period(p_store uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.periods where store_id = p_store and status = 'open' limit 1
$$;

-- ============ ترحيل فاتورة بيع ============
create or replace function public.api_post_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_wh uuid := (p->>'warehouse_id')::uuid;
  v_period uuid;
  v_inv text;
  v_items jsonb := coalesce(p->'items','[]'::jsonb);
  v_it jsonb;
  v_item public.items;
  v_qty numeric; v_factor numeric; v_base numeric; v_price numeric; v_disc numeric;
  v_sub numeric := 0; v_tax numeric := 0; v_total numeric := 0; v_disc_total numeric := 0;
  v_line_total numeric; v_cost numeric; v_paid numeric; v_due numeric;
  v_method text := coalesce(p->>'payment_method','cash');
  v_exists uuid;
  v_count int := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بالبيع'); end if;
  if v_wh is null then v_wh := public.current_warehouse(); end if;
  if v_wh is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse', 'message', 'اختر المخزن الأول'); end if;
  select id into v_exists from public.sales where id = v_id;
  if v_exists is not null then
    return jsonb_build_object('ok', true, 'sale_id', v_id, 'duplicate', true);
  end if;
  if jsonb_array_length(v_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'الفاتورة فاضية');
  end if;

  v_period := public.open_period(v_store);
  v_inv := coalesce((select invoice_prefix from public.store_settings where store_id = v_store), 'INV')
           || '-' || lpad(public.next_number(v_store, 'sale')::text, 5, '0');

  insert into public.sales(id, store_id, warehouse_id, customer_id, invoice_no, period_id, subtotal, discount, tax, total, paid, due, payment_method, status, user_id, notes)
  values (v_id, v_store, v_wh, nullif(p->>'customer_id','')::uuid, v_inv, v_period, 0, 0, 0, 0, 0, 0, v_method, 'posted', public.current_user_id(), p->>'notes')
  ;

  for v_it in select * from jsonb_array_elements(v_items) loop
    select * into v_item from public.items where id = (v_it->>'item_id')::uuid and store_id = v_store;
    if not found then continue; end if;
    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    v_factor := coalesce((v_it->>'factor')::numeric, 1);
    v_base := v_qty * v_factor;
    v_price := coalesce((v_it->>'unit_price')::numeric, v_item.sale_price);
    v_disc := coalesce((v_it->>'discount')::numeric, 0);
    v_line_total := round(v_qty * v_price - v_disc, 2);
    select coalesce(avg_cost, 0) into v_cost from public.item_stock
      where store_id = v_store and warehouse_id = v_wh and item_id = v_item.id;
    v_cost := coalesce(v_cost, 0);

    insert into public.sale_items(store_id, sale_id, item_id, unit_id, qty, factor, base_qty, unit_price, cost_price, discount, tax, total, barcode_used)
    values (v_store, v_id, v_item.id, nullif(v_it->>'unit_id','')::uuid, v_qty, v_factor, v_base, v_price, v_cost, v_disc, 0, v_line_total, v_it->>'barcode');

    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
    values (v_store, v_wh, v_item.id, nullif(v_it->>'unit_id','')::uuid, -v_base, v_cost, 'sale', 'sales', v_id, v_period, public.current_user_id());

    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    values (v_store, v_wh, v_item.id, -v_base, v_cost)
    on conflict (store_id, warehouse_id, item_id) do update
      set qty = public.item_stock.qty - v_base, updated_at = now();

    v_sub := v_sub + v_line_total;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    delete from public.sales where id = v_id;
    return jsonb_build_object('ok', false, 'error', 'no_items', 'message', 'مفيش أصناف صحيحة');
  end if;

  v_disc_total := coalesce((p->>'discount')::numeric, 0);
  v_total := round(v_sub - v_disc_total + v_tax, 2);
  if v_method = 'credit' then
    v_paid := coalesce((p->>'paid')::numeric, 0);
  else
    v_paid := v_total;
  end if;
  v_due := round(v_total - v_paid, 2);

  update public.sales set subtotal = v_sub, discount = v_disc_total, tax = v_tax,
    total = v_total, paid = v_paid, due = v_due where id = v_id;

  if v_paid > 0 then
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note)
    values (v_store, case when v_method = 'card' then 'bank' else 'cash' end, 'in', v_paid, 'sales', v_id, v_period,
            public.current_user_id(), 'تحصيل فاتورة ' || v_inv);
  end if;

  return jsonb_build_object('ok', true, 'sale_id', v_id, 'invoice_no', v_inv,
    'subtotal', v_sub, 'discount', v_disc_total, 'total', v_total, 'paid', v_paid, 'due', v_due);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'exception', 'message', SQLERRM);
end $$;

-- ============ إلغاء فاتورة بيع (يرجّع المخزون) ============
create or replace function public.api_void_sale(p_sale_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_s public.sales; v_si record;
begin
  if v_store is null or not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select * into v_s from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_s.status = 'void' then return jsonb_build_object('ok', true, 'already', true); end if;
  for v_si in select * from public.sale_items where sale_id = p_sale_id loop
    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, user_id, note)
    values (v_store, v_s.warehouse_id, v_si.item_id, v_si.unit_id, v_si.base_qty, v_si.cost_price, 'return_in', 'sales_void', p_sale_id, public.current_user_id(), 'إلغاء فاتورة');
    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    values (v_store, v_s.warehouse_id, v_si.item_id, v_si.base_qty, v_si.cost_price)
    on conflict (store_id, warehouse_id, item_id) do update set qty = public.item_stock.qty + v_si.base_qty, updated_at = now();
  end loop;
  update public.sales set status = 'void' where id = p_sale_id;
  insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, user_id, note)
  values (v_store, case when v_s.payment_method = 'card' then 'bank' else 'cash' end, 'out', v_s.paid, 'sales', p_sale_id, public.current_user_id(), 'إلغاء فاتورة ' || coalesce(v_s.invoice_no,''));
  return jsonb_build_object('ok', true);
end $$;

-- ============ ترحيل فاتورة شراء (متوسط مرجح) ============
create or replace function public.api_post_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_wh uuid := (p->>'warehouse_id')::uuid;
  v_period uuid; v_inv text; v_items jsonb := coalesce(p->'items','[]'::jsonb);
  v_it jsonb; v_item public.items; v_qty numeric; v_factor numeric; v_base numeric; v_price numeric;
  v_sub numeric := 0; v_total numeric; v_paid numeric; v_due numeric; v_disc numeric;
  v_old_qty numeric; v_old_avg numeric; v_new_avg numeric; v_count int := 0; v_exists uuid;
  v_sup uuid := nullif(p->>'supplier_id','')::uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بالمشتريات'); end if;
  if v_wh is null then v_wh := public.current_warehouse(); end if;
  if v_wh is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse'); end if;
  select id into v_exists from public.purchases where id = v_id;
  if v_exists is not null then return jsonb_build_object('ok', true, 'purchase_id', v_id, 'duplicate', true); end if;
  if jsonb_array_length(v_items) = 0 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;

  v_period := public.open_period(v_store);
  v_inv := 'PUR-' || lpad(public.next_number(v_store, 'purchase')::text, 5, '0');

  insert into public.purchases(id, store_id, warehouse_id, supplier_id, invoice_no, supplier_invoice_no, period_id,
      subtotal, discount, tax, total, paid, due, status, user_id, notes)
  values (v_id, v_store, v_wh, v_sup, v_inv, p->>'supplier_invoice_no', v_period, 0, 0, 0, 0, 0, 0, 'posted',
      public.current_user_id(), p->>'notes');

  for v_it in select * from jsonb_array_elements(v_items) loop
    select * into v_item from public.items where id = (v_it->>'item_id')::uuid and store_id = v_store;
    if not found then continue; end if;
    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    v_factor := coalesce((v_it->>'factor')::numeric, 1);
    v_base := v_qty * v_factor;
    v_price := coalesce((v_it->>'unit_price')::numeric, 0);

    insert into public.purchase_items(store_id, purchase_id, item_id, unit_id, qty, factor, base_qty, unit_price, total)
    values (v_store, v_id, v_item.id, nullif(v_it->>'unit_id','')::uuid, v_qty, v_factor, v_base, v_price, round(v_qty*v_price,2));

    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    values (v_store, v_wh, v_item.id, 0, 0)
    on conflict (store_id, warehouse_id, item_id) do nothing;

    select qty, avg_cost into v_old_qty, v_old_avg from public.item_stock
      where store_id = v_store and warehouse_id = v_wh and item_id = v_item.id for update;
    if v_old_qty + v_base > 0 then
      v_new_avg := round(((greatest(v_old_qty,0) * v_old_avg) + (v_base * v_price)) / (greatest(v_old_qty,0) + v_base), 4);
    else
      v_new_avg := v_price;
    end if;

    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
    values (v_store, v_wh, v_item.id, nullif(v_it->>'unit_id','')::uuid, v_base, v_price, 'purchase', 'purchases', v_id, v_period, public.current_user_id());

    update public.item_stock set qty = qty + v_base, avg_cost = v_new_avg, updated_at = now()
      where store_id = v_store and warehouse_id = v_wh and item_id = v_item.id;

    v_sub := v_sub + round(v_qty*v_price, 2);
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    delete from public.purchases where id = v_id;
    return jsonb_build_object('ok', false, 'error', 'no_items');
  end if;

  v_disc := coalesce((p->>'discount')::numeric, 0);
  v_total := round(v_sub - v_disc, 2);
  v_paid := coalesce((p->>'paid')::numeric, v_total);
  v_due := round(v_total - v_paid, 2);
  update public.purchases set subtotal = v_sub, discount = v_disc, total = v_total, paid = v_paid, due = v_due where id = v_id;

  if v_paid > 0 then
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note)
    values (v_store, 'cash', 'out', v_paid, 'purchases', v_id, v_period, public.current_user_id(), 'دفع فاتورة ' || v_inv);
  end if;

  return jsonb_build_object('ok', true, 'purchase_id', v_id, 'invoice_no', v_inv, 'total', v_total, 'paid', v_paid, 'due', v_due);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'exception', 'message', SQLERRM);
end $$;

grant execute on function public.api_post_sale, public.api_void_sale, public.api_post_purchase, public.next_number, public.open_period to anon, authenticated;
