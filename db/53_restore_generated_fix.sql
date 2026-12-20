CREATE OR REPLACE FUNCTION public.api_restore_store(p_backup jsonb, p_code text, p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_new_store uuid; v_old uuid; v_new uuid; r jsonb; v_old_store uuid;
  v_tbl text; v_wh uuid;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'الاستعادة للأدمن الأعلى فقط'); end if;
  if p_backup ? 'backup' then p_backup := p_backup->'backup'; end if;
  if p_backup is null or p_backup->'meta' is null then return jsonb_build_object('ok', false, 'error', 'bad_backup'); end if;
  if exists (select 1 from stores where lower(code) = lower(trim(p_code))) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_code', 'message', 'كود المحل مستخدم');
  end if;

  delete from public._restore_map;
  insert into stores(code, name, owner_name, phone, address, status)
  values (trim(p_code), trim(p_name), p_backup->'store'->>'owner_name', p_backup->'store'->>'phone',
          p_backup->'store'->>'address', coalesce(p_backup->'store'->>'status','active'))
  returning id into v_new_store;
  insert into store_settings(store_id) values (v_new_store);

  -- الأصول الأساسية
  for r in select * from jsonb_array_elements(coalesce(p_backup->'warehouses','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('warehouses', (r->>'id')::uuid, v_new);
    insert into warehouses select * from jsonb_populate_record(null::warehouses, r || jsonb_build_object('id', v_new, 'store_id', v_new_store));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'categories','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('categories', (r->>'id')::uuid, v_new);
    insert into categories select * from jsonb_populate_record(null::categories, r || jsonb_build_object('id', v_new, 'store_id', v_new_store));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'units','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('units', (r->>'id')::uuid, v_new);
    insert into units select * from jsonb_populate_record(null::units, r || jsonb_build_object('id', v_new, 'store_id', v_new_store));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'accounts','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('accounts', (r->>'id')::uuid, v_new);
    insert into accounts select * from jsonb_populate_record(null::accounts, r || jsonb_build_object('id', v_new, 'store_id', v_new_store));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'customers','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('customers', (r->>'id')::uuid, v_new);
    insert into customers select * from jsonb_populate_record(null::customers, r || jsonb_build_object('id', v_new, 'store_id', v_new_store));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'suppliers','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('suppliers', (r->>'id')::uuid, v_new);
    insert into suppliers select * from jsonb_populate_record(null::suppliers, r || jsonb_build_object('id', v_new, 'store_id', v_new_store));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'periods','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('periods', (r->>'id')::uuid, v_new);
    insert into periods select * from jsonb_populate_record(null::periods, r || jsonb_build_object('id', v_new, 'store_id', v_new_store));
  end loop;

  -- الأصناف ووحداتها وباركوداتها
  for r in select * from jsonb_array_elements(coalesce(p_backup->'items','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('items', (r->>'id')::uuid, v_new);
    insert into items select * from jsonb_populate_record(null::items, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store,
      'category_id', public._map_id('categories', (r->>'category_id')::uuid),
      'default_warehouse_id', public._map_id('warehouses', (r->>'default_warehouse_id')::uuid),
      'base_unit_id', public._map_id('units', (r->>'base_unit_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'item_units','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('item_units', (r->>'id')::uuid, v_new);
    insert into item_units select * from jsonb_populate_record(null::item_units, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store,
      'item_id', public._map_id('items', (r->>'item_id')::uuid),
      'unit_id', public._map_id('units', (r->>'unit_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'item_barcodes','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into item_barcodes select * from jsonb_populate_record(null::item_barcodes, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store,
      'item_id', public._map_id('items', (r->>'item_id')::uuid),
      'unit_id', public._map_id('units', (r->>'unit_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'item_stock','[]'::jsonb)) loop
    insert into item_stock select * from jsonb_populate_record(null::item_stock, r || jsonb_build_object(
      'store_id', v_new_store,
      'warehouse_id', public._map_id('warehouses', (r->>'warehouse_id')::uuid),
      'item_id', public._map_id('items', (r->>'item_id')::uuid)));
  end loop;

  -- المستندات
  for r in select * from jsonb_array_elements(coalesce(p_backup->'sales','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('sales', (r->>'id')::uuid, v_new);
    insert into sales select * from jsonb_populate_record(null::sales, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store, 'user_id', null,
      'warehouse_id', public._map_id('warehouses', (r->>'warehouse_id')::uuid),
      'customer_id', public._map_id('customers', (r->>'customer_id')::uuid),
      'period_id', public._map_id('periods', (r->>'period_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'sale_items','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('sale_items', (r->>'id')::uuid, v_new);
    insert into sale_items select * from jsonb_populate_record(null::sale_items, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store,
      'sale_id', public._map_id('sales', (r->>'sale_id')::uuid),
      'item_id', public._map_id('items', (r->>'item_id')::uuid),
      'unit_id', public._map_id('units', (r->>'unit_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'purchases','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('purchases', (r->>'id')::uuid, v_new);
    insert into purchases select * from jsonb_populate_record(null::purchases, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store, 'user_id', null,
      'warehouse_id', public._map_id('warehouses', (r->>'warehouse_id')::uuid),
      'supplier_id', public._map_id('suppliers', (r->>'supplier_id')::uuid),
      'period_id', public._map_id('periods', (r->>'period_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'purchase_items','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('purchase_items', (r->>'id')::uuid, v_new);
    insert into purchase_items select * from jsonb_populate_record(null::purchase_items, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store,
      'purchase_id', public._map_id('purchases', (r->>'purchase_id')::uuid),
      'item_id', public._map_id('items', (r->>'item_id')::uuid),
      'unit_id', public._map_id('units', (r->>'unit_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'returns','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('returns', (r->>'id')::uuid, v_new);
    insert into returns select * from jsonb_populate_record(null::returns, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store, 'user_id', null,
      'sale_id', public._map_id('sales', (r->>'sale_id')::uuid),
      'purchase_id', public._map_id('purchases', (r->>'purchase_id')::uuid),
      'warehouse_id', public._map_id('warehouses', (r->>'warehouse_id')::uuid),
      'party_id', case when r->>'kind' = 'sale' then public._map_id('customers', (r->>'party_id')::uuid)
                       else public._map_id('suppliers', (r->>'party_id')::uuid) end));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'return_items','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into return_items select * from jsonb_populate_record(null::return_items, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store,
      'return_id', public._map_id('returns', (r->>'return_id')::uuid),
      'item_id', public._map_id('items', (r->>'item_id')::uuid),
      'unit_id', public._map_id('units', (r->>'unit_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'stock_moves','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('stock_moves', (r->>'id')::uuid, v_new);
    insert into stock_moves select * from jsonb_populate_record(null::stock_moves, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store, 'user_id', null,
      'warehouse_id', public._map_id('warehouses', (r->>'warehouse_id')::uuid),
      'item_id', public._map_id('items', (r->>'item_id')::uuid),
      'unit_id', public._map_id('units', (r->>'unit_id')::uuid),
      'period_id', public._map_id('periods', (r->>'period_id')::uuid),
      'ref_id', public._map_id(coalesce(r->>'ref_table',''), (r->>'ref_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'cash_movements','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into cash_movements select * from jsonb_populate_record(null::cash_movements, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store, 'user_id', null,
      'account_id', public._map_id('accounts', (r->>'account_id')::uuid),
      'period_id', public._map_id('periods', (r->>'period_id')::uuid),
      'ref_id', public._map_id(coalesce(r->>'ref_table',''), (r->>'ref_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'vouchers','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('vouchers', (r->>'id')::uuid, v_new);
    insert into vouchers select * from jsonb_populate_record(null::vouchers, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store, 'user_id', null,
      'account_id', public._map_id('accounts', (r->>'account_id')::uuid),
      'period_id', public._map_id('periods', (r->>'period_id')::uuid),
      'party_id', case when r->>'party_type' = 'customer' then public._map_id('customers', (r->>'party_id')::uuid)
                       when r->>'party_type' = 'supplier' then public._map_id('suppliers', (r->>'party_id')::uuid)
                       else null end));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'stocktakes','[]'::jsonb)) loop
    v_new := gen_random_uuid();
    insert into _restore_map values ('stocktakes', (r->>'id')::uuid, v_new);
    insert into stocktakes select * from jsonb_populate_record(null::stocktakes, r || jsonb_build_object(
      'id', v_new, 'store_id', v_new_store, 'user_id', null,
      'warehouse_id', public._map_id('warehouses', (r->>'warehouse_id')::uuid),
      'period_id', public._map_id('periods', (r->>'period_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'stocktake_items','[]'::jsonb)) loop
    -- الأعمدة المحسوبة (diff_qty/diff_value) مينفعش تتكتب، فبنستبعدها
    execute format('insert into stocktake_items(%s) select %s from jsonb_populate_record(null::stocktake_items, $1)',
      (select string_agg(quote_ident(column_name), ',' order by ordinal_position)
         from information_schema.columns
        where table_schema='public' and table_name='stocktake_items' and is_generated='NEVER'),
      (select string_agg(quote_ident(column_name), ',' order by ordinal_position)
         from information_schema.columns
        where table_schema='public' and table_name='stocktake_items' and is_generated='NEVER'))
    using (r || jsonb_build_object(
      'id', gen_random_uuid(), 'store_id', v_new_store,
      'stocktake_id', public._map_id('stocktakes', (r->>'stocktake_id')::uuid),
      'item_id', public._map_id('items', (r->>'item_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'counters','[]'::jsonb)) loop
    insert into counters(store_id, key, value) values (v_new_store, r->>'key', (r->>'value')::bigint)
    on conflict (store_id, key) do update set value = excluded.value;
  end loop;

  delete from public._restore_map;
  return jsonb_build_object('ok', true, 'store_id', v_new_store, 'code', trim(p_code));
end $function$

