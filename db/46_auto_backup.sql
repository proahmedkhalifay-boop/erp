-- 46: نسخ احتياطي تلقائي يومي (يشتغل أول دخول في اليوم) + سجل نسخ مع تنزيل/استعادة
create table if not exists public.backups (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null default 'auto',        -- auto | manual
  created_at timestamptz not null default now(),
  size_bytes int,
  payload jsonb not null,
  user_id uuid references public.app_users(id)
);
create index if not exists backups_store_idx on public.backups(store_id, created_at desc);
alter table public.backups enable row level security;
drop policy if exists backups_read on public.backups;
create policy backups_read on public.backups for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists backups_write on public.backups;
create policy backups_write on public.backups for all using (
  public.is_super() or (store_id = public.current_store() and public.can_manage()));

-- تشغيل النسخة اليومية لو مفيش نسخة النهاردة
create or replace function public.api_backup_daily(p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_cfg jsonb := coalesce((select settings from public.screen_settings where store_id = v_store and screen = 'backup'), '{}'::jsonb);
  v_keep int := coalesce((v_cfg->>'keep')::int, 14);
  v_on boolean := coalesce((v_cfg->>'auto')::boolean, true);
  v_bk jsonb; v_id uuid; v_last timestamptz;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط'); end if;
  select max(created_at) into v_last from public.backups where store_id = v_store and kind = 'auto';
  if not p_force then
    if not v_on then return jsonb_build_object('ok', true, 'skipped', 'off'); end if;
    if v_last is not null and (v_last at time zone 'Africa/Cairo')::date = current_date then
      return jsonb_build_object('ok', true, 'skipped', 'already_today', 'last', v_last);
    end if;
  end if;
  v_bk := public.api_backup_store(v_store);
  if v_bk is null or not coalesce((v_bk->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'backup_failed', 'message', 'تعذر إنشاء النسخة');
  end if;
  insert into public.backups(store_id, kind, size_bytes, payload, user_id)
  values (v_store, case when p_force then 'manual' else 'auto' end, length(v_bk::text), v_bk, public.current_user_id())
  returning id into v_id;
  delete from public.backups b
   where b.store_id = v_store and b.kind = 'auto'
     and b.id not in (select id from public.backups where store_id = v_store and kind = 'auto' order by created_at desc limit greatest(v_keep,1));
  return jsonb_build_object('ok', true, 'id', v_id, 'created', true);
end $$;
grant execute on function public.api_backup_daily(boolean) to authenticated;

create or replace function public.api_backup_list()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_rows jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes) order by created_at desc), '[]'::jsonb)
    into v_rows from public.backups where store_id = v_store;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end $$;
grant execute on function public.api_backup_list() to authenticated;

create or replace function public.api_backup_get(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_payload jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select payload into v_payload from public.backups where id = p_id and store_id = v_store;
  if v_payload is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return v_payload;
end $$;
grant execute on function public.api_backup_get(uuid) to authenticated;
