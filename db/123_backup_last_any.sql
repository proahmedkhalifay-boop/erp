-- db/123_backup_last_any.sql
-- آخر نسخة بأي نوع (يدوية/تلقائية/قبل تصفير) — عشان تحذير الـ٤٨ ساعة يحسب أي نسخة مش التلقائية بس
create or replace function public.api_backup_list(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_store uuid := coalesce(p_store, public.current_store()); v_rows jsonb := '[]'::jsonb; v_arch jsonb := '[]'::jsonb;
        v_last timestamptz; v_last_any timestamptz; v_count int;
begin
  if v_store is null and not public.is_super() then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if v_store is not null and not (public.is_super() or v_store = public.current_store()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if v_store is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes) order by created_at desc), '[]'::jsonb)
      into v_rows from public.backups where store_id = v_store;
    select max(created_at) into v_last from public.backups where store_id = v_store and kind in ('auto','auto_daily');
    select max(created_at) into v_last_any from public.backups where store_id = v_store;
    select count(*) into v_count from public.backups where store_id = v_store and kind in ('auto','auto_daily');
  end if;

  if public.is_super() then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_arch from (
      select jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes,
                                'store_code', store_code, 'store_name', store_name, 'orphaned_at', orphaned_at) as x
        from public.backups where store_id is null
       order by created_at desc limit 100) s;
  end if;

  return jsonb_build_object('ok', true, 'rows', v_rows, 'last_auto', v_last, 'last_any', v_last_any,
                            'auto_count', v_count, 'archived', v_arch);
end $function$;
