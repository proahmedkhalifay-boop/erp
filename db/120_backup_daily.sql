-- 120: نسخة احتياطية تلقائية يومية (٢٤ ساعة) لكل الجداول + احتفاظ بآخر ٣٠ + استعادة أوسع
-- (١) النسخة بتاخد كل جدول فيه store_id تلقائيًا  (٢) نوع auto_daily وحارس ٢٤ ساعة
-- (٣) آخر ٣٠ نسخة تلقائية لكل محل  (٤) الاستعادة بتغطي الجداول الجديدة كمان

-- ============ (١) نسخة ديناميكية لكل جداول المحل ============
create or replace function public.api_backup_store(p_store uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := coalesce(p_store, public.current_store());
  v_out jsonb;
  v_rows jsonb;
  t text;
  v_tables int := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_store'); end if;
  if not (public.is_super() or v_store = public.current_store()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  v_out := jsonb_build_object(
    'meta', jsonb_build_object('version', 2, 'created_at', now(),
      'store_code', (select code from stores where id = v_store),
      'store_name', (select name from stores where id = v_store)),
    'store', (select to_jsonb(s) - 'id' from stores s where s.id = v_store));

  for t in
    select c.table_name from information_schema.columns c
     where c.table_schema = 'public' and c.column_name = 'store_id' and c.table_name <> 'stores'
     order by c.table_name
  loop
    begin
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.store_id = $1', t)
        into v_rows using v_store;
      v_out := v_out || jsonb_build_object(t, v_rows);
      v_tables := v_tables + 1;
    exception when others then
      v_out := v_out || jsonb_build_object(t, '[]'::jsonb);
    end;
  end loop;

  v_out := v_out || jsonb_build_object('meta_tables', v_tables);
  return jsonb_build_object('ok', true, 'backup', v_out);
end $$;

-- ============ (٢) النسخة اليومية: حارس ٢٤ ساعة + نوع auto_daily + ٣٠ نسخة ============
create or replace function public.api_backup_daily(p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_cfg jsonb := coalesce((select settings from public.screen_settings where store_id = v_store and screen = 'backup'), '{}'::jsonb);
  v_keep int := greatest(1, coalesce((v_cfg->>'keep')::int, 30));
  v_on boolean := coalesce((v_cfg->>'auto')::boolean, true);
  v_bk jsonb; v_id uuid; v_last timestamptz;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.can_manage() or public.is_super()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط');
  end if;
  select max(created_at) into v_last from public.backups
   where store_id = v_store and kind in ('auto', 'auto_daily');
  if not p_force then
    if not v_on then return jsonb_build_object('ok', true, 'skipped', 'off'); end if;
    if v_last is not null and v_last > now() - interval '24 hours' then
      return jsonb_build_object('ok', true, 'skipped', 'fresh', 'last', v_last);
    end if;
  end if;

  v_bk := public.api_backup_store(v_store);
  if v_bk is null or not coalesce((v_bk->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'backup_failed', 'message', 'تعذر إنشاء النسخة');
  end if;

  insert into public.backups(store_id, kind, size_bytes, payload, user_id)
  values (v_store, case when p_force then 'manual' else 'auto_daily' end, length(v_bk::text), v_bk, public.current_user_id())
  returning id into v_id;

  -- الاحتفاظ بآخر ٣٠ نسخة تلقائية للمحل
  delete from public.backups b
   where b.store_id = v_store and b.kind in ('auto', 'auto_daily')
     and b.id not in (
       select id from public.backups
        where store_id = v_store and kind in ('auto', 'auto_daily')
        order by created_at desc limit v_keep);

  return jsonb_build_object('ok', true, 'id', v_id, 'created', true, 'kind', case when p_force then 'manual' else 'auto_daily' end, 'keep', v_keep);
end $$;
grant execute on function public.api_backup_daily(boolean) to authenticated;

-- ============ (٣) قائمة النسخ: نوع واضح + آخر نسخة تلقائية ============
create or replace function public.api_backup_list()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_rows jsonb; v_last timestamptz; v_count int;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes) order by created_at desc), '[]'::jsonb)
    into v_rows from public.backups where store_id = v_store;
  select max(created_at) into v_last from public.backups where store_id = v_store and kind in ('auto','auto_daily');
  select count(*) into v_count from public.backups where store_id = v_store and kind in ('auto','auto_daily');
  return jsonb_build_object('ok', true, 'rows', v_rows, 'last_auto', v_last, 'auto_count', v_count);
end $$;
grant execute on function public.api_backup_list() to authenticated;

-- ============ (٤) الاستعادة: تغطية الجداول الجديدة اللي مش في القائمة الصريحة ============
-- الدالة الأصلية بتغطي الأساسيات صراحةً؛ بنضيف بعدها تمريرة عامة لأي جدول تاني في النسخة
create or replace function public._restore_extra_tables(p_backup jsonb, p_new_store uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_handled text[] := array['meta','store','store_settings','screen_settings','warehouses','categories','units','accounts',
    'customers','suppliers','items','item_units','item_barcodes','item_stock','periods','counters','sales','sale_items',
    'purchases','purchase_items','returns','return_items','stock_moves','cash_movements','stocktakes','stocktake_items',
    'vouchers','meta_tables'];
  v_key text; v_rows jsonb; v_row jsonb; v_new_row jsonb; v_map jsonb; v_k text; v_v jsonb;
  v_tbl_ok int; v_skip int; v_done jsonb := '{}'::jsonb; v_id uuid;
begin
  select coalesce(jsonb_object_agg(old_id::text, new_id::text), '{}'::jsonb) into v_map from public._restore_map;

  for v_key, v_rows in select key, value from jsonb_each(p_backup) loop
    continue when v_key = any(v_handled);
    continue when jsonb_typeof(v_rows) <> 'array';
    if not exists (select 1 from information_schema.columns c
                    where c.table_schema='public' and c.table_name = v_key and c.column_name = 'store_id') then
      continue;
    end if;
    v_tbl_ok := 0; v_skip := 0;
    for v_row in select value from jsonb_array_elements(v_rows) loop
      v_new_row := '{}'::jsonb;
      for v_k, v_v in select key, value from jsonb_each(v_row) loop
        if v_k = 'id' then v_new_row := v_new_row || jsonb_build_object('id', gen_random_uuid());
        elsif v_k = 'store_id' then v_new_row := v_new_row || jsonb_build_object('store_id', p_new_store);
        elsif jsonb_typeof(v_v) = 'string' and v_map ? (v_v #>> '{}') then
          v_new_row := v_new_row || jsonb_build_object(v_k, (v_map->>(v_v #>> '{}'))::uuid);
        else v_new_row := v_new_row || jsonb_build_object(v_k, v_v);
        end if;
      end loop;
      begin
        execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)', v_key, v_key)
          using v_new_row;
        v_tbl_ok := v_tbl_ok + 1;
      exception when others then v_skip := v_skip + 1;
      end;
    end loop;
    v_done := v_done || jsonb_build_object(v_key, jsonb_build_object('ok', v_tbl_ok, 'skipped', v_skip));
  end loop;
  return v_done;
end $$;

create or replace function public.api_restore_store_core(p_backup jsonb, p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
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
    insert into stocktake_items select * from jsonb_populate_record(null::stocktake_items, r || jsonb_build_object(
      'id', gen_random_uuid(), 'store_id', v_new_store,
      'stocktake_id', public._map_id('stocktakes', (r->>'stocktake_id')::uuid),
      'item_id', public._map_id('items', (r->>'item_id')::uuid)));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_backup->'counters','[]'::jsonb)) loop
    insert into counters(store_id, key, value) values (v_new_store, r->>'key', (r->>'value')::bigint)
    on conflict (store_id, key) do update set value = excluded.value;
  end loop;

  return jsonb_build_object('ok', true, 'store_id', v_new_store, 'code', trim(p_code));
end $$;



-- الدالة الأصلية بقت core (من غير ما تمسح خريطة الـids)، والواجهة بقت بتعمل الأساسيات + الجداول الجديدة
create or replace function public.api_restore_store(p_backup jsonb, p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_core jsonb; v_extra jsonb; v_store uuid;
begin
  v_core := public.api_restore_store_core(p_backup, p_code, p_name);
  if v_core is null or not coalesce((v_core->>'ok')::boolean, false) then
    delete from public._restore_map;
    return v_core;
  end if;
  v_store := (v_core->>'store_id')::uuid;
  if p_backup ? 'backup' then p_backup := p_backup->'backup'; end if;
  v_extra := public._restore_extra_tables(p_backup, v_store);
  delete from public._restore_map;
  return v_core || jsonb_build_object('extra', v_extra);
end $$;
grant execute on function public.api_restore_store(jsonb, text, text) to authenticated;
