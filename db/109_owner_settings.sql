-- 109: إعدادات المالك — على السيرفر، ومحمية للمالك الأعلى بس
create table if not exists public.owner_settings (
  id text primary key default 'main',
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.owner_settings enable row level security;
revoke all on public.owner_settings from anon, authenticated, public;
insert into public.owner_settings(id, data) values ('main', '{"update_notify": true, "update_interval_min": 7}'::jsonb)
on conflict (id) do nothing;

-- قراءة: المالك يشوف كل حاجة، أي مستخدم يشوف إعدادات إشعار التحديث بس (عشان التطبيق يطبّقها)
create or replace function public.api_owner_settings_get()
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare v jsonb;
begin
  select data into v from public.owner_settings where id = 'main';
  v := coalesce(v, '{}'::jsonb);
  if public.is_super() then
    return jsonb_build_object('ok', true, 'all', true, 'settings', v);
  end if;
  if public.current_user_id() is null then
    return jsonb_build_object('ok', false, 'error', 'no_session');
  end if;
  return jsonb_build_object('ok', true, 'all', false, 'settings', jsonb_build_object(
    'update_notify', coalesce((v->>'update_notify')::boolean, true),
    'update_interval_min', coalesce((v->>'update_interval_min')::int, 7)));
end $fn$;

-- كتابة: للمالك الأعلى فقط (الفحص على السيرفر مش في الواجهة)
create or replace function public.api_owner_settings_save(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare v jsonb;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'إعدادات المالك للأدمن الأعلى بس');
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'bad_payload');
  end if;
  insert into public.owner_settings(id, data, updated_at, updated_by)
  values ('main', p, now(), public.current_user_id())
  on conflict (id) do update set data = public.owner_settings.data || excluded.data,
                                 updated_at = now(), updated_by = excluded.updated_by
  returning data into v;
  return jsonb_build_object('ok', true, 'settings', v);
end $fn$;

revoke execute on function public.api_owner_settings_get() from public;
revoke execute on function public.api_owner_settings_save(jsonb) from public;
grant execute on function public.api_owner_settings_get() to anon, authenticated;
grant execute on function public.api_owner_settings_save(jsonb) to authenticated;
