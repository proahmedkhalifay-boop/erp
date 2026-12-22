-- db/122_backup_owner_scope.sql
-- المالك (super) يقدر يقرأ/يعمل نسخة لأي محل من غير ما يكون جوه جلسة المحل، ويشوف أرشيف نسخ المحلات المحذوفة.

create or replace function public.api_backup_list(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_store uuid := coalesce(p_store, public.current_store()); v_rows jsonb := '[]'::jsonb; v_arch jsonb := '[]'::jsonb;
        v_last timestamptz; v_count int;
begin
  if v_store is null and not public.is_super() then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if v_store is not null and not (public.is_super() or v_store = public.current_store()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_store is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes) order by created_at desc), '[]'::jsonb)
      into v_rows from public.backups where store_id = v_store;
    select max(created_at) into v_last from public.backups where store_id = v_store and kind in ('auto','auto_daily');
    select count(*) into v_count from public.backups where store_id = v_store and kind in ('auto','auto_daily');
  end if;

  if public.is_super() then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_arch from (
      select jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes,
                                'store_code', store_code, 'store_name', store_name, 'orphaned_at', orphaned_at) as x
        from public.backups where store_id is null
       order by created_at desc limit 100) s;
  end if;

  return jsonb_build_object('ok', true, 'rows', v_rows, 'last_auto', v_last, 'auto_count', v_count, 'archived', v_arch);
end $function$;

create or replace function public.api_backup_daily(p_force boolean default false, p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_store uuid := coalesce(p_store, public.current_store());
  v_cfg jsonb;
  v_keep int; v_on boolean;
  v_bk jsonb; v_id uuid; v_last timestamptz; v_code text; v_name text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.is_super() or v_store = public.current_store()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if not (public.can_manage() or public.is_super()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط');
  end if;

  v_cfg := coalesce((select settings from public.screen_settings where store_id = v_store and screen = 'backup'), '{}'::jsonb);
  v_keep := greatest(1, coalesce((v_cfg->>'keep')::int, 30));
  v_on := coalesce((v_cfg->>'auto')::boolean, true);

  select code, name into v_code, v_name from public.stores where id = v_store;

  select max(created_at) into v_last from public.backups
   where store_id = v_store and kind in ('auto', 'auto_daily');
  if not p_force then
    if not v_on then return jsonb_build_object('ok', true, 'skipped', 'off'); end if;
    if v_last is not null and v_last > now() - interval '24 hours' then
      return jsonb_build_object('ok', true, 'skipped', 'fresh', 'last', v_last);
    end if;
  end if;

  v_bk := public.api_backup_store(v_store);
  if v_bk is null or not coalesce((v_bk->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'backup_failed', 'message', 'تعذر إنشاء النسخة');
  end if;

  insert into public.backups(store_id, kind, size_bytes, payload, user_id, store_code, store_name)
  values (v_store, case when p_force then 'manual' else 'auto_daily' end, length(v_bk::text), v_bk,
          public.current_user_id(), v_code, v_name)
  returning id into v_id;

  delete from public.backups b
   where b.store_id = v_store and b.kind in ('auto', 'auto_daily')
     and b.id not in (
       select id from public.backups
        where store_id = v_store and kind in ('auto', 'auto_daily')
        order by created_at desc limit v_keep);

  return jsonb_build_object('ok', true, 'id', v_id, 'created', true,
                            'kind', case when p_force then 'manual' else 'auto_daily' end, 'keep', v_keep);
end $function$;

create or replace function public.api_backup_get(p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_store uuid := public.current_store(); v_payload jsonb;
begin
  if not (public.can_manage() or public.is_super()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select payload into v_payload from public.backups
   where id = p_id
     and (public.is_super() or store_id = v_store);
  if v_payload is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return v_payload;
end $function$;
