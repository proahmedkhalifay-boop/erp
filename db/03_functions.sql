-- 03 الدوال (RPC): الدخول، المستخدمين، المحلات، باركود الميزان
create or replace function public.api_login(
  p_store_code text, p_username text, p_password text, p_device text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store public.stores;
  v_user public.app_users;
  v_token uuid;
  v_wh jsonb;
begin
  select * into v_store from public.stores
   where lower(code) = lower(trim(p_store_code)) and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'store_not_found', 'message', 'كود المحل غير صحيح');
  end if;
  if v_store.status = 'suspended' then
    return jsonb_build_object('ok', false, 'error', 'store_suspended', 'message', 'المحل موقوف — تواصل مع الإدارة');
  end if;

  select * into v_user from public.app_users
   where store_id = v_store.id and lower(username) = lower(trim(p_username))
     and deleted_at is null;
  if not found or v_user.password_hash <> crypt(p_password, v_user.password_hash) then
    return jsonb_build_object('ok', false, 'error', 'bad_credentials', 'message', 'اسم المستخدم أو كلمة السر غير صحيحة');
  end if;
  if not v_user.active then
    return jsonb_build_object('ok', false, 'error', 'user_inactive', 'message', 'المستخدم موقوف');
  end if;

  insert into public.sessions(user_id, store_id, device)
  values (v_user.id, v_store.id, p_device) returning token into v_token;

  update public.app_users set last_login_at = now() where id = v_user.id;

  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'kind', w.kind)
                            order by w.created_at), '[]'::jsonb)
    into v_wh
    from public.warehouses w
   where w.store_id = v_store.id and w.deleted_at is null and w.active;

  return jsonb_build_object('ok', true, 'token', v_token,
    'user', jsonb_build_object('id', v_user.id, 'username', v_user.username, 'full_name', v_user.full_name,
                               'role', v_user.role, 'permissions', v_user.permissions),
    'store', jsonb_build_object('id', v_store.id, 'code', v_store.code, 'name', v_store.name,
                                'status', v_store.status, 'max_users', v_store.max_users,
                                'max_warehouses', v_store.max_warehouses),
    'warehouses', v_wh);
end $$;

create or replace function public.api_login_super(p_username text, p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user public.app_users; v_token uuid;
begin
  select * into v_user from public.app_users
   where store_id is null and lower(username) = lower(trim(p_username)) and deleted_at is null;
  if not found or v_user.password_hash <> crypt(p_password, v_user.password_hash) then
    return jsonb_build_object('ok', false, 'error', 'bad_credentials', 'message', 'اسم المستخدم أو كلمة السر غير صحيحة');
  end if;
  if not v_user.active then
    return jsonb_build_object('ok', false, 'error', 'user_inactive', 'message', 'المستخدم موقوف');
  end if;
  insert into public.sessions(user_id, store_id, device) values (v_user.id, null, 'admin')
  returning token into v_token;
  update public.app_users set last_login_at = now() where id = v_user.id;
  return jsonb_build_object('ok', true, 'token', v_token,
    'user', jsonb_build_object('id', v_user.id, 'username', v_user.username,
                               'full_name', v_user.full_name, 'role', v_user.role),
    'store', null, 'warehouses', '[]'::jsonb);
end $$;

create or replace function public.api_logout() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  delete from public.sessions
   where token = nullif(current_setting('request.headers', true)::json->>'x-store-token','')::uuid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user public.app_users; v_store public.stores; v_sess public.sessions;
begin
  select * into v_sess from public.sessions
   where token = nullif(current_setting('request.headers', true)::json->>'x-store-token','')::uuid
     and expires_at > now();
  if not found then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into v_user from public.app_users where id = v_sess.user_id;
  if v_sess.store_id is not null then
    select * into v_store from public.stores where id = v_sess.store_id;
  end if;
  update public.sessions set last_seen_at = now() where token = v_sess.token;
  return jsonb_build_object('ok', true,
    'user', jsonb_build_object('id', v_user.id, 'username', v_user.username, 'full_name', v_user.full_name,
                               'role', v_user.role, 'permissions', v_user.permissions),
    'store', case when v_store.id is null then null else
      jsonb_build_object('id', v_store.id, 'code', v_store.code, 'name', v_store.name, 'status', v_store.status) end,
    'warehouse_id', v_sess.warehouse_id);
end $$;

create or replace function public.api_set_warehouse(p_warehouse_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update public.sessions set warehouse_id = p_warehouse_id
   where token = nullif(current_setting('request.headers', true)::json->>'x-store-token','')::uuid;
  return jsonb_build_object('ok', true);
end $$;

-- تغيير كلمة السر (للمستخدم نفسه أو للمدير على مستخدم في محله)
create or replace function public.api_change_password(p_user_id uuid, p_new_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me uuid := public.current_user_id(); v_role text := public.current_role();
begin
  if v_me is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (p_user_id = v_me or public.is_super()
          or (public.can_manage() and exists (select 1 from public.app_users
                where id = p_user_id and store_id = public.current_store()))) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if length(p_new_password) < 4 then
    return jsonb_build_object('ok', false, 'error', 'weak', 'message', 'كلمة السر قصيرة');
  end if;
  update public.app_users set password_hash = crypt(p_new_password, gen_salt('bf', 10)) where id = p_user_id;
  return jsonb_build_object('ok', true);
end $$;

-- إنشاء مستخدم داخل المحل (مدير المحل أو الأدمن الأعلى)
create or replace function public.api_create_user(
  p_username text, p_password text, p_full_name text, p_role text,
  p_permissions jsonb default '{}'::jsonb, p_phone text default null, p_store_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid; v_count int; v_limit int; v_id uuid;
begin
  if public.is_super() then
    v_store := coalesce(p_store_id, public.current_store());
    select max_users into v_limit from public.stores where id = v_store;
  else
    v_store := public.current_store();
    if v_store is null or not public.can_manage() then
      return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
    end if;
    if p_role = 'super_admin' then
      return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
    end if;
    select max_users into v_limit from public.stores where id = v_store;
  end if;
  select count(*) into v_count from public.app_users where store_id = v_store and deleted_at is null;
  if v_limit is not null and v_count >= v_limit then
    return jsonb_build_object('ok', false, 'error', 'limit', 'message', 'وصلت لحد المستخدمين في الباقة');
  end if;
  if length(coalesce(p_password,'')) < 4 then
    return jsonb_build_object('ok', false, 'error', 'weak', 'message', 'كلمة السر قصيرة');
  end if;
  insert into public.app_users(store_id, username, password_hash, full_name, role, permissions, phone)
  values (v_store, trim(p_username), crypt(p_password, gen_salt('bf', 10)), trim(p_full_name), p_role,
          coalesce(p_permissions,'{}'::jsonb), p_phone)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'duplicate', 'message', 'اسم المستخدم مستخدم بالفعل');
end $$;

-- إنشاء محل جديد + إعداداته + مخزن رئيسي + مدير (الأدمن الأعلى فقط)
create or replace function public.api_create_store(
  p_code text, p_name text, p_owner_name text, p_phone text, p_address text,
  p_plan_id uuid, p_manager_username text, p_manager_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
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
  if p_manager_username is not null and length(coalesce(p_manager_password,'')) >= 4 then
    insert into public.app_users(store_id, username, password_hash, full_name, role)
    values (v_store, trim(p_manager_username), crypt(p_manager_password, gen_salt('bf', 10)),
            'مدير المحل', 'store_manager');
  end if;
  return jsonb_build_object('ok', true, 'store_id', v_store);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'duplicate', 'message', 'كود المحل أو اسم المدير مستخدم بالفعل');
end $$;

-- فك باركود الميزان: يرجّع الصنف والكمية/السعر
create or replace function public.api_scale_parse(p_barcode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.store_settings; v_item public.items; v_digits int; v_item_code text;
  v_value numeric; v_qty numeric; v_price numeric;
begin
  if public.current_store() is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into s from public.store_settings where store_id = public.current_store();
  if not found or not s.scale_barcode_enabled then
    return jsonb_build_object('ok', false, 'error', 'disabled');
  end if;
  if s.scale_barcode_prefix <> '' and left(p_barcode, length(s.scale_barcode_prefix)) <> s.scale_barcode_prefix then
    return jsonb_build_object('ok', false, 'error', 'no_prefix');
  end if;
  v_digits := s.scale_item_digits + s.scale_value_digits;
  if length(p_barcode) < v_digits then return jsonb_build_object('ok', false, 'error', 'short'); end if;
  v_item_code := substring(p_barcode from length(p_barcode) - v_digits + 1 for s.scale_item_digits);
  v_value := (substring(p_barcode from length(p_barcode) - s.scale_value_digits + 1 for s.scale_value_digits))::numeric;

  select * into v_item from public.items
   where store_id = public.current_store() and deleted_at is null
     and (code = v_item_code or code = ltrim(v_item_code, '0'))
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'item_not_found', 'item_code', v_item_code); end if;

  if s.scale_value_type = 'weight' then
    v_qty := v_value / 1000;
    v_price := round(v_item.sale_price * v_qty, 2);
  else
    v_price := v_value / 100;
    v_qty := case when v_item.sale_price > 0 then round(v_price / v_item.sale_price, 3) else 0 end;
  end if;
  return jsonb_build_object('ok', true, 'item_id', v_item.id, 'name', v_item.name,
    'qty', v_qty, 'unit', s.scale_weight_unit, 'price', v_price, 'raw', v_value);
end $$;

grant execute on function public.api_login, public.api_login_super, public.api_logout, public.api_me,
  public.api_set_warehouse, public.api_change_password, public.api_create_user,
  public.api_create_store, public.api_scale_parse to anon, authenticated;
