-- 63: إصلاحات HR — نوع الموظف في الحفظ، سند صرف لموظف، إعداد خصم السلف
alter table public.vouchers drop constraint if exists vouchers_party_type_check;
alter table public.vouchers add constraint vouchers_party_type_check
  check (party_type = any (array['customer','supplier','other','employee']));

create or replace function public.api_employee_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid := nullif(p->>'id','')::uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if v_id is null then
    insert into public.employees(store_id, code, name, phone, position, hire_date, basic_salary, allowances,
      other_deductions, insurance_rate, note, salary_type)
    values (v_store, p->>'code', p->>'name', p->>'phone', p->>'position',
      coalesce((p->>'hire_date')::date, current_date), coalesce((p->>'basic_salary')::numeric,0),
      coalesce((p->>'allowances')::numeric,0), coalesce((p->>'other_deductions')::numeric,0), 0,
      p->>'note', coalesce(nullif(p->>'salary_type',''), 'monthly'))
    returning id into v_id;
  else
    update public.employees set code = p->>'code', name = coalesce(p->>'name', name), phone = p->>'phone',
      position = p->>'position', hire_date = coalesce((p->>'hire_date')::date, hire_date),
      basic_salary = coalesce((p->>'basic_salary')::numeric, basic_salary),
      allowances = coalesce((p->>'allowances')::numeric, allowances),
      other_deductions = coalesce((p->>'other_deductions')::numeric, other_deductions),
      salary_type = coalesce(nullif(p->>'salary_type',''), salary_type),
      active = coalesce((p->>'active')::boolean, active),
      note = p->>'note', updated_at = now()
    where id = v_id and store_id = v_store;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- إعداد خصم السلف (افتراضيًا مفعّل)
create or replace function public.api_hr_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_cur jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select coalesce(settings,'{}'::jsonb) into v_cur from public.screen_settings where store_id = v_store and screen = 'hr';
  v_cur := coalesce(v_cur,'{}'::jsonb) || p;
  insert into public.screen_settings(store_id, screen, settings) values (v_store, 'hr', v_cur)
  on conflict (store_id, screen) do update set settings = v_cur;
  return jsonb_build_object('ok', true, 'settings', v_cur);
end $$;

create or replace function public.api_hr_get() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', true, 'settings', coalesce((select settings from public.screen_settings
    where store_id = public.current_store() and screen = 'hr'), '{}'::jsonb))
$$;

grant execute on function public.api_hr_settings(jsonb) to authenticated;
grant execute on function public.api_hr_get() to authenticated;
