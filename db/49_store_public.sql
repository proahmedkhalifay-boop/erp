-- 49: هوية المحل العامة (لصفحة الدخول) — بدون أي بيانات مالية
create or replace function public.api_store_public(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store public.stores; v_s public.store_settings;
begin
  select * into v_store from public.stores
   where lower(code) = lower(trim(p_code)) and deleted_at is null and status <> 'suspended';
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into v_s from public.store_settings where store_id = v_store.id;
  return jsonb_build_object('ok', true, 'name', v_store.name, 'code', v_store.code,
    'settings', jsonb_build_object(
      'display_name', v_s.display_name, 'logo_url', v_s.logo_url,
      'brand_color', v_s.brand_color, 'login_note', v_s.login_note));
end $$;
grant execute on function public.api_store_public(text) to anon, authenticated;
