-- 90: الاستعادة كانت فاشلة تمامًا — "DELETE requires a WHERE clause" (safeupdate)
-- كان فيها delete from public._restore_map; من غير WHERE، فكل استعادة بترجع 400
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%delete from public._restore_map;%' loop
    d := pg_get_functiondef(r.oid);
    d := replace(d, 'delete from public._restore_map;', 'delete from public._restore_map where true;');
    execute d;
  end loop;
end $$;
