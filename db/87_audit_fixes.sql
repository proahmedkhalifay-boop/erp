-- 87: إصلاحات المراجعة الشاملة — ثغرات أمان + تصحيح مدفوع المشتريات
-- (١) حد لمحاولات الدخول والـPIN والأدمن الأعلى
-- (٢) api_backup_store: كان أي حد من غير جلسة يقدر ينزّل نسخة كاملة لأي محل بمعرّفه
-- (٣) display_state: قراءة عبر دالة بدل سياسة مفتوحة (كانت بتسرّب معرّفات كل المحلات)
-- (٤) حراسة تقارير وبيانات حساسة (مرتبات/أصول/أرصدة/نسخ) — كانت متاحة لأي مستخدم في المحل
-- (٥) api_post_purchase_base: المدفوع ميتعداش إجمالي الفاتورة (كان بيسجل حركة خزينة بالمبلغ الخام)
-- (٦) حذف نسخة قديمة من api_login بدون 2FA وبدون حد محاولات
-- (٧) سجل التعديلات: منع الإدخال المباشر من أي جلسة (الترجر بيكتب بدالة security definer)

-- ============ (١) مساعدات الحد من المحاولات ============
create or replace function public.auth_throttle(p_scope text, p_max int default 6, p_minutes int default 15)
returns boolean language sql security definer set search_path = public as $$
  select count(*) < coalesce(p_max, 6)
  from public.login_attempts
  where lower(username) = lower(p_scope) and ok = false
    and at > now() - (coalesce(p_minutes, 15) || ' minutes')::interval
$$;

create or replace function public.auth_fail(p_scope text, p_store uuid default null, p_device text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.login_attempts(store_id, username, ok, device) values (p_store, p_scope, false, p_device);
$$;

-- ============ (٢) نسخة المحل: جلسة + ملكية ============
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_backup_store' limit 1;
  if d is null then raise notice 'api_backup_store not found'; return; end if;
  d := replace(d,
    'if not (public.is_super() or v_store = public.current_store()) then',
    'if public.current_store() is null and not public.is_super() then return jsonb_build_object(''ok'', false, ''error'', ''no_session''); end if;' || chr(10) ||
    '  if not (public.is_super() or (v_store = public.current_store() and public.can_manage())) then');
  execute d;
end $$;

-- ============ (٣) شاشة العميل: قراءة بمعرّف المحل من غير كشف قائمة المحلات ============
drop policy if exists disp_read on public.display_state;
create policy disp_read on public.display_state for select using (store_id = public.current_store());

create or replace function public.api_display_get(p_store uuid)
returns jsonb language sql security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('ok', true, 'payload', d.payload, 'updated_at', d.updated_at)
       from public.display_state d where d.store_id = p_store limit 1),
    jsonb_build_object('ok', false))
$$;
grant execute on function public.api_display_get(uuid) to anon, authenticated;

-- ============ (٤) حراسة دوال التقارير والبيانات الحساسة ============
do $$
declare d text; v record;
begin
  for v in select * from (values
    ('api_report_sales',        'public.has_perm(''reports.view'')'),
    ('api_report_income',       'public.has_perm(''reports.view'')'),
    ('api_report_dead_stock',   'public.has_perm(''reports.view'')'),
    ('api_report_expenses_cc',  'public.has_perm(''reports.view'')'),
    ('api_report_expiry',       'public.has_perm(''reports.view'') or public.can_write_stock()'),
    ('api_price_changes',       'public.has_perm(''reports.view'')'),
    ('api_balance_audit',       'public.can_manage()'),
    ('api_balance_fix_stock',   'public.can_manage()'),
    ('api_account_balances',    'public.can_manage() or public.has_perm(''cash.vouchers'')'),
    ('api_assets_list',         'public.can_manage() or public.has_perm(''reports.view'')'),
    ('api_payroll_list',        'public.can_manage()'),
    ('api_hr_get',              'public.can_manage() or public.has_perm(''reports.view'')'),
    ('api_backup_list',         'public.can_manage()'),
    ('api_backup_get',          'public.can_manage()'),
    ('api_docs_list',           'public.can_manage() or public.has_perm(''docs.edit'')')
  ) as t(fn, guard) loop
    d := null;
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v.fn and p.prosecdef order by p.oid desc limit 1;
    if d is null then raise notice 'missing %', v.fn; continue; end if;
    if d like '%guard87%' then continue; end if;
    d := regexp_replace(d, '^begin$',
      E'begin\n  -- guard87: صلاحية التقارير/البيانات الحساسة\n  if not (' || v.guard || E') then return jsonb_build_object(''ok'', false, ''error'', ''forbidden'', ''message'', ''غير مسموح''); end if;',
      'n');
    execute d;
  end loop;
end $$;

-- ============ (٥) المشتريات: المدفوع ميتعداش الإجمالي ============
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_post_purchase_base' limit 1;
  if d is null then raise notice 'api_post_purchase_base not found'; return; end if;
  d := replace(d, 'v_paid := coalesce((p->>''paid'')::numeric, v_total);',
    'v_paid := least(greatest(coalesce((p->>''paid'')::numeric, v_total), 0), v_total);');
  execute d;
end $$;

-- ============ (٦) نسخة api_login القديمة (بدون 2FA/حد محاولات) ============
drop function if exists public.api_login(text, text, text, text);

-- ============ (٧) سجل التعديلات: منع الكتابة المباشرة ============
drop policy if exists audit_write on public.audit_log;

-- ============ (٨) الـPIN: حد للمحاولات ============
do $$
declare d text;
begin
  -- api_pin_login
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_pin_login' limit 1;
  if d is not null then
    d := regexp_replace(d, '^begin$',
      E'begin\n  if not public.auth_throttle(''pin:'' || coalesce(lower(trim(p_store_code)), ''sess''), 6, 15) then\n    return jsonb_build_object(''ok'', false, ''error'', ''too_many_attempts'', ''message'', ''محاولات PIN كتير غلط — استنى ربع ساعة وجرب تاني'');\n  end if;', 'n');
    d := replace(d, 'if not found then return jsonb_build_object(''ok'', false, ''error'', ''bad_pin'', ''message'', ''الـPIN غلط''); end if;',
      'if not found then perform public.auth_fail(''pin:'' || coalesce(lower(trim(p_store_code)), ''sess''), v_store.id); return jsonb_build_object(''ok'', false, ''error'', ''bad_pin'', ''message'', ''الـPIN غلط''); end if;');
    execute d;
  end if;
  -- api_verify_pin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_verify_pin' limit 1;
  if d is not null then
    d := regexp_replace(d, '^begin$',
      E'begin\n  if not public.auth_throttle(''pinv:'' || coalesce(public.current_store()::text, ''sess''), 6, 15) then\n    return jsonb_build_object(''ok'', false, ''error'', ''too_many_attempts'', ''message'', ''محاولات PIN كتير غلط — استنى ربع ساعة وجرب تاني'');\n  end if;', 'n');
    d := replace(d, 'if not found then return jsonb_build_object(''ok'', false, ''error'', ''bad_pin'', ''message'', ''الـPIN غلط''); end if;',
      'if not found then perform public.auth_fail(''pinv:'' || coalesce(public.current_store()::text, ''sess''), public.current_store()); return jsonb_build_object(''ok'', false, ''error'', ''bad_pin'', ''message'', ''الـPIN غلط''); end if;');
    execute d;
  end if;
  -- api_login_super
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_login_super' limit 1;
  if d is not null then
    d := regexp_replace(d, '^begin$',
      E'begin\n  if not public.auth_throttle(''admin:'' || lower(trim(p_username)), 8, 15) then\n    return jsonb_build_object(''ok'', false, ''error'', ''too_many_attempts'', ''message'', ''محاولات دخول كتير غلط — استنى ربع ساعة'');\n  end if;', 'n');
    d := replace(d, 'if not found or v_user.password_hash <> crypt(p_password, v_user.password_hash) then return',
      'if not found or v_user.password_hash <> crypt(p_password, v_user.password_hash) then perform public.auth_fail(''admin:'' || lower(trim(p_username)), null, ''admin''); return');
    execute d;
  end if;
  -- api_recovery_use
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_recovery_use' limit 1;
  if d is not null then
    d := regexp_replace(d, '^begin$',
      E'begin\n  if not public.auth_throttle(''rec:'' || lower(trim(coalesce(p_store_code, ''''))) || '':'' || lower(trim(p_username)), 8, 30) then\n    return jsonb_build_object(''ok'', false, ''error'', ''too_many_attempts'', ''message'', ''محاولات كتير — استنى نص ساعة'');\n  end if;', 'n');
    d := replace(d, 'if not found then return jsonb_build_object(''ok'', false, ''error'', ''bad_code'', ''message'', ''الكود غلط أو انتهت صلاحيته''); end if;',
      'if not found then perform public.auth_fail(''rec:'' || lower(trim(coalesce(p_store_code, ''''))) || '':'' || lower(trim(p_username)), v_user.store_id); return jsonb_build_object(''ok'', false, ''error'', ''bad_code'', ''message'', ''الكود غلط أو انتهت صلاحيته''); end if;');
    execute d;
  end if;
end $$;
