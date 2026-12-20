-- 91: الاستعادة كانت بتنشئ محل بكل البيانات لكن من غير أي مستخدم → مفيش حد يقدر يدخل عليه
-- بقى بيتعمل مدير محل تلقائي بكلمة سر مؤقتة ترجع مرة واحدة في نتيجة الاستعادة
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_restore_store' limit 1;
  if d is null then raise notice 'api_restore_store not found'; return; end if;
  if d like '%temp_password%' then return; end if;
  d := replace(d,
    '  delete from public._restore_map where true;',
    '  delete from public._restore_map where true;' || chr(10) ||
    '  -- مدير المحل المستعاد: النسخة مش بتضم مستخدمين، فبنعمل واحد بكلمة سر مؤقتة' || chr(10) ||
    '  if not exists (select 1 from public.app_users where store_id = v_new_store) then' || chr(10) ||
    '    v_pw := ''erp-'' || substr(replace(gen_random_uuid()::text, ''-'', ''''), 1, 8);' || chr(10) ||
    '    insert into public.app_users(store_id, username, password_hash, full_name, role, permissions)' || chr(10) ||
    '    values (v_new_store, ''manager'', crypt(v_pw, gen_salt(''bf'', 10)), ''مدير المحل'', ''store_manager'', ''{}''::jsonb);' || chr(10) ||
    '  end if;');
  d := replace(d,
    '  return jsonb_build_object(''ok'', true, ''store_id'', v_new_store, ''code'', trim(p_code));',
    '  return jsonb_build_object(''ok'', true, ''store_id'', v_new_store, ''code'', trim(p_code),' || chr(10) ||
    '    ''manager_username'', case when v_pw is null then null else ''manager'' end, ''temp_password'', v_pw);');
  d := replace(d, '  v_tbl text; v_wh uuid;', '  v_tbl text; v_wh uuid; v_pw text;');
  execute d;
end $$;
