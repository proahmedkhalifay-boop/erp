-- 79: باقات واشتراكات المحل: فترات + مدفوعات + سجل دعم فني
create table if not exists public.store_subscriptions(
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  plan_name text,
  start_date date not null default current_date,
  end_date date,
  price numeric not null default 0,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid
);
create table if not exists public.subscription_payments(
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  subscription_id uuid references public.store_subscriptions(id) on delete cascade,
  amount numeric not null default 0,
  paid_on date not null default current_date,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid
);
create table if not exists public.support_log(
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  log_date date not null default current_date,
  kind text not null default 'included',
  amount numeric not null default 0,
  note text,
  subscription_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid
);
alter table public.stores add column if not exists plan_name text;
alter table public.store_subscriptions enable row level security;
alter table public.subscription_payments enable row level security;
alter table public.support_log enable row level security;

-- فترة مبدئية للمحلات الموجودة
insert into public.store_subscriptions(store_id, plan_name, start_date, end_date, price, note)
select s.id, coalesce(s.plan_name, (select p.name from public.plans p where p.id = s.plan_id), 'الباقة الحالية'),
       coalesce(s.sub_start, current_date), coalesce(s.sub_end, s.subscription_end), coalesce(s.sub_price,0), 'فترة مبدئية'
  from public.stores s
 where s.deleted_at is null and not exists (select 1 from public.store_subscriptions x where x.store_id = s.id);
update public.stores s set plan_name = x.plan_name
  from (select distinct on (store_id) store_id, plan_name from public.store_subscriptions order by store_id, start_date desc) x
 where x.store_id = s.id and s.plan_name is null;

create or replace function public.api_store_detail(p_store uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_s public.stores; v_cur public.store_subscriptions; v_periods jsonb; v_support jsonb; v_pays jsonb;
  v_price numeric := 0; v_paid numeric := 0;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select * into v_s from public.stores where id = p_store and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;

  select * into v_cur from public.store_subscriptions where store_id = p_store
   order by (end_date is null) , end_date desc, start_date desc limit 1;

  select coalesce(sum(price),0) into v_price from public.store_subscriptions where store_id = p_store;
  select coalesce(sum(amount),0) into v_paid from public.subscription_payments where store_id = p_store;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'plan_name', x.plan_name, 'start_date', x.start_date,
      'end_date', x.end_date, 'price', x.price, 'note', x.note,
      'paid', coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id),0),
      'remaining', x.price - coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id),0))
      order by x.start_date desc), '[]'::jsonb)
    into v_periods from public.store_subscriptions x where x.store_id = p_store;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'note', p.note,
      'subscription_id', p.subscription_id) order by p.paid_on desc), '[]'::jsonb)
    into v_pays from public.subscription_payments p where p.store_id = p_store;

  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'log_date', l.log_date, 'kind', l.kind, 'amount', l.amount,
      'note', l.note, 'subscription_id', l.subscription_id) order by l.log_date desc, l.created_at desc), '[]'::jsonb)
    into v_support from public.support_log l where l.store_id = p_store;

  return jsonb_build_object('ok', true,
    'store', jsonb_build_object('id', v_s.id, 'code', v_s.code, 'name', v_s.name, 'owner_name', v_s.owner_name,
       'owner_phone', coalesce(v_s.owner_phone, v_s.phone), 'owner_email', v_s.owner_email,
       'status', v_s.status, 'plan_name', coalesce(v_s.plan_name, v_cur.plan_name),
       'support_notes', v_s.support_notes, 'support_status', v_s.support_status),
    'current', case when v_cur.id is null then null else jsonb_build_object(
       'id', v_cur.id, 'plan_name', v_cur.plan_name, 'start_date', v_cur.start_date, 'end_date', v_cur.end_date,
       'price', v_cur.price, 'days_left', (v_cur.end_date - current_date),
       'paid', coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = v_cur.id),0),
       'remaining', v_cur.price - coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = v_cur.id),0)) end,
    'periods', v_periods, 'payments', v_pays, 'support', v_support,
    'totals', jsonb_build_object('price', v_price, 'paid', v_paid, 'remaining', v_price - v_paid));
end $$;

create or replace function public.api_store_subscription_save(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := nullif(p->>'store_id','')::uuid; v_id uuid := nullif(p->>'id','')::uuid;
  v_start date := coalesce(nullif(p->>'start_date','')::date, current_date);
  v_end date := nullif(p->>'end_date','')::date;
  v_price numeric := coalesce((p->>'price')::numeric, 0);
  v_plan text := nullif(trim(p->>'plan_name'), '');
  v_first numeric := coalesce((p->>'initial_payment')::numeric, 0);
  v_s public.stores;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select * into v_s from public.stores where id = v_store and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'المحل مش موجود'); end if;
  if v_plan is null then return jsonb_build_object('ok', false, 'error', 'no_plan', 'message', 'اكتب اسم الباقة'); end if;
  if v_end is not null and v_end < v_start then
    return jsonb_build_object('ok', false, 'error', 'bad_range', 'message', 'تاريخ النهاية قبل البداية');
  end if;

  if v_id is null then
    insert into public.store_subscriptions(store_id, plan_name, start_date, end_date, price, note, created_by)
    values (v_store, v_plan, v_start, v_end, v_price, p->>'note', public.current_user_id())
    returning id into v_id;
  else
    update public.store_subscriptions set plan_name = v_plan, start_date = v_start, end_date = v_end,
      price = v_price, note = coalesce(p->>'note', note)
     where id = v_id and store_id = v_store;
  end if;

  if v_first > 0 then
    insert into public.subscription_payments(store_id, subscription_id, amount, paid_on, note, created_by)
    values (v_store, v_id, v_first, coalesce(nullif(p->>'paid_on','')::date, current_date), 'دفعة مع التسجيل', public.current_user_id());
  end if;

  -- الفترة الأحدث هي اللي تظهر في السجل والملخص
  update public.stores set plan_name = v_plan, sub_start = v_start, sub_end = v_end,
    subscription_end = v_end, sub_price = v_price, updated_at = now()
   where id = v_store and v_start >= coalesce((select max(start_date) from public.store_subscriptions where store_id = v_store and id <> v_id), v_start);

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_store_payment_add(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := nullif(p->>'store_id','')::uuid; v_amount numeric := coalesce((p->>'amount')::numeric,0); v_id uuid;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  if v_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount', 'message', 'اكتب مبلغ أكبر من صفر'); end if;
  insert into public.subscription_payments(store_id, subscription_id, amount, paid_on, note, created_by)
  values (v_store, nullif(p->>'subscription_id','')::uuid, v_amount,
          coalesce(nullif(p->>'paid_on','')::date, current_date), p->>'note', public.current_user_id())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_support_add(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := nullif(p->>'store_id','')::uuid; v_kind text := coalesce(nullif(p->>'kind',''), 'included'); v_id uuid;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  insert into public.support_log(store_id, log_date, kind, amount, note, subscription_id, created_by)
  values (v_store, coalesce(nullif(p->>'log_date','')::date, current_date), v_kind,
          case when v_kind = 'included' then 0 else coalesce((p->>'amount')::numeric,0) end,
          p->>'note', nullif(p->>'subscription_id','')::uuid, public.current_user_id())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_admin_stores_summary()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_rows jsonb; v_count int; v_active int; v_expiring int; v_expired int; v_revenue numeric; v_paid numeric;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select count(*),
         count(*) filter (where coalesce(sub_end, subscription_end, current_date + 3650) >= current_date + 30),
         count(*) filter (where coalesce(sub_end, subscription_end) is not null and coalesce(sub_end, subscription_end) >= current_date and coalesce(sub_end, subscription_end) < current_date + 30),
         count(*) filter (where coalesce(sub_end, subscription_end) is not null and coalesce(sub_end, subscription_end) < current_date)
    into v_count, v_active, v_expiring, v_expired
    from public.stores where deleted_at is null;
  select coalesce(sum(price),0), coalesce(sum(paid),0) into v_revenue, v_paid from (
    select x.price, coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id),0) paid
      from public.store_subscriptions x join public.stores s on s.id = x.store_id and s.deleted_at is null) t;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'code', s.code, 'name', s.name, 'owner_name', s.owner_name,
      'owner_email', s.owner_email, 'owner_phone', coalesce(s.owner_phone, s.phone),
      'sub_start', s.sub_start, 'sub_end', coalesce(s.sub_end, s.subscription_end),
      'sub_price', coalesce((select x.price from public.store_subscriptions x where x.store_id = s.id order by x.start_date desc limit 1), s.sub_price),
      'plan_name', coalesce(s.plan_name, (select x.plan_name from public.store_subscriptions x where x.store_id = s.id order by x.start_date desc limit 1)),
      'paid', coalesce((select sum(p.amount) from public.subscription_payments p where p.store_id = s.id),0),
      'remaining', coalesce((select sum(x.price) from public.store_subscriptions x where x.store_id = s.id),0)
                   - coalesce((select sum(p.amount) from public.subscription_payments p where p.store_id = s.id),0),
      'support_open', (select count(*) from public.support_log l where l.store_id = s.id and l.kind = 'paid' and l.amount = 0),
      'status', s.status,
      'support_status', s.support_status, 'support_notes', s.support_notes,
      'days_left', coalesce(s.sub_end, s.subscription_end) - current_date,
      'users', (select count(*) from public.app_users u where u.store_id = s.id and u.deleted_at is null))
    order by coalesce(s.sub_end, s.subscription_end) nulls last, s.name), '[]'::jsonb)
    into v_rows from public.stores s where s.deleted_at is null;

  return jsonb_build_object('ok', true, 'rows', v_rows, 'count', v_count,
    'active', v_active, 'expiring', v_expiring, 'expired', v_expired,
    'revenue', v_revenue, 'collected', v_paid, 'remaining', v_revenue - v_paid);
end $$;

grant execute on function public.api_store_detail(uuid) to authenticated, anon;
grant execute on function public.api_store_subscription_save(jsonb) to authenticated, anon;
grant execute on function public.api_store_payment_add(jsonb) to authenticated, anon;
grant execute on function public.api_support_add(jsonb) to authenticated, anon;
