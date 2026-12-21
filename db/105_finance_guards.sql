-- 105: دوال مالية وإدارية كانت مفتوحة للكاشير (بتتحقق من الجلسة بس)
--  api_day_close / api_ledger_backfill / api_recurring_run / api_cheque_save / api_cheque_status /
--  api_hr_get / api_employee_statement — اتجربت فعلاً بتوكن كاشير واشتغلت.
create or replace function public.can_finance()
returns boolean language sql security definer set search_path to 'public' stable
as $fn$
  select public.is_super() or public.can_manage()
      or public.current_role() in ('accountant','store_manager');
$fn$;

do $$
declare
  f record;
  d text;
  guard text := '  if not public.can_finance() then return jsonb_build_object(''ok'', false, ''error'', ''forbidden'', ''message'', ''الشاشة دي للمدير أو المحاسب بس''); end if;';
begin
  for f in select * from (values
      ('api_day_close','if v_store is null then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;'),
      ('api_ledger_backfill','if v_store is null then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;'),
      ('api_recurring_run','if v_store is null then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;'),
      ('api_cheque_save','if v_store is null then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;'),
      ('api_cheque_status','if v_store is null then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;'),
      ('api_hr_get','if v_store is null then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;'),
      ('api_employee_statement','if v_store is null then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;')
    ) v(fn, anchor)
  loop
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = f.fn limit 1;
    if d is null then raise notice 'skip %', f.fn; continue; end if;
    if d like '%can_finance%' then raise notice '% already guarded', f.fn; continue; end if;
    if position(f.anchor in d) = 0 then raise notice 'NO ANCHOR in %', f.fn; continue; end if;
    d := replace(d, f.anchor, f.anchor || E'\n' || guard);
    execute d;
  end loop;
end $$;

-- api_hr_get مكتوبة بلغة sql — بنعيدها plpgsql بنفس المخرجات مع فحص الصلاحية
create or replace function public.api_hr_get()
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
begin
  if not public.can_finance() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'الشاشة دي للمدير أو المحاسب بس');
  end if;
  return jsonb_build_object('ok', true, 'settings', coalesce((select settings from public.screen_settings
    where store_id = public.current_store() and screen = 'hr'), '{}'::jsonb));
end $fn$;
