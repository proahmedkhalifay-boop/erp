-- 118: وردية بخانتين (درج/خزنة) + مصروفات الوردية + قيد العهدة للورديات القديمة
-- (١) حساب «الخزنة» مسموح في حركات الخزينة  (٢) أعمدة الدرج/الخزنة على الوردية
-- (٣) جدول مصروفات + دوال إنشاء/عرض بقيد محاسبي  (٤) ملخص وتقفيل بخانتين  (٥) backfill العهدة

-- ============ (١) السماح بحساب «الخزنة» ============
alter table public.cash_movements drop constraint if exists cash_movements_account_check;
alter table public.cash_movements add constraint cash_movements_account_check
  check (account = any (array['cash'::text, 'bank'::text, 'safe'::text]));

-- ============ (٢) أعمدة الوردية ============
alter table public.shifts add column if not exists counted_drawer numeric;
alter table public.shifts add column if not exists counted_safe numeric;
alter table public.shifts add column if not exists expected_drawer numeric;
alter table public.shifts add column if not exists expected_safe numeric;
alter table public.shifts add column if not exists diff_drawer numeric;
alter table public.shifts add column if not exists diff_safe numeric;

-- ============ (٣) جدول المصروفات ============
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  shift_id uuid references public.shifts(id) on delete set null,
  user_id uuid references public.app_users(id) on delete set null,
  expense_date timestamptz not null default now(),
  reason text not null,
  category text,
  amount numeric not null check (amount > 0),
  method text not null default 'drawer' check (method in ('drawer','safe','card')),
  account_id uuid references public.accounts(id) on delete set null,
  cost_center_id uuid references public.cost_centers(id) on delete set null,
  note text,
  journal_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists expenses_store_date on public.expenses(store_id, expense_date desc);
create index if not exists expenses_shift on public.expenses(shift_id);

alter table public.expenses enable row level security;
drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses for select using (
  store_id = public.current_store()
  and (public.can_manage() or user_id = public.current_user_id())
);
drop policy if exists expenses_write on public.expenses;
create policy expenses_write on public.expenses for all using (
  store_id = public.current_store() and (public.can_manage() or public.can_write_sales())
);

create or replace function public.api_expense_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := gen_random_uuid();
  v_shift uuid;
  v_amount numeric := coalesce((p->>'amount')::numeric, 0);
  v_method text := coalesce(nullif(p->>'method',''), 'drawer');
  v_acct text;
  v_reason text := nullif(btrim(coalesce(p->>'reason','')), '');
  v_period uuid; v_je uuid; v_exp_acc uuid; v_cash_acc uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.can_write_sales() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بتسجيل مصروف');
  end if;
  if v_reason is null then return jsonb_build_object('ok', false, 'error', 'reason', 'message', 'اكتب سبب المصروف'); end if;
  if v_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'amount', 'message', 'المبلغ لازم يكون أكبر من صفر'); end if;
  if v_method not in ('drawer','safe','card') then v_method := 'drawer'; end if;

  v_shift := coalesce(nullif(p->>'shift_id','')::uuid,
    (select id from public.shifts where store_id = v_store and user_id = public.current_user_id() and status = 'open' limit 1));
  v_period := public.open_period(v_store);
  v_acct := case v_method when 'safe' then 'safe' when 'card' then 'bank' else 'cash' end;

  insert into public.expenses(id, store_id, shift_id, user_id, expense_date, reason, category, amount, method, account_id, cost_center_id, note)
  values (v_id, v_store, v_shift, public.current_user_id(), coalesce((p->>'date')::timestamptz, now()),
          v_reason, nullif(p->>'category',''), v_amount, v_method,
          nullif(p->>'account_id','')::uuid, nullif(p->>'cost_center_id','')::uuid, nullif(p->>'note',''));

  insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, shift_id, account_id, cost_center_id)
  values (v_store, v_acct, 'out', v_amount, 'expenses', v_id, v_period, public.current_user_id(), v_reason, v_shift,
          nullif(p->>'account_id','')::uuid, nullif(p->>'cost_center_id','')::uuid);

  select id into v_exp_acc from public.coa_accounts where store_id = v_store and system_key = 'expense_default' limit 1;
  select id into v_cash_acc from public.coa_accounts where store_id = v_store and system_key = v_acct limit 1;
  if v_exp_acc is not null and v_cash_acc is not null then
    v_je := public.ledger_post(v_store, (now() at time zone 'Africa/Cairo')::date, 'expense', v_id,
      'مصروف: ' || v_reason,
      jsonb_build_array(
        jsonb_build_object('account','expense_default','debit', v_amount, 'memo', v_reason),
        jsonb_build_object('account', v_acct, 'credit', v_amount, 'memo', 'دفع مصروف')
      ), v_period);
    update public.expenses set journal_id = v_je where id = v_id;
  end if;

  return jsonb_build_object('ok', true, 'id', v_id, 'shift_id', v_shift, 'journal_id', v_je, 'method', v_method);
end $$;
grant execute on function public.api_expense_create(jsonb) to authenticated;

create or replace function public.api_expense_list(p_from date default null, p_to date default null, p_shift uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v jsonb; v_role text; v_me uuid := public.current_user_id();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select role into v_role from public.app_users where id = v_me;
  select coalesce(jsonb_agg(x order by (x->>'date') desc), '[]'::jsonb) into v from (
    select jsonb_build_object('id', e.id, 'date', e.expense_date, 'reason', e.reason, 'category', e.category,
      'amount', e.amount, 'method', e.method, 'shift_id', e.shift_id,
      'user', (select full_name from public.app_users where id = e.user_id),
      'note', e.note) as x
    from public.expenses e
    where e.store_id = v_store
      and (p_from is null or e.expense_date::date >= p_from)
      and (p_to is null or e.expense_date::date <= p_to)
      and (p_shift is null or e.shift_id = p_shift)
      and (v_role <> 'cashier' or e.user_id = v_me)
  ) q;
  return jsonb_build_object('ok', true, 'rows', v);
end $$;
grant execute on function public.api_expense_list(date, date, uuid) to authenticated;

-- ============ (٤) ملخص وتقفيل بخانتين ============
create or replace function public.api_shift_summary(p_shift_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_sales numeric := 0; v_returns numeric := 0; v_drawer_in numeric := 0; v_drawer_out numeric := 0;
  v_safe_in numeric := 0; v_safe_out numeric := 0;
  v_count int := 0; v_credit numeric := 0; v_role text; v_exp numeric := 0; v_exp_n int := 0;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select role into v_role from public.app_users where id = public.current_user_id();
  if v_role = 'cashier' and s.user_id <> public.current_user_id() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'الملخص ده لوردية كاشير تاني');
  end if;
  select coalesce(sum(total),0), count(*) into v_sales, v_count
    from public.sales where shift_id = s.id and status = 'posted';
  select coalesce(sum(total),0) into v_returns from public.returns
    where store_id = v_store and kind = 'sale' and status <> 'void'
      and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at);
  select coalesce(sum(total),0) into v_credit from public.sales
    where shift_id = s.id and status = 'posted' and due > 0;
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_drawer_in, v_drawer_out
    from public.cash_movements where shift_id = s.id and account = 'cash';
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_safe_in, v_safe_out
    from public.cash_movements where shift_id = s.id and account = 'safe';
  select coalesce(sum(amount),0), count(*) into v_exp, v_exp_n
    from public.expenses where shift_id = s.id;
  return jsonb_build_object('ok', true,
    'shift', to_jsonb(s),
    'sales_total', v_sales, 'sales_count', v_count, 'returns_total', v_returns,
    'credit_total', v_credit,
    'cash_in', v_drawer_in, 'cash_out', v_drawer_out,
    'safe_in', v_safe_in, 'safe_out', v_safe_out,
    'expenses_total', v_exp, 'expenses_count', v_exp_n,
    'expected_drawer', round(v_drawer_in - v_drawer_out, 2),
    'expected_safe', round(v_safe_in - v_safe_out, 2),
    'expected_cash', round(v_drawer_in - v_drawer_out, 2));
end $$;

create or replace function public.api_shift_close(p_shift_id uuid, p_counted_cash numeric, p_notes text default null, p_counted_safe numeric default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_din numeric := 0; v_dout numeric := 0; v_sin numeric := 0; v_sout numeric := 0;
  v_exp_drawer numeric; v_exp_safe numeric; v_period uuid;
  v_counted_drawer numeric := coalesce(p_counted_cash, 0);
  v_counted_safe numeric := coalesce(p_counted_safe, 0);
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if s.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'closed', 'message', 'الوردية مقفولة بالفعل'); end if;
  if not (s.user_id = public.current_user_id() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_din, v_dout from public.cash_movements where shift_id = s.id and account = 'cash';
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_sin, v_sout from public.cash_movements where shift_id = s.id and account = 'safe';
  v_exp_drawer := round(v_din - v_dout, 2);
  v_exp_safe := round(v_sin - v_sout, 2);

  update public.shifts set status='closed', closed_at=now(),
    expected_cash = v_exp_drawer, counted_cash = v_counted_drawer,
    difference = round(v_counted_drawer - v_exp_drawer, 2),
    expected_drawer = v_exp_drawer, expected_safe = v_exp_safe,
    counted_drawer = v_counted_drawer, counted_safe = v_counted_safe,
    diff_drawer = round(v_counted_drawer - v_exp_drawer, 2),
    diff_safe = round(v_counted_safe - v_exp_safe, 2),
    notes=p_notes, closed_by=public.current_user_id()
   where id = s.id;

  if coalesce(s.opening_float,0) > 0 then
    v_period := s.period_id;
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, shift_id)
    values (v_store, 'cash', 'out', s.opening_float, 'shifts', s.id, v_period, public.current_user_id(), 'إرجاع عهدة افتتاحية', s.id);
    perform public.ledger_post(v_store, (now() at time zone 'Africa/Cairo')::date, 'shift_float', s.id, 'إرجاع عهدة الوردية',
      jsonb_build_array(
        jsonb_build_object('account','cashier_float','debit', s.opening_float, 'memo','إرجاع عهدة الكاشير'),
        jsonb_build_object('account','cash','credit', s.opening_float, 'memo','إرجاع عهدة افتتاحية')
      ), v_period);
  end if;

  select * into s from public.shifts where id = p_shift_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s),
    'expected_drawer', v_exp_drawer, 'expected_safe', v_exp_safe,
    'counted_drawer', v_counted_drawer, 'counted_safe', v_counted_safe,
    'diff_drawer', round(v_counted_drawer - v_exp_drawer, 2),
    'diff_safe', round(v_counted_safe - v_exp_safe, 2),
    'expected_cash', v_exp_drawer, 'counted_cash', v_counted_drawer,
    'difference', round(v_counted_drawer - v_exp_drawer, 2));
end $$;
grant execute on function public.api_shift_close(uuid, numeric, text, numeric) to authenticated;

-- ============ (٥) backfill: قيد عهدة للورديات القديمة اللي اتقفلت من غير قيد فتح ============
do $$
declare r record; v_period uuid;
begin
  for r in
    select s.id, s.store_id, s.opening_float, s.opened_at, s.period_id
      from public.shifts s
     where coalesce(s.opening_float,0) > 0
       and not exists (select 1 from public.journal_entries j
                        where j.source = 'shift_float' and j.source_id = s.id and j.memo like 'عهدة افتتاحية%')
  loop
    v_period := r.period_id;
    perform public.ledger_post(r.store_id, r.opened_at::date, 'shift_float', r.id, 'عهدة افتتاحية للوردية',
      jsonb_build_array(
        jsonb_build_object('account','cash','debit', r.opening_float, 'memo','عهدة افتتاحية'),
        jsonb_build_object('account','cashier_float','credit', r.opening_float, 'memo','عهدة الكاشير')
      ), v_period);
  end loop;
end $$;
