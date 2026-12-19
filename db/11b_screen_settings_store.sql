create or replace function public.api_screen_settings_set(p_screen text, p_settings jsonb, p_store uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid;
begin
  if public.is_super() then
    v_store := coalesce(p_store, p_store);
  else
    v_store := public.current_store();
  end if;
  if v_store is null then
    return jsonb_build_object('ok', false, 'error', 'no_store', 'message', 'اختر المحل');
  end if;
  if not public.is_super() and not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط');
  end if;
  insert into public.screen_settings(store_id, screen, settings, updated_at)
  values (v_store, p_screen, coalesce(p_settings, '{}'::jsonb), now())
  on conflict (store_id, screen) do update set settings = excluded.settings, updated_at = now();
  return jsonb_build_object('ok', true, 'store_id', v_store);
end $$;
grant execute on function public.api_screen_settings_set to authenticated;
