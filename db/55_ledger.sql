-- 55: شجرة الحسابات + القيود المزدوجة
-- شجرة قابلة للتعديل لكل محل + قيود يومية + ميزان مراجعة + قائمة مركز مالي
-- الجداول معزولة بالـRLS زي باقي النظام، والترحيل بيتم جوه نفس معاملة الحركة.

create table if not exists public.coa_accounts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text not null,
  name text not null,
  kind text not null check (kind in ('asset','liability','equity','revenue','expense')),
  parent_id uuid references public.coa_accounts(id) on delete set null,
  is_group boolean not null default false,
  system_key text,                      -- ربط الحساب بأنواع الحركات (cash, sales, cogs ...)
  opening_debit numeric not null default 0,
  opening_credit numeric not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, code)
);
create unique index if not exists coa_system_key_uq on public.coa_accounts(store_id, system_key) where system_key is not null;
create index if not exists coa_store_idx on public.coa_accounts(store_id, code);

create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  entry_no text not null,
  entry_date date not null default current_date,
  period_id uuid references public.periods(id) on delete set null,
  source text not null default 'manual',   -- sale|sale_return|purchase|purchase_return|voucher|expense|transfer|stocktake|depreciation|manual
  source_id uuid,
  memo text,
  total numeric not null default 0,
  created_by uuid references public.app_users(id),
  created_at timestamptz not null default now(),
  unique (store_id, entry_no)
);
create index if not exists je_store_date_idx on public.journal_entries(store_id, entry_date desc);
create index if not exists je_source_idx on public.journal_entries(store_id, source, source_id);

create table if not exists public.journal_lines (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  entry_id uuid not null references public.journal_entries(id) on delete cascade,
  account_id uuid not null references public.coa_accounts(id),
  debit numeric not null default 0,
  credit numeric not null default 0,
  memo text,
  cost_center_id uuid references public.cost_centers(id) on delete set null
);
create index if not exists jl_entry_idx on public.journal_lines(entry_id);
create index if not exists jl_account_idx on public.journal_lines(store_id, account_id);

alter table public.coa_accounts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_lines enable row level security;

drop policy if exists coa_read on public.coa_accounts;
create policy coa_read on public.coa_accounts for select using (store_id = public.current_store());
drop policy if exists coa_write on public.coa_accounts;
create policy coa_write on public.coa_accounts for all using (store_id = public.current_store() and public.can_manage())
  with check (store_id = public.current_store() and public.can_manage());

drop policy if exists je_read on public.journal_entries;
create policy je_read on public.journal_entries for select using (store_id = public.current_store());
drop policy if exists je_write on public.journal_entries;
create policy je_write on public.journal_entries for all using (store_id = public.current_store() and public.can_manage())
  with check (store_id = public.current_store() and public.can_manage());

drop policy if exists jl_read on public.journal_lines;
create policy jl_read on public.journal_lines for select using (store_id = public.current_store());
drop policy if exists jl_write on public.journal_lines;
create policy jl_write on public.journal_lines for all using (store_id = public.current_store() and public.can_manage())
  with check (store_id = public.current_store() and public.can_manage());

-- ============ الشجرة الافتراضية ============
create or replace function public.ledger_seed_chart(p_store uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_parent uuid;
begin
  if p_store is null then return; end if;

  insert into public.coa_accounts(store_id, code, name, kind, is_group) values
    (p_store,'1','الأصول','asset',true),
    (p_store,'2','الالتزامات','liability',true),
    (p_store,'3','حقوق الملكية','equity',true),
    (p_store,'4','الإيرادات','revenue',true),
    (p_store,'5','المصروفات','expense',true)
  on conflict (store_id, code) do nothing;

  -- أصول
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'asset', (select id from public.coa_accounts where store_id=p_store and code='1'), v.k
  from (values
    ('1101','النقدية بالخزينة','cash'),
    ('1102','النقدية بالبنك','bank'),
    ('1103','عملاء (مدينون)','ar'),
    ('1201','المخزون','inventory'),
    ('1301','أصول ثابتة','fixed_assets'),
    ('1302','مجمع الإهلاك','accum_depreciation')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- التزامات
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'liability', (select id from public.coa_accounts where store_id=p_store and code='2'), v.k
  from (values
    ('2101','موردين (دائنون)','ap'),
    ('2102','ضريبة قيمة مضافة مستحقة','vat'),
    ('2103','مرتبات مستحقة','salaries_payable')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- حقوق ملكية
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'equity', (select id from public.coa_accounts where store_id=p_store and code='3'), v.k
  from (values
    ('3101','رأس المال','capital'),
    ('3102','أرباح محتجزة','retained'),
    ('3103','رصيد افتتاحي','opening_equity')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- إيرادات
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'revenue', (select id from public.coa_accounts where store_id=p_store and code='4'), v.k
  from (values
    ('4101','المبيعات','sales'),
    ('4102','خصم مسموح به','sales_discount'),
    ('4103','مرتجع مبيعات','sales_returns'),
    ('4104','إيرادات أخرى','other_income')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- مصروفات
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'expense', (select id from public.coa_accounts where store_id=p_store and code='5'), v.k
  from (values
    ('5101','تكلفة المبيعات','cogs'),
    ('5102','مرتجع مشتريات','purchase_returns'),
    ('5103','مرتبات وأجور','salaries'),
    ('5104','إيجارات','rent'),
    ('5105','كهرباء ومياه','utilities'),
    ('5106','مصروف إهلاك','depreciation'),
    ('5199','مصروفات عمومية','expense_default')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;
end $$;

-- ============ محرّك الترحيل ============
-- p_lines: [{"account":"cash" | "<uuid>", "debit":0, "credit":0, "memo":"", "cost_center_id":null}, ...]
create or replace function public.ledger_post(
  p_store uuid, p_date date, p_source text, p_source_id uuid, p_memo text, p_lines jsonb,
  p_period uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := gen_random_uuid();
  v_no text;
  v_d numeric := 0; v_c numeric := 0;
  v_line jsonb; v_acc uuid; v_key text;
begin
  if p_store is null then raise exception 'ledger: no store'; end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then return null; end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_d := v_d + coalesce((v_line->>'debit')::numeric, 0);
    v_c := v_c + coalesce((v_line->>'credit')::numeric, 0);
  end loop;
  if round(v_d, 2) <> round(v_c, 2) then
    raise exception 'ledger: unbalanced entry (%) debit % vs credit %', p_source, v_d, v_c;
  end if;
  if round(v_d, 2) = 0 then return null; end if;

  v_no := coalesce(p_source, 'JE') || '-' || lpad(public.next_number(p_store, 'journal')::text, 5, '0');

  insert into public.journal_entries(id, store_id, entry_no, entry_date, period_id, source, source_id, memo, total, created_by)
  values (v_id, p_store, v_no, coalesce(p_date, current_date), coalesce(p_period, public.open_period(p_store)),
          coalesce(p_source,'manual'), p_source_id, p_memo, round(v_d,2), public.current_user_id());

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_key := v_line->>'account';
    if v_key ~* '^[0-9a-f]{8}-' then
      v_acc := v_key::uuid;
    else
      select id into v_acc from public.coa_accounts where store_id = p_store and system_key = v_key and active limit 1;
    end if;
    if v_acc is null then
      raise exception 'ledger: account not found for "%" in store %', v_key, p_store;
    end if;
    insert into public.journal_lines(store_id, entry_id, account_id, debit, credit, memo, cost_center_id)
    values (p_store, v_id, v_acc, round(coalesce((v_line->>'debit')::numeric,0),2),
            round(coalesce((v_line->>'credit')::numeric,0),2), v_line->>'memo',
            nullif(v_line->>'cost_center_id','')::uuid);
  end loop;
  return v_id;
end $$;

-- ============ تقارير ============
create or replace function public.api_trial_balance(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_rows jsonb; v_td numeric; v_tc numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() and not public.has_perm('reports.view') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select coalesce(jsonb_agg(x order by x->>'code'), '[]'::jsonb),
         coalesce(sum((x->>'debit')::numeric),0), coalesce(sum((x->>'credit')::numeric),0)
    into v_rows, v_td, v_tc
  from (
    select jsonb_build_object(
      'id', a.id, 'code', a.code, 'name', a.name, 'kind', a.kind,
      'opening', round(a.opening_debit - a.opening_credit, 2),
      'debit', coalesce(sum(l.debit), 0),
      'credit', coalesce(sum(l.credit), 0),
      'balance', round(a.opening_debit - a.opening_credit + coalesce(sum(l.debit),0) - coalesce(sum(l.credit),0), 2)
    ) as x
    from public.coa_accounts a
    left join public.journal_lines l on l.account_id = a.id
    left join public.journal_entries e on e.id = l.entry_id
      and e.entry_date between coalesce(p_from,'1900-01-01') and coalesce(p_to, current_date)
    where a.store_id = v_store and a.is_group = false
    group by a.id, a.code, a.name, a.kind, a.opening_debit, a.opening_credit
  ) s;
  return jsonb_build_object('ok', true, 'rows', v_rows,
    'total_debit', v_td, 'total_credit', v_tc, 'balanced', round(v_td,2) = round(v_tc,2));
end $$;

create or replace function public.api_balance_sheet(p_asof date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() and not public.has_perm('reports.view') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  with bal as (
    select a.kind,
           round(sum(a.opening_debit - a.opening_credit), 2) as opening,
           round(coalesce(sum(l.debit),0), 2) as dr,
           round(coalesce(sum(l.credit),0), 2) as cr
    from public.coa_accounts a
    left join public.journal_lines l on l.account_id = a.id
    left join public.journal_entries e on e.id = l.entry_id and e.entry_date <= coalesce(p_asof, current_date)
    where a.store_id = v_store and a.is_group = false
    group by a.kind
  ), calc as (
    select kind, round(opening + dr - cr, 2) as amount from bal
  )
  select jsonb_build_object(
    'assets',      coalesce((select amount from calc where kind='asset'),0),
    'liabilities', coalesce(-(select amount from calc where kind='liability'),0),
    'equity',      coalesce(-(select amount from calc where kind='equity'),0),
    'revenue',     coalesce(-(select amount from calc where kind='revenue'),0),
    'expense',     coalesce((select amount from calc where kind='expense'),0)
  ) into v;
  v := v || jsonb_build_object(
    'net_profit', round((v->>'revenue')::numeric - (v->>'expense')::numeric, 2));
  v := v || jsonb_build_object(
    'equity_total', round((v->>'equity')::numeric + (v->>'net_profit')::numeric, 2),
    'balanced', round((v->>'assets')::numeric,2) =
                round((v->>'liabilities')::numeric + (v->>'equity')::numeric + (v->>'net_profit')::numeric, 2));
  return jsonb_build_object('ok', true) || v;
end $$;

grant execute on function public.api_trial_balance(date, date) to authenticated;
grant execute on function public.api_balance_sheet(date) to authenticated;

-- تفعيل الشجرة للمحلات الموجودة
do $$ declare s record; begin
  for s in select id from public.stores where deleted_at is null loop
    perform public.ledger_seed_chart(s.id);
  end loop;
end $$;
