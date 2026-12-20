-- 44: مراكز التكلفة على المصروفات + تقرير مصروفات بمركز التكلفة
create table if not exists public.cost_centers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  code text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.cost_centers enable row level security;
drop policy if exists cc_read on public.cost_centers;
create policy cc_read on public.cost_centers for select using (public.is_super() or store_id = public.current_store());
drop policy if exists cc_write on public.cost_centers;
create policy cc_write on public.cost_centers for all using (
  public.is_super() or (store_id = public.current_store() and (public.can_manage() or public.has_perm('cash.vouchers'))));

alter table public.cash_movements add column if not exists cost_center_id uuid references public.cost_centers(id) on delete set null;
alter table public.recurring_expenses add column if not exists cost_center_id uuid references public.cost_centers(id) on delete set null;

create or replace function public.api_cash_move(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null or not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  insert into public.cash_movements(store_id, account, kind, amount, period_id, user_id, note, cost_center_id)
  values (v_store, coalesce(p->>'account','cash'), coalesce(p->>'kind','out'), coalesce((p->>'amount')::numeric,0),
          public.open_period(v_store), public.current_user_id(), p->>'note', nullif(p->>'cost_center_id','')::uuid)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_report_expenses_cc(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_rows jsonb; v_total numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(sum(cm.amount),0) into v_total
    from public.cash_movements cm
   where cm.store_id = v_store and cm.kind = 'out'
     and coalesce(cm.ref_table,'') not in ('purchases','returns','transfers')
     and (cm.move_date at time zone 'Africa/Cairo')::date between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'amount', t.amount, 'count', t.cnt) order by t.amount desc), '[]'::jsonb)
    into v_rows
  from (
    select coalesce(cc.name, 'بدون مركز تكلفة') as name, sum(cm.amount) as amount, count(*) as cnt
      from public.cash_movements cm
      left join public.cost_centers cc on cc.id = cm.cost_center_id
     where cm.store_id = v_store and cm.kind = 'out'
       and coalesce(cm.ref_table,'') not in ('purchases','returns','transfers')
       and (cm.move_date at time zone 'Africa/Cairo')::date between p_from and p_to
     group by 1 order by 2 desc
  ) t;
  return jsonb_build_object('ok', true, 'total', round(v_total,2), 'rows', v_rows);
end $$;
grant execute on function public.api_report_expenses_cc(date, date) to authenticated;
