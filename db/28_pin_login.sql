-- 28: دخول سريع بالـPIN لتبديل الكاشير على نفس الجهاز
create or replace function public.api_pin_login(p_pin text, p_store_code text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store public.stores; u public.app_users; v_tok uuid := gen_random_uuid(); v_wh uuid;
begin
  if p_store_code is not null then
    select * into v_store from public.stores where lower(code) = lower(trim(p_store_code)) and deleted_at is null;
  else
    select * into v_store from public.stores where id = public.current_store();
  end if;
  if v_store.id is null then return jsonb_build_object('ok', false, 'error', 'no_store', 'message', 'المحل مش موجود'); end if;
  select * into u from public.app_users
   where store_id = v_store.id and active and deleted_at is null
     and pin_hash is not null and pin_hash = crypt(p_pin, pin_hash)
   limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'bad_pin', 'message', 'الـPIN غلط'); end if;
  select id into v_wh from public.warehouses where store_id = v_store.id order by created_at limit 1;
  if u.warehouse_ids is not null and array_length(u.warehouse_ids, 1) > 0 then
    v_wh := u.warehouse_ids[1];
  end if;
  insert into public.sessions(token, user_id, store_id, warehouse_id, expires_at)
  values (v_tok, u.id, v_store.id, v_wh, now() + interval '12 hours');
  update public.app_users set last_login_at = now() where id = u.id;
  return jsonb_build_object('ok', true, 'token', v_tok,
    'user', jsonb_build_object('id', u.id, 'username', u.username, 'full_name', u.full_name,
      'role', u.role, 'permissions', u.permissions,
      'warehouse_ids', to_jsonb(u.warehouse_ids), 'account_ids', to_jsonb(u.account_ids)),
    'store', jsonb_build_object('id', v_store.id, 'code', v_store.code, 'name', v_store.name, 'status', v_store.status),
    'warehouse_id', v_wh);
end $$;

grant execute on function public.api_pin_login to anon, authenticated;
