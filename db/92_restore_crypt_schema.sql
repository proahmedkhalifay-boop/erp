-- 92: دالة الاستعادة search_path بتاعها public بس (من غير extensions)، فـ crypt/gen_salt مش موجودين
-- (كانت بتفشل بعد إضافة مدير المحل المستعاد)
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_restore_store' limit 1;
  if d is null then return; end if;
  d := replace(d, 'crypt(v_pw, gen_salt(''bf'', 10))', 'extensions.crypt(v_pw, extensions.gen_salt(''bf'', 10))');
  execute d;
end $$;
