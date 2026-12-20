-- 77: حذف محل بالكامل (للمالك الأعلى) + تعطيل/تفعيل + سجل عمليات المنصة
create table if not exists public.platform_events (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  action text not null,
  store_ref text,
  store_name text,
  by_user uuid,
  detail jsonb
);
alter table public.platform_events enable row level security;
drop policy if exists platform_events_super_read on public.platform_events;
create policy platform_events_super_read on public.platform_events
  for select using (public.is_super());

-- تعطيل / تفعيل محل
create or replace function public.api_admin_store_set_status(p_store uuid, p_status text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v public.stores;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if p_status not in ('active','suspended','trial') then
    return jsonb_build_object('ok', false, 'error', 'bad_status', 'message', 'حالة غير معروفة');
  end if;
  select * into v from public.stores where id = p_store and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'المحل مش موجود'); end if;

  update public.stores set status = p_status, updated_at = now() where id = p_store;
  if p_status = 'suspended' then
    delete from public.sessions where store_id = p_store;  -- يقفل أي جلسة مفتوحة
  end if;

  insert into public.platform_events(action, store_ref, store_name, by_user, detail)
  values (case when p_status = 'suspended' then 'store_suspend' else 'store_activate' end,
          v.code, v.name, public.current_user_id(), jsonb_build_object('from', v.status, 'to', p_status));

  insert into public.audit_log(store_id, user_id, action, table_name, row_id, before, after)
  values (p_store, public.current_user_id(),
          case when p_status = 'suspended' then 'store_suspend' else 'store_activate' end,
          'stores', p_store, jsonb_build_object('status', v.status), jsonb_build_object('status', p_status));

  return jsonb_build_object('ok', true, 'status', p_status, 'store', v.code);
end $$;

-- حذف محل نهائي: لازم يكتب كود المحل بنفسه
create or replace function public.api_admin_store_delete(p_store uuid, p_code text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v public.stores; t record; v_pass int; n int; v_left jsonb := '{}'::jsonb; v_rows bigint := 0; x bigint;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select * into v from public.stores where id = p_store and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'المحل مش موجود'); end if;
  if lower(trim(coalesce(p_code,''))) <> lower(trim(v.code)) then
    return jsonb_build_object('ok', false, 'error', 'code_mismatch', 'message', 'كود المحل اللي كتبته مش مطابق');
  end if;

  -- ٣ دورات: الأولاد قبل الآباء، وأي قيد علاقات بيتحل في الدورة اللي بعدها
  for v_pass in 1..3 loop
    for t in select c.table_name from information_schema.columns c
              where c.table_schema = 'public' and c.column_name = 'store_id' and c.table_name <> 'stores'
              order by c.table_name loop
      begin
        execute format('delete from public.%I where store_id = $1', t.table_name) using p_store;
        get diagnostics x = row_count; v_rows := v_rows + x;
      exception when others then null;
      end;
    end loop;
  end loop;

  delete from public.stores where id = p_store;

  -- فحص الصفوف اليتيمة
  for t in select c.table_name from information_schema.columns c
            where c.table_schema = 'public' and c.column_name = 'store_id' and c.table_name <> 'stores'
            order by c.table_name loop
    execute format('select count(*) from public.%I where store_id = $1', t.table_name) into n using p_store;
    if n > 0 then v_left := v_left || jsonb_build_object(t.table_name, n); end if;
  end loop;

  insert into public.platform_events(action, store_ref, store_name, by_user, detail)
  values ('store_delete', v.code, v.name, public.current_user_id(),
          jsonb_build_object('rows_deleted', v_rows, 'leftovers', v_left, 'users', (select count(*) from public.app_users where store_id = p_store)));

  return jsonb_build_object('ok', true, 'deleted', v.code, 'rows_deleted', v_rows, 'leftovers', v_left);
end $$;

grant execute on function public.api_admin_store_set_status(uuid, text) to authenticated, anon;
grant execute on function public.api_admin_store_delete(uuid, text) to authenticated, anon;
