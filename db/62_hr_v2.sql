-- 62: قواعد المرتبات النهائية — نوع المرتب (يومي/أسبوعي/شهري)، حضور بسيط، سلف من سند الصرف، كشف حساب
alter table public.employees add column if not exists salary_type text not null default 'monthly';
alter table public.employees drop constraint if exists employees_salary_type_chk;
alter table public.employees add constraint employees_salary_type_chk check (salary_type in ('daily','weekly','monthly'));
alter table public.payroll_items add column if not exists salary_type text;
alter table public.payroll_items add column if not exists gross numeric not null default 0;
alter table public.payroll_items add column if not exists days_present int not null default 0;
alter table public.payroll_items add column if not exists advance_deduction numeric not null default 0;

-- حساب سلف الموظفين (أصل) لكل محل
insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
select s.id, '1104', 'سلف الموظفين', 'asset',
       (select id from public.coa_accounts where store_id = s.id and code = '1'), 'employee_advances'
from public.stores s where s.deleted_at is null
on conflict (store_id, code) do nothing;

-- سند صرف لموظف = سلفة: مدين سلف الموظفين / دائن الخزينة
create or replace function public.api_post_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store(); v_lines jsonb := '[]'::jsonb;
  v_kind text := coalesce(p->>'kind','receipt'); v_amount numeric := coalesce((p->>'amount')::numeric,0);
  v_party text := coalesce(p->>'party_type','other');
  v_cash text := case when coalesce(p->>'mode','cash') in ('bank','card','visa') then 'bank' else 'cash' end;
begin
  r := public.api_post_voucher_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or v_amount <= 0 then return r; end if;
  if v_kind = 'receipt' then
    v_lines := v_lines || jsonb_build_object('account', v_cash, 'debit', v_amount, 'memo','قبض');
    v_lines := v_lines || jsonb_build_object('account',
      case when v_party = 'customer' then 'ar' when v_party = 'supplier' then 'ap' else 'other_income' end,
      'credit', v_amount, 'memo', 'سند قبض');
  else
    v_lines := v_lines || jsonb_build_object('account',
      case when v_party = 'supplier' then 'ap' when v_party = 'customer' then 'ar'
           when v_party = 'employee' then 'employee_advances' else 'expense_default' end,
      'debit', v_amount, 'memo', case when v_party = 'employee' then 'سلفة موظف' else 'سند صرف' end);
    v_lines := v_lines || jsonb_build_object('account', v_cash, 'credit', v_amount, 'memo','صرف');
  end if;
  perform public.ledger_post(v_store, current_date, 'voucher', (r->>'voucher_id')::uuid,
    'سند ' || coalesce(r->>'voucher_no',''), v_lines);
  return r;
end $$;
grant execute on function public.api_post_voucher(jsonb) to authenticated;

-- رصيد سلف الموظف = سلف مصروفة − مسدد من المسيرات
create or replace function public.employee_advance_balance(p_store uuid, p_emp uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select round(
    coalesce((select sum(amount) from public.vouchers where store_id = p_store and kind = 'payment'
              and party_type = 'employee' and party_id = p_emp and coalesce(status,'posted') <> 'void'), 0)
    - coalesce((select sum(advance_deduction) from public.payroll_items where store_id = p_store and employee_id = p_emp), 0)
  , 2)
$$;

-- مسير الرواتب حسب نوع المرتب
create or replace function public.api_payroll_prepare(p_month date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store(); v_month date := date_trunc('month', coalesce(p_month,current_date))::date;
  v_run uuid; e record; v_cfg jsonb; v_work_days numeric; v_present int; v_absent int; v_weeks int;
  v_gross numeric; v_abs_ded numeric; v_adv numeric; v_adv_ded numeric; v_net numeric; v_auto boolean;
  v_total numeric := 0; v_count int := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  v_cfg := public.hr_cfg(v_store);
  v_work_days := coalesce((v_cfg->>'work_days')::numeric, 26);
  v_auto := coalesce((v_cfg->>'auto_advance_deduct')::boolean, true);

  select id into v_run from public.payroll_runs where store_id = v_store and month = v_month;
  if v_run is not null and (select status from public.payroll_runs where id = v_run) = 'posted' then
    return jsonb_build_object('ok', false, 'error', 'posted', 'message', 'المسير مرحّل بالفعل');
  end if;
  if v_run is null then
    insert into public.payroll_runs(store_id, month) values (v_store, v_month) returning id into v_run;
  else
    delete from public.payroll_items where run_id = v_run;
  end if;

  for e in select * from public.employees where store_id = v_store and active loop
    select count(*) filter (where status = 'present'), count(*) filter (where status = 'absent')
      into v_present, v_absent
      from public.attendance
     where store_id = v_store and employee_id = e.id
       and day >= v_month and day < (v_month + interval '1 month');
    select count(distinct date_trunc('week', day)) into v_weeks
      from public.attendance
     where store_id = v_store and employee_id = e.id and status = 'present'
       and day >= v_month and day < (v_month + interval '1 month');

    if e.salary_type = 'daily' then
      v_gross := round(e.basic_salary * v_present, 2);       -- باليوم: عدد أيام الحضور × قيمة اليوم
      v_abs_ded := 0;                                        -- الغياب معناه إن اليوم مش مدفوع
    elsif e.salary_type = 'weekly' then
      v_gross := round(e.basic_salary * v_weeks, 2);         -- بالأسبوع: عدد الأسابيع اللي حضر فيها
      v_abs_ded := 0;
    else
      v_gross := e.basic_salary;                             -- بالشهر: ثابت
      v_abs_ded := round((e.basic_salary / greatest(v_work_days,1)) * v_absent, 2);
    end if;

    v_adv := public.employee_advance_balance(v_store, e.id);
    v_adv_ded := 0;
    if v_auto and v_adv > 0 then
      v_adv_ded := least(v_adv, greatest(round(v_gross + e.allowances - e.other_deductions - v_abs_ded, 2), 0));
    end if;
    v_net := round(v_gross + e.allowances - e.other_deductions - v_abs_ded - v_adv_ded, 2);

    insert into public.payroll_items(store_id, run_id, employee_id, basic, allowances, deductions,
      absence_days, absence_deduction, insurance, net, salary_type, gross, days_present, advance_deduction)
    values (v_store, v_run, e.id, e.basic_salary, e.allowances, e.other_deductions,
      v_absent, v_abs_ded, 0, v_net, e.salary_type, v_gross, v_present, v_adv_ded);
    v_total := v_total + v_net; v_count := v_count + 1;
  end loop;
  update public.payroll_runs set total = v_total where id = v_run;
  return jsonb_build_object('ok', true, 'run_id', v_run, 'month', v_month, 'employees', v_count, 'total', v_total);
end $$;

-- ترحيل المسير: مصروف مرتبات / مستحق للموظفين / تسوية السلف
create or replace function public.api_payroll_post(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); r public.payroll_runs;
  v_exp numeric; v_net numeric; v_adv numeric; v_je uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select * into r from public.payroll_runs where id = p_run and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if r.status = 'posted' then return jsonb_build_object('ok', false, 'error', 'already'); end if;
  select coalesce(sum(gross + allowances - deductions - absence_deduction),0),
         coalesce(sum(net),0), coalesce(sum(advance_deduction),0)
    into v_exp, v_net, v_adv from public.payroll_items where run_id = r.id;
  v_je := public.ledger_post(v_store, r.month, 'payroll', r.id, 'مسير رواتب ' || to_char(r.month,'YYYY-MM'),
    jsonb_build_array(
      jsonb_build_object('account','salaries','debit',v_exp,'memo','مرتبات الشهر'),
      jsonb_build_object('account','salaries_payable','credit',v_net,'memo','صافي المستحق للموظفين'),
      jsonb_build_object('account','employee_advances','credit',v_adv,'memo','خصم سلف من المرتب')));
  update public.payroll_runs set status = 'posted', journal_entry_id = v_je where id = r.id;
  return jsonb_build_object('ok', true, 'journal_entry_id', v_je);
end $$;

-- كشف حساب موظف: مرتبات + سلف + الباقي
create or replace function public.api_employee_statement(p_employee uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_emp public.employees; v_rows jsonb; v_adv numeric; v_paid numeric; v_bal numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into v_emp from public.employees where id = p_employee and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select coalesce(jsonb_agg(x order by x->>'date' desc), '[]'::jsonb) into v_rows from (
    select jsonb_build_object('date', to_char(r.month,'YYYY-MM') || '-01', 'kind', 'مرتب',
      'desc', 'مسير رواتب ' || to_char(r.month,'YYYY-MM'),
      'debit', i.net, 'credit', 0) as x
      from public.payroll_items i join public.payroll_runs r on r.id = i.run_id
     where i.store_id = v_store and i.employee_id = p_employee and r.status = 'posted'
    union all
    select jsonb_build_object('date', to_char(v.voucher_date,'YYYY-MM-DD'), 'kind', 'سلفة',
      'desc', coalesce(v.note, 'سند صرف ' || v.voucher_no),
      'debit', 0, 'credit', v.amount) as x
      from public.vouchers v
     where v.store_id = v_store and v.kind = 'payment' and v.party_type = 'employee'
       and v.party_id = p_employee and coalesce(v.status,'posted') <> 'void'
  ) s;
  select coalesce(sum(amount),0) into v_adv from public.vouchers
   where store_id = v_store and kind = 'payment' and party_type = 'employee'
     and party_id = p_employee and coalesce(status,'posted') <> 'void';
  select coalesce(sum(i.net),0) into v_paid from public.payroll_items i
    join public.payroll_runs r on r.id = i.run_id
   where i.store_id = v_store and i.employee_id = p_employee and r.status = 'posted';
  v_bal := round(v_adv - v_paid, 2);
  return jsonb_build_object('ok', true, 'employee', v_emp.name, 'salary_type', v_emp.salary_type,
    'amount', v_emp.basic_salary, 'advances', round(v_adv,2), 'salaries', round(v_paid,2),
    'balance', v_bal, 'rows', v_rows);
end $$;

grant execute on function public.api_employee_statement(uuid) to authenticated;
