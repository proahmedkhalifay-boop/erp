-- 34: سجل تعديلات + أعمار ديون + تقفيل سنة
create table if not exists public.audit_log (
  id bigserial primary key,
  store_id uuid,
  user_id uuid,
  action text not null,
  table_name text not null,
  row_id text,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index if not exists audit_log_idx on public.audit_log(store_id, at desc);

alter table public.audit_log enable row level security;
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select using (
  public.is_super() or (store_id = public.current_store() and (public.has_perm('reports.view') or public.can_manage())));
drop policy if exists audit_write on public.audit_log;
create policy audit_write on public.audit_log for insert with check (true);

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid; v_row text; v_before jsonb; v_after jsonb;
begin
  begin
    v_store := coalesce(
      case when tg_op <> 'DELETE' then (to_jsonb(new)->>'store_id')::uuid else null end,
      case when tg_op <> 'INSERT' then (to_jsonb(old)->>'store_id')::uuid else null end);
  exception when others then v_store := null;
  end;
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  v_row := coalesce(v_after->>'id', v_before->>'id');
  insert into public.audit_log(store_id, user_id, action, table_name, row_id, before, after)
  values (v_store, public.current_user_id(), tg_op, tg_table_name, v_row, v_before, v_after);
  return coalesce(new, old);
end $$;

do $do$
declare t text;
begin
  foreach t in array array['items','sales','purchases','returns','vouchers','app_users','transfers','purchase_orders','store_settings','customers','suppliers']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_row()', t);
  end loop;
end $do$;

-- أعمار الديون
create or replace function public.api_report_aging(p_kind text default 'customers') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.has_perm('reports.view') and not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بعرض التقارير');
  end if;
  if p_kind = 'suppliers' then
    return jsonb_build_object('ok', true, 'rows', coalesce((
      select jsonb_agg(row_to_json(x) order by x.d0_30 + x.d31_60 + x.d61_90 + x.d90 desc)
      from (
        select s.name,
          round(sum(case when p.purchase_date >= current_date - 30 then p.due else 0 end), 2) as d0_30,
          round(sum(case when p.purchase_date between current_date - 60 and current_date - 31 then p.due else 0 end), 2) as d31_60,
          round(sum(case when p.purchase_date between current_date - 90 and current_date - 61 then p.due else 0 end), 2) as d61_90,
          round(sum(case when p.purchase_date < current_date - 90 then p.due else 0 end), 2) as d90,
          round(sum(p.due), 2) as total
        from public.purchases p join public.suppliers s on s.id = p.supplier_id
        where p.store_id = v_store and p.status <> 'void' and p.due > 0
        group by s.name) x), '[]'::jsonb));
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(row_to_json(x) order by x.total desc)
    from (
      select c.name,
        round(sum(case when s.sale_date >= current_date - 30 then s.due else 0 end), 2) as d0_30,
        round(sum(case when s.sale_date between current_date - 60 and current_date - 31 then s.due else 0 end), 2) as d31_60,
        round(sum(case when s.sale_date between current_date - 90 and current_date - 61 then s.due else 0 end), 2) as d61_90,
        round(sum(case when s.sale_date < current_date - 90 then s.due else 0 end), 2) as d90,
        round(sum(s.due), 2) as total
      from public.sales s join public.customers c on c.id = s.customer_id
      where s.store_id = v_store and s.status = 'posted' and s.due > 0
      group by c.name) x), '[]'::jsonb));
end $$;

-- تقفيل السنة
create or replace function public.api_year_close(p_year int) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_sales numeric; v_purch numeric; v_exp numeric; v_profit numeric;
begin
  if v_store is null or not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if p_year is null or p_year < 2000 then return jsonb_build_object('ok', false, 'error', 'bad_year'); end if;
  if exists (select 1 from public.periods where store_id = v_store and status = 'closed'
              and start_date >= make_date(p_year,1,1) and start_date <= make_date(p_year,12,31)
              and name like '%سنوي%') then
    return jsonb_build_object('ok', false, 'error', 'already', 'message', 'السنة مقفولة بالفعل');
  end if;
  select coalesce(sum(total),0) into v_sales from public.sales
    where store_id = v_store and status='posted' and extract(year from sale_date) = p_year;
  select coalesce(sum(total),0) into v_purch from public.purchases
    where store_id = v_store and status<>'void' and extract(year from purchase_date) = p_year;
  select coalesce(sum(amount),0) into v_exp from public.cash_movements
    where store_id = v_store and kind='out' and ref_table='vouchers' and extract(year from move_date) = p_year;
  v_profit := round(v_sales - v_purch, 2);

  update public.periods set status='closed', closed_at=now(), closed_by=public.current_user_id()
   where store_id = v_store and status='open' and start_date <= make_date(p_year,12,31);
  insert into public.periods(store_id, name, start_date, end_date, status, closed_at, closed_by, opening_note)
  values (v_store, 'تقفيل سنة ' || p_year, make_date(p_year,1,1), make_date(p_year,12,31), 'closed', now(),
          public.current_user_id(), 'مبيعات ' || v_sales || ' — مشتريات ' || v_purch);
  return jsonb_build_object('ok', true, 'year', p_year, 'sales', v_sales, 'purchases', v_purch,
    'expenses', v_exp, 'profit', v_profit);
end $$;

grant execute on function public.api_report_aging, public.api_year_close to authenticated;
