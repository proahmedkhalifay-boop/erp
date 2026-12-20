-- 48: هوية مستقلة لكل نشاط (اسم، لوجو، ألوان، بيانات المحل) — تظهر في صفحة الدخول والتطبيق والإيصالات
alter table public.store_settings add column if not exists display_name text;
alter table public.store_settings add column if not exists logo_url text;
alter table public.store_settings add column if not exists brand_color text default '#0B3D2E';
alter table public.store_settings add column if not exists accent_color text default '#B45309';
alter table public.store_settings add column if not exists phone text;
alter table public.store_settings add column if not exists address text;
alter table public.store_settings add column if not exists tax_no text;
alter table public.store_settings add column if not exists login_note text;

-- ضمان وجود صف إعدادات لكل محل جديد
create or replace function public.api_store_settings_ensure(p_store uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := coalesce(p_store, public.current_store());
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_store'); end if;
  insert into public.store_settings(store_id) select v_store where not exists (select 1 from public.store_settings where store_id = v_store);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.api_store_settings_ensure(uuid) to authenticated;
