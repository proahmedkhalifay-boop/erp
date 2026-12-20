-- 24_user_perms: حفظ مستخدم بصلاحيات ونطاقات + حماية تغيير المخزن
create or replace function public.api_save_user(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid; v_id uuid := nullif(p->>'id','')::uuid; v_role text := coalesce(p->>'role','cashier');
  v_target public.app_users; v_wh uuid[]; v_acc uuid[]; v_count int; v_limit int;
begin
  if public.is_super() then
    v_store := coalesce(nullif(p->>'store_id','')::uuid, public.current_store());
  else
    v_store := public.current_store();
    if v_store is null or not public.can_manage() then
      return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
    end if;
  end if;
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_store'); end if;
  if v_role = 'super_admin' and not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;

  if p ? 'warehouse_ids' and jsonb_typeof(p->'warehouse_ids') = 'array' then
    select array_agg(x::uuid) into v_wh from jsonb_array_elements_text(p->'warehouse_ids') x;
  end if;
  if p ? 'account_ids' and jsonb_typeof(p->'account_ids') = 'array' then
    select array_agg(x::uuid) into v_acc from jsonb_array_elements_text(p->'account_ids') x;
  end if;

  if v_id is null then
    select max_users into v_limit from stores where id = v_store;
    select count(*) into v_count from app_users where store_id = v_store and deleted_at is null;
    if v_limit is not null and v_count >= v_limit then
      return jsonb_build_object('ok', false, 'error', 'limit', 'message', 'وصلت لحد المستخدمين في الباقة');
    end if;
    if length(coalesce(p->>'password','')) < 4 then
      return jsonb_build_object('ok', false, 'error', 'weak', 'message', 'كلمة السر قصيرة');
    end if;
    insert into app_users(store_id, username, password_hash, full_name, role, permissions, phone, warehouse_ids, account_ids, active)
    values (v_store, trim(p->>'username'), crypt(p->>'password', gen_salt('bf',10)), trim(coalesce(p->>'full_name', p->>'username')),
            v_role, coalesce(p->'permissions','{}'::jsonb), p->>'phone', v_wh, v_acc, coalesce((p->>'active')::boolean, true))
    returning id into v_id;
  else
    select * into v_target from app_users where id = v_id and store_id = v_store;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    update app_users set
      username = coalesce(nullif(trim(p->>'username'),''), username),
      full_name = coalesce(nullif(trim(p->>'full_name'),''), full_name),
      role = v_role,
      permissions = coalesce(p->'permissions', permissions),
      phone = coalesce(p->>'phone', phone),
      warehouse_ids = case when p ? 'warehouse_ids' then v_wh else warehouse_ids end,
      account_ids = case when p ? 'account_ids' then v_acc else account_ids end,
      active = coalesce((p->>'active')::boolean, active),
      password_hash = case when length(coalesce(p->>'password','')) >= 4 then crypt(p->>'password', gen_salt('bf',10)) else password_hash end,
      updated_at = now()
    where id = v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'duplicate', 'message', 'اسم المستخدم مستخدم بالفعل');
end $$;

create or replace function public.api_set_warehouse(p_warehouse_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_warehouse_id is not null and not public.in_scope_wh(p_warehouse_id) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'المخزن ده مش ضمن صلاحياتك');
  end if;
  update public.sessions set warehouse_id = p_warehouse_id
   where token = nullif(current_setting('request.headers', true)::json->>'x-store-token','')::uuid;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.api_save_user, public.api_set_warehouse to authenticated;
