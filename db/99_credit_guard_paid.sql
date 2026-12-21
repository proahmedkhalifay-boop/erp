-- 99: تصحيح شرط الآجل — الدفع النقدي اللي مش بيبعت paid ميتعاملش كآجل
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_post_sale_base' limit 1;
  if d is null then return; end if;
  d := replace(d, '  if v_total > coalesce((p->>''paid'')::numeric, 0) then',
    '  if v_total > (case when coalesce(p->>''payment_method'', ''cash'') = ''credit'' then coalesce((p->>''paid'')::numeric, 0) else coalesce((p->>''paid'')::numeric, v_total) end) then');
  d := replace(d, 'v_out + (v_total - coalesce((p->>''paid'')::numeric, 0)) > v_limit',
    'v_out + (v_total - (case when coalesce(p->>''payment_method'', ''cash'') = ''credit'' then coalesce((p->>''paid'')::numeric, 0) else coalesce((p->>''paid'')::numeric, v_total) end)) > v_limit');
  execute d;
end $$;
