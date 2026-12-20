-- 72: المحل الجديد يتعمل له شجرة حسابات + خزينة نقدية + حسابات الشيكات تلقائيًا
create or replace function public.api_create_store(p_code text, p_name text, p_owner_name text, p_phone text, p_address text, p_plan_id uuid, p_manager_username text, p_manager_password text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_store uuid; v_max_users int; v_max_wh int;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if exists (select 1 from public.stores where lower(code) = lower(trim(p_code))) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_code', 'message', 'كود المحل مستخدم بالفعل');
  end if;
  select max_users, max_warehouses into v_max_users, v_max_wh from public.plans where id = p_plan_id;
  insert into public.stores(code, name, owner_name, phone, address, plan_id, max_users, max_warehouses)
  values (trim(p_code), trim(p_name), p_owner_name, p_phone, p_address, p_plan_id,
          coalesce(v_max_users, 5), coalesce(v_max_wh, 1))
  returning id into v_store;

  insert into public.store_settings(store_id) values (v_store);
  insert into public.warehouses(store_id, name, kind) values (v_store, 'المخزن الرئيسي', 'main');
  insert into public.units(store_id, name, symbol) values
    (v_store, 'قطعة', 'قطعة'), (v_store, 'كرتونة', 'كرتونة'), (v_store, 'كيلو', 'كجم'), (v_store, 'لتر', 'لتر');

  -- شجرة الحسابات الافتراضية (عشان القيود والتقارير تشتغل من أول يوم)
  perform public.ledger_seed_chart(v_store);

  -- حسابات الشيكات
  insert into public.coa_accounts(store_id, code, name, kind, is_group, active, system_key)
  values (v_store, '1105', 'شيكات برسم التحصيل', 'asset', false, true, 'cheques_collection'),
         (v_store, '2104', 'شيكات صادرة مستحقة', 'liability', false, true, 'cheques_payable')
  on conflict (store_id, code) do nothing;

  -- خزينة نقدية افتراضية
  insert into public.accounts(store_id, name, kind, mode, opening_balance, active)
  values (v_store, 'الخزينة الرئيسية', 'cash', 'cash', 0, true);

  if p_manager_username is not null and length(coalesce(p_manager_password,'')) >= 4 then
    insert into public.app_users(store_id, username, password_hash, full_name, role)
    values (v_store, trim(p_manager_username), crypt(p_manager_password, gen_salt('bf', 10)),
            'مدير المحل', 'store_manager');
  end if;
  return jsonb_build_object('ok', true, 'store_id', v_store);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'duplicate', 'message', 'كود المحل أو اسم المدير مستخدم بالفعل');
end $$;
