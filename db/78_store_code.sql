-- 78: كود المحل معرّف لاتيني قصير متسلسل (SM003, SM004...) بدل الاسم العربي
create or replace function public.api_next_store_code()
returns text language plpgsql security definer set search_path to 'public' as $$
declare v_max int;
begin
  select coalesce(max((regexp_replace(code,'[^0-9]','','g'))::int), 0) into v_max
    from public.stores where code ~* '^SM[0-9]+$';
  return 'SM' || lpad((v_max + 1)::text, 3, '0');
end $$;

create or replace function public.api_create_store(p_code text, p_name text, p_owner_name text, p_phone text, p_address text, p_plan_id uuid, p_manager_username text, p_manager_password text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_store uuid; v_max_users int; v_max_wh int; v_code text;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if coalesce(trim(p_name),'') = '' then
    return jsonb_build_object('ok', false, 'error', 'no_name', 'message', 'اسم المحل مطلوب');
  end if;

  v_code := upper(trim(coalesce(p_code,'')));
  if v_code = '' then
    v_code := public.api_next_store_code();
  end if;
  if v_code !~ '^[A-Z0-9_]{2,20}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_code',
      'message', 'كود المحل لازم يكون حروف إنجليزي وأرقام وشرطة سفلية بس (٢ إلى ٢٠ حرف)، من غير مسافات ولا عربي');
  end if;
  if exists (select 1 from public.stores where upper(code) = v_code) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_code', 'message', 'الكود ' || v_code || ' مستخدم بالفعل — اختار كود تاني');
  end if;

  select max_users, max_warehouses into v_max_users, v_max_wh from public.plans where id = p_plan_id;
  insert into public.stores(code, name, owner_name, phone, address, plan_id, max_users, max_warehouses)
  values (v_code, trim(p_name), p_owner_name, p_phone, p_address, p_plan_id,
          coalesce(v_max_users, 5), coalesce(v_max_wh, 1))
  returning id into v_store;

  insert into public.store_settings(store_id) values (v_store);
  insert into public.warehouses(store_id, name, kind) values (v_store, 'المخزن الرئيسي', 'main');
  insert into public.units(store_id, name, symbol) values
    (v_store, 'قطعة', 'قطعة'), (v_store, 'كرتونة', 'كرتونة'), (v_store, 'كيلو', 'كجم'), (v_store, 'لتر', 'لتر');

  perform public.ledger_seed_chart(v_store);

  insert into public.coa_accounts(store_id, code, name, kind, is_group, active, system_key)
  values (v_store, '1105', 'شيكات برسم التحصيل', 'asset', false, true, 'cheques_collection'),
         (v_store, '2104', 'شيكات صادرة مستحقة', 'liability', false, true, 'cheques_payable')
  on conflict (store_id, code) do nothing;

  insert into public.accounts(store_id, name, kind, mode, opening_balance, active)
  values (v_store, 'الخزينة الرئيسية', 'cash', 'cash', 0, true);

  if p_manager_username is not null and length(coalesce(p_manager_password,'')) >= 4 then
    insert into public.app_users(store_id, username, password_hash, full_name, role)
    values (v_store, trim(p_manager_username), crypt(p_manager_password, gen_salt('bf', 10)),
            'مدير المحل', 'store_manager');
  end if;
  return jsonb_build_object('ok', true, 'store_id', v_store, 'code', v_code);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'duplicate', 'message', 'الكود أو اسم المدير مستخدم بالفعل — جرّب حاجة تانية');
end $$;

-- تعديل الكود من شاشة التعديل (للمالك فقط) بنفس القواعد
create or replace function public.api_admin_store_save(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_code text;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  if v_id is null then return jsonb_build_object('ok', false, 'error', 'no_id'); end if;

  if p ? 'code' and coalesce(trim(p->>'code'),'') <> '' then
    v_code := upper(trim(p->>'code'));
    if v_code !~ '^[A-Z0-9_]{2,20}$' then
      return jsonb_build_object('ok', false, 'error', 'bad_code',
        'message', 'كود المحل لازم يكون حروف إنجليزي وأرقام وشرطة سفلية بس (٢ إلى ٢٠ حرف)، من غير مسافات ولا عربي');
    end if;
    if exists (select 1 from public.stores where upper(code) = v_code and id <> v_id) then
      return jsonb_build_object('ok', false, 'error', 'duplicate_code', 'message', 'الكود ' || v_code || ' مستخدم بالفعل — اختار كود تاني');
    end if;
  else
    v_code := null;
  end if;

  update public.stores set
    name = coalesce(nullif(p->>'name',''), name),
    code = coalesce(v_code, code),
    owner_name = nullif(p->>'owner_name',''),
    owner_email = nullif(p->>'owner_email',''),
    owner_phone = nullif(p->>'owner_phone',''),
    phone = coalesce(nullif(p->>'owner_phone',''), phone),
    sub_start = nullif(p->>'sub_start','')::date,
    sub_end = nullif(p->>'sub_end','')::date,
    subscription_end = nullif(p->>'sub_end','')::date,
    sub_price = coalesce(nullif(p->>'sub_price','')::numeric, 0),
    support_status = coalesce(nullif(p->>'support_status',''), support_status),
    support_notes = p->>'support_notes',
    status = coalesce(nullif(p->>'status',''), status),
    updated_at = now()
   where id = v_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'code', v_code);
end $$;

grant execute on function public.api_next_store_code() to authenticated, anon;
