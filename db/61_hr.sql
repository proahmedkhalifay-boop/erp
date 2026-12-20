-- 61: الموارد البشرية والمرتبات (هيكل + حضور + مسير رواتب قابل للضبط)
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text,
  name text not null,
  phone text,
  position text,
  hire_date date default current_date,
  basic_salary numeric not null default 0,
  allowances numeric not null default 0,
  other_deductions numeric not null default 0,
  insurance_rate numeric not null default 0,      -- نسبة تأمين الموظف (تتحدد من إعدادات HR)
  active boolean not null default true,
  user_id uuid references public.app_users(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists employees_store_idx on public.employees(store_id, active);

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  day date not null,
  check_in time,
  check_out time,
  status text not null default 'present' check (status in ('present','absent','leave','holiday','half')),
  note text,
  created_at timestamptz not null default now(),
  unique (employee_id, day)
);
create index if not exists attendance_store_day on public.attendance(store_id, day);

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  month date not null,
  status text not null default 'draft' check (status in ('draft','posted')),
  total numeric not null default 0,
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (store_id, month)
);

create table if not exists public.payroll_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  run_id uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  basic numeric not null default 0,
  allowances numeric not null default 0,
  deductions numeric not null default 0,
  absence_days int not null default 0,
  absence_deduction numeric not null default 0,
  insurance numeric not null default 0,
  net numeric not null default 0,
  note text
);
create index if not exists payroll_items_run on public.payroll_items(run_id);

alter table public.employees enable row level security;
alter table public.attendance enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_items enable row level security;

do $$ declare t text; begin
  foreach t in array array['employees','attendance','payroll_runs','payroll_items'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select using (store_id = public.current_store())', t);
    execute format('drop policy if exists %1$s_write on public.%1$s', t);
    execute format('create policy %1$s_write on public.%1$s for all using (store_id = public.current_store() and public.can_manage()) with check (store_id = public.current_store() and public.can_manage())', t);
  end loop;
end $$;

-- إعدادات HR الافتراضية (قابلة للتغيير من الشاشة)
create or replace function public.hr_cfg(p_store uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select settings from public.screen_settings where store_id = p_store and screen = 'hr'), '{}'::jsonb)
$$;

create or replace function public.api_employee_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid := nullif(p->>'id','')::uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if v_id is null then
    insert into public.employees(store_id, code, name, phone, position, hire_date, basic_salary, allowances, other_deductions, insurance_rate, note)
    values (v_store, p->>'code', p->>'name', p->>'phone', p->>'position',
      coalesce((p->>'hire_date')::date, current_date), coalesce((p->>'basic_salary')::numeric,0),
      coalesce((p->>'allowances')::numeric,0), coalesce((p->>'other_deductions')::numeric,0),
      coalesce((p->>'insurance_rate')::numeric, 0), p->>'note')
    returning id into v_id;
  else
    update public.employees set code = p->>'code', name = coalesce(p->>'name', name), phone = p->>'phone',
      position = p->>'position', hire_date = coalesce((p->>'hire_date')::date, hire_date),
      basic_salary = coalesce((p->>'basic_salary')::numeric, basic_salary),
      allowances = coalesce((p->>'allowances')::numeric, allowances),
      other_deductions = coalesce((p->>'other_deductions')::numeric, other_deductions),
      insurance_rate = coalesce((p->>'insurance_rate')::numeric, insurance_rate),
      active = coalesce((p->>'active')::boolean, active),
      note = p->>'note', updated_at = now()
    where id = v_id and store_id = v_store;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_attendance_save(p_employee uuid, p_day date, p_status text, p_in time default null, p_out time default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  insert into public.attendance(store_id, employee_id, day, status, check_in, check_out, note)
  values (v_store, p_employee, p_day, coalesce(p_status,'present'), p_in, p_out, p_note)
  on conflict (employee_id, day) do update set status = excluded.status, check_in = excluded.check_in,
    check_out = excluded.check_out, note = excluded.note;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_payroll_prepare(p_month date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_month date := date_trunc('month', coalesce(p_month,current_date))::date;
  v_run uuid; e record; v_abs int; v_work_days numeric; v_per_day numeric; v_abs_ded numeric; v_ins numeric; v_net numeric;
  v_cfg jsonb; v_total numeric := 0; v_count int := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  v_cfg := public.hr_cfg(v_store);
  v_work_days := coalesce((v_cfg->>'work_days')::numeric, 26);
  select id into v_run from public.payroll_runs where store_id = v_store and month = v_month;
  if v_run is not null and (select status from public.payroll_runs where id = v_run) = 'posted' then
    return jsonb_build_object('ok', false, 'error', 'posted', 'message', 'المسير مرحّل بالفعل — اعمل مسير جديد بعد فك الترحيل');
  end if;
  if v_run is null then
    insert into public.payroll_runs(store_id, month) values (v_store, v_month) returning id into v_run;
  else
    delete from public.payroll_items where run_id = v_run;
  end if;
  for e in select * from public.employees where store_id = v_store and active loop
    select count(*) into v_abs from public.attendance
      where store_id = v_store and employee_id = e.id and status = 'absent'
        and day >= v_month and day < (v_month + interval '1 month');
    v_per_day := round(e.basic_salary / greatest(v_work_days,1), 2);
    v_abs_ded := round(v_per_day * v_abs, 2);
    v_ins := round(e.basic_salary * coalesce(e.insurance_rate,0) / 100.0, 2);
    v_net := round(e.basic_salary + e.allowances - e.other_deductions - v_abs_ded - v_ins, 2);
    insert into public.payroll_items(store_id, run_id, employee_id, basic, allowances, deductions, absence_days, absence_deduction, insurance, net)
    values (v_store, v_run, e.id, e.basic_salary, e.allowances, e.other_deductions, v_abs, v_abs_ded, v_ins, v_net);
    v_total := v_total + v_net; v_count := v_count + 1;
  end loop;
  update public.payroll_runs set total = v_total where id = v_run;
  return jsonb_build_object('ok', true, 'run_id', v_run, 'month', v_month, 'employees', v_count, 'total', v_total);
end $$;

create or replace function public.api_payroll_post(p_run uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); r public.payroll_runs; v_je uuid; v_ins numeric; v_ded numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select * into r from public.payroll_runs where id = p_run and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if r.status = 'posted' then return jsonb_build_object('ok', false, 'error', 'already', 'message', 'المسير مرحّل بالفعل'); end if;
  select coalesce(sum(insurance),0), coalesce(sum(absence_deduction + deductions),0) into v_ins, v_ded
    from public.payroll_items where run_id = r.id;
  v_je := public.ledger_post(v_store, r.month, 'payroll', r.id, 'مسير رواتب ' || to_char(r.month,'YYYY-MM'),
    jsonb_build_array(
      jsonb_build_object('account','salaries','debit',r.total + v_ins + v_ded,'memo','مرتبات الشهر'),
      jsonb_build_object('account','salaries_payable','credit',r.total,'memo','صافي المستحق'),
      jsonb_build_object('account','cash','credit',v_ins + v_ded,'memo','استقطاعات')
    ));
  update public.payroll_runs set status = 'posted', journal_entry_id = v_je where id = r.id;
  return jsonb_build_object('ok', true, 'journal_entry_id', v_je);
end $$;

create or replace function public.api_payroll_list(p_month date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'run_id', r.id, 'month', r.month, 'status', r.status, 'total', r.total,
      'employees', (select count(*) from public.payroll_items i where i.run_id = r.id),
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'employee', e.name, 'basic', i.basic, 'allowances', i.allowances, 'deductions', i.deductions,
          'absence_days', i.absence_days, 'absence_deduction', i.absence_deduction,
          'insurance', i.insurance, 'net', i.net) order by e.name)
        from public.payroll_items i join public.employees e on e.id = i.employee_id where i.run_id = r.id), '[]'::jsonb)
    ) order by r.month desc), '[]'::jsonb) into v
  from public.payroll_runs r
  where r.store_id = v_store and (p_month is null or r.month = date_trunc('month', p_month)::date);
  return jsonb_build_object('ok', true, 'rows', v);
end $$;

grant execute on function public.api_employee_save(jsonb) to authenticated;
grant execute on function public.api_attendance_save(uuid, date, text, time, time, text) to authenticated;
grant execute on function public.api_payroll_prepare(date) to authenticated;
grant execute on function public.api_payroll_post(uuid) to authenticated;
grant execute on function public.api_payroll_list(date) to authenticated;
