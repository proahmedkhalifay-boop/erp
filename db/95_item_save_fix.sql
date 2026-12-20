-- 95: تصحيح api_item_save — jsonb مينفعش يتحول لـuuid[] مباشرة
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_item_save' limit 1;
  if d is null then return; end if;
  d := replace(d,
    'case when p ? ''substitute_ids'' then (p->''substitute_ids'')::uuid[] else null end',
    '(select array_agg(x.value::uuid) from jsonb_array_elements_text(coalesce(p->''substitute_ids'', ''[]''::jsonb)) x)');
  d := replace(d,
    '      parent_item_id = nullif(p->>''parent_item_id'','''')::uuid,',
    '      substitute_ids = coalesce((select array_agg(x.value::uuid) from jsonb_array_elements_text(coalesce(p->''substitute_ids'', ''[]''::jsonb)) x), substitute_ids),' || chr(10) ||
    '      parent_item_id = nullif(p->>''parent_item_id'','''')::uuid,');
  execute d;
end $$;
