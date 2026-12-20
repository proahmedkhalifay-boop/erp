-- 97: substitute_ids ممكن تيجي null (JSON null) مش مفقودة — jsonb_array_elements_text بتفشل على الـscalar
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_item_save' limit 1;
  if d is null then return; end if;
  d := replace(d,
    '(select array_agg(x.value::uuid) from jsonb_array_elements_text(coalesce(p->''substitute_ids'', ''[]''::jsonb)) x)',
    '(case when jsonb_typeof(p->''substitute_ids'') = ''array'' then (select array_agg(x.value::uuid) from jsonb_array_elements_text(p->''substitute_ids'') x) else null end)');
  execute d;
end $$;
