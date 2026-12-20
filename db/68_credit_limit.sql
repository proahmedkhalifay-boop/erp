-- 68: سياسة حد الائتمان + سجل تنبيهات متكرر
alter table store_settings add column if not exists credit_policy text default 'warn';
alter table store_settings add column if not exists credit_remind_hours integer default 72;

create table if not exists credit_alerts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  amount numeric not null default 0,
  over_by numeric not null default 0,
  user_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists credit_alerts_store_cust_idx on credit_alerts(store_id, customer_id, created_at desc);
alter table credit_alerts enable row level security;

-- فحص حد الائتمان لعميل بمبلغ فاتورة آجلة
create or replace function public.api_credit_check(p_customer_id uuid, p_amount numeric default 0)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_cust record; v_due numeric; v_limit numeric;
        v_policy text; v_remind int; v_last timestamptz; v_should boolean;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select c.id, c.name, c.credit_limit into v_cust from customers c where c.id = p_customer_id and c.store_id = v_store;
  if v_cust.id is null then return jsonb_build_object('ok', true, 'has_customer', false); end if;
  select coalesce(sum(s.due),0) into v_due from sales s
   where s.customer_id = p_customer_id and s.store_id = v_store and s.status = 'posted' and s.due > 0;
  select coalesce(credit_policy,'warn'), coalesce(credit_remind_hours,72) into v_policy, v_remind
    from store_settings where store_id = v_store;
  v_policy := coalesce(v_policy,'warn');
  v_limit := coalesce(v_cust.credit_limit, 0);
  select max(created_at) into v_last from credit_alerts where store_id = v_store and customer_id = p_customer_id;
  v_should := v_last is null or v_last < now() - make_interval(hours => greatest(1, coalesce(v_remind,72)));
  return jsonb_build_object('ok', true, 'has_customer', true, 'policy', v_policy,
    'customer_name', v_cust.name, 'limit', round(v_limit,2), 'outstanding', round(v_due,2),
    'remaining', round(v_limit - v_due, 2),
    'amount', round(coalesce(p_amount,0),2),
    'over_by', round(greatest(0, v_due + coalesce(p_amount,0) - v_limit), 2),
    'over', (v_limit > 0 and v_due + coalesce(p_amount,0) > v_limit),
    'no_limit', (v_limit <= 0),
    'should_alert', v_should, 'last_alert_at', v_last, 'remind_hours', v_remind);
end $$;

-- تسجيل تنبيه (مش بيتكرر قبل مدة التذكير)
create or replace function public.api_credit_alert_log(p_customer_id uuid, p_amount numeric default 0, p_over_by numeric default 0)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_remind int; v_last timestamptz;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(credit_remind_hours,72) into v_remind from store_settings where store_id = v_store;
  select max(created_at) into v_last from credit_alerts where store_id = v_store and customer_id = p_customer_id;
  if v_last is not null and v_last >= now() - make_interval(hours => greatest(1, coalesce(v_remind,72))) then
    return jsonb_build_object('ok', true, 'logged', false, 'last_alert_at', v_last);
  end if;
  insert into credit_alerts(store_id, customer_id, amount, over_by, user_id)
  values (v_store, p_customer_id, coalesce(p_amount,0), coalesce(p_over_by,0), public.current_user_id());
  return jsonb_build_object('ok', true, 'logged', true);
end $$;

-- إضافة حد الائتمان وحالة التجاوز لقائمة المستحقات
create or replace function public.api_dues_list(p_type text default 'customer')
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v jsonb; v_policy text; v_remind int;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(credit_policy,'warn'), coalesce(credit_remind_hours,72) into v_policy, v_remind
    from store_settings where store_id = v_store;
  if p_type = 'customer' then
    select coalesce(jsonb_agg(x order by (x->>'due')::numeric desc), '[]'::jsonb) into v from (
      select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
        'due', round(coalesce(sum(s.due),0),2), 'docs', count(s.id) filter (where s.due > 0),
        'total', round(coalesce(sum(s.total),0),2), 'paid', round(coalesce(sum(s.paid),0),2),
        'credit_limit', round(coalesce(c.credit_limit,0),2),
        'over_limit', (coalesce(c.credit_limit,0) > 0 and coalesce(sum(s.due),0) > coalesce(c.credit_limit,0)),
        'over_by', round(greatest(0, coalesce(sum(s.due),0) - coalesce(c.credit_limit,0)),2)) as x
      from public.customers c
      left join public.sales s on s.customer_id = c.id and s.store_id = v_store and s.status = 'posted'
      where c.store_id = v_store
      group by c.id, c.name, c.phone, c.credit_limit
    ) q;
  else
    select coalesce(jsonb_agg(x order by (x->>'due')::numeric desc), '[]'::jsonb) into v from (
      select jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone,
        'due', round(coalesce(sum(p.due),0),2), 'docs', count(p.id) filter (where p.due > 0),
        'total', round(coalesce(sum(p.total),0),2), 'paid', round(coalesce(sum(p.paid),0),2),
        'credit_limit', 0, 'over_limit', false, 'over_by', 0) as x
      from public.suppliers s
      left join public.purchases p on p.supplier_id = s.id and p.store_id = v_store and p.status = 'posted'
      where s.store_id = v_store
      group by s.id, s.name, s.phone
    ) q;
  end if;
  return jsonb_build_object('ok', true, 'rows', v, 'policy', v_policy, 'remind_hours', v_remind);
end $$;

grant execute on function public.api_credit_check(uuid, numeric) to authenticated, anon;
grant execute on function public.api_credit_alert_log(uuid, numeric, numeric) to authenticated, anon;
