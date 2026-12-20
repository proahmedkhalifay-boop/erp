-- 51: حساب المالك (تغيير اليوزر/الباسورد + كود استعادة) + سجل اشتراكات المحلات
alter table public.stores add column if not exists owner_email text;
alter table public.stores add column if not exists owner_phone text;
alter table public.stores add column if not exists sub_start date;
alter table public.stores add column if not exists sub_end date;
alter table public.stores add column if not exists sub_price numeric(12,2) default 0;
alter table public.stores add column if not exists support_status text default 'ok';   -- ok | pending | late
alter table public.stores add column if not exists support_notes text;

create table if not exists public.password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  code text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.password_resets enable row level security;
drop policy if exists pr_all on public.password_resets;
create policy pr_all on public.password_resets for all using (
  public.is_super() or user_id = public.current_user_id());

-- تغيير اسم المستخدم/الباسورد بتأكيد الباسورد الحالي
create or replace function public.api_account_update(p_current_password text, p_new_username text default null, p_new_password text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := public.current_user_id(); v_user public.app_users;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into v_user from public.app_users where id = v_uid;
  if v_user.password_hash <> crypt(coalesce(p_current_password,''), v_user.password_hash) then
    return jsonb_build_object('ok', false, 'error', 'bad_password', 'message', 'كلمة السر الحالية غلط');
  end if;
  if p_new_username is not null and trim(p_new_username) <> '' then
    if exists (select 1 from public.app_users where store_id is not distinct from v_user.store_id
                and lower(username) = lower(trim(p_new_username)) and id <> v_uid and deleted_at is null) then
      return jsonb_build_object('ok', false, 'error', 'taken', 'message', 'الاسم ده مستخدم بالفعل');
    end if;
    update public.app_users set username = trim(p_new_username), updated_at = now() where id = v_uid;
  end if;
  if p_new_password is not null and length(p_new_password) >= 8 then
    update public.app_users set password_hash = crypt(p_new_password, gen_salt('bf')), updated_at = now() where id = v_uid;
  elsif p_new_password is not null and p_new_password <> '' then
    return jsonb_build_object('ok', false, 'error', 'weak', 'message', 'كلمة السر لازم ٨ حروف على الأقل');
  end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.api_account_update(text, text, text) to authenticated;

-- كود استعادة (لمالك التطبيق أو مدير المحل) — يظهر مرة واحدة لصاحبه
create or replace function public.api_recovery_code()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public.current_user_id(); v_code text;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  v_code := lpad(floor(random()*1000000)::text, 6, '0');
  insert into public.password_resets(user_id, code, expires_at) values (v_uid, v_code, now() + interval '30 minutes');
  return jsonb_build_object('ok', true, 'code', v_code, 'expires_in_minutes', 30);
end $$;
grant execute on function public.api_recovery_code() to authenticated;

-- استخدام كود الاستعادة من صفحة الدخول (بدون جلسة)
create or replace function public.api_recovery_use(p_store_code text, p_username text, p_code text, p_new_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_user public.app_users; v_reset public.password_resets;
begin
  if length(coalesce(p_new_password,'')) < 8 then
    return jsonb_build_object('ok', false, 'error', 'weak', 'message', 'كلمة السر الجديدة لازم ٨ حروف على الأقل');
  end if;
  if coalesce(trim(p_store_code),'') = '' then
    select * into v_user from public.app_users where store_id is null and lower(username) = lower(trim(p_username)) and deleted_at is null;
  else
    select u.* into v_user from public.app_users u join public.stores s on s.id = u.store_id
     where lower(s.code) = lower(trim(p_store_code)) and lower(u.username) = lower(trim(p_username)) and u.deleted_at is null;
  end if;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'مفيش حساب بالبيانات دي'); end if;
  select * into v_reset from public.password_resets
   where user_id = v_user.id and code = trim(p_code) and used_at is null and expires_at > now()
   order by created_at desc limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'bad_code', 'message', 'الكود غلط أو انتهت صلاحيته'); end if;
  update public.app_users set password_hash = crypt(p_new_password, gen_salt('bf')), updated_at = now() where id = v_user.id;
  update public.password_resets set used_at = now() where id = v_reset.id;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.api_recovery_use(text, text, text, text) to anon, authenticated;

-- ملخص اشتراكات المحلات للمالك
create or replace function public.api_admin_stores_summary()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_rows jsonb; v_count int; v_active int; v_expiring int; v_expired int; v_revenue numeric;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select count(*),
         count(*) filter (where coalesce(sub_end, subscription_end, current_date + 3650) >= current_date + 30),
         count(*) filter (where coalesce(sub_end, subscription_end) is not null and coalesce(sub_end, subscription_end) >= current_date and coalesce(sub_end, subscription_end) < current_date + 30),
         count(*) filter (where coalesce(sub_end, subscription_end) is not null and coalesce(sub_end, subscription_end) < current_date),
         coalesce(sum(coalesce(sub_price,0)),0)
    into v_count, v_active, v_expiring, v_expired, v_revenue
    from public.stores where deleted_at is null;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'code', s.code, 'name', s.name, 'owner_name', s.owner_name,
      'owner_email', s.owner_email, 'owner_phone', coalesce(s.owner_phone, s.phone),
      'sub_start', s.sub_start, 'sub_end', coalesce(s.sub_end, s.subscription_end),
      'sub_price', s.sub_price, 'status', s.status,
      'support_status', s.support_status, 'support_notes', s.support_notes,
      'days_left', coalesce(s.sub_end, s.subscription_end) - current_date,
      'users', (select count(*) from public.app_users u where u.store_id = s.id and u.deleted_at is null))
    order by coalesce(s.sub_end, s.subscription_end) nulls last, s.name), '[]'::jsonb)
    into v_rows from public.stores s where s.deleted_at is null;
  return jsonb_build_object('ok', true, 'rows', v_rows, 'count', v_count,
    'active', v_active, 'expiring', v_expiring, 'expired', v_expired, 'revenue', v_revenue);
end $$;
grant execute on function public.api_admin_stores_summary() to authenticated;

create or replace function public.api_admin_store_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id','')::uuid;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  if v_id is null then return jsonb_build_object('ok', false, 'error', 'no_id'); end if;
  update public.stores set
    name = coalesce(nullif(p->>'name',''), name),
    owner_name = nullif(p->>'owner_name',''),
    owner_email = nullif(p->>'owner_email',''),
    owner_phone = nullif(p->>'owner_phone',''),
    phone = coalesce(nullif(p->>'owner_phone',''), phone),
    sub_start = nullif(p->>'sub_start','')::date,
    sub_end = nullif(p->>'sub_end','')::date,
    subscription_end = nullif(p->>'sub_end','')::date,
    sub_price = coalesce(nullif(p->>'sub_price','')::numeric, 0),
    support_status = coalesce(nullif(p->>'support_status',''), support_status),
    support_notes = p->>'support_notes',
    status = coalesce(nullif(p->>'status',''), status),
    updated_at = now()
   where id = v_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
grant execute on function public.api_admin_store_save(jsonb) to authenticated;
