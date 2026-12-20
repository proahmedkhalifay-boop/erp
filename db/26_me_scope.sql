-- 26: api_me returns warehouse/account scope so the client can limit pickers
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
                               'role', v_user.role, 'permissions', v_user.permissions,
                               'warehouse_ids', to_jsonb(v_user.warehouse_ids),
                               'account_ids', to_jsonb(v_user.account_ids)),
    'store', case when v_store.id is null then null else
      jsonb_build_object('id', v_store.id, 'code', v_store.code, 'name', v_store.name, 'status', v_store.status) end,
    'warehouse_id', v_sess.warehouse_id);
end $$;
