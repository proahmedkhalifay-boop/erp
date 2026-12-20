-- 36: مصروفات متكررة شهرية (إيجار/كهربا/مرتبات) تتسجل تلقائيًا
create table if not exists public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  amount numeric not null default 0,
  account_id uuid references public.accounts(id),
  day_of_month int not null default 1,
  active boolean default true,
  last_generated date,
  created_at timestamptz not null default now()
);
alter table public.recurring_expenses enable row level security;
drop policy if exists rec_read on public.recurring_expenses;
create policy rec_read on public.recurring_expenses for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists rec_write on public.recurring_expenses;
create policy rec_write on public.recurring_expenses for all using (
  public.is_super() or (store_id = public.current_store() and public.can_manage()));

create or replace function public.api_recurring_run() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); r record; v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_created int := 0; v_period uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  v_period := public.open_period(v_store);
  for r in select * from public.recurring_expenses
            where store_id = v_store and coalesce(active, true)
              and day_of_month <= extract(day from v_today)
              and (last_generated is null or last_generated < date_trunc('month', v_today)::date)
  loop
    insert into public.cash_movements(store_id, account, account_id, kind, amount, ref_table, ref_id, period_id, user_id, note)
    values (v_store, 'cash', r.account_id, 'out', r.amount, 'recurring', r.id, v_period, public.current_user_id(),
            'مصروف متكرر: ' || r.name);
    update public.recurring_expenses set last_generated = v_today where id = r.id;
    v_created := v_created + 1;
  end loop;
  return jsonb_build_object('ok', true, 'created', v_created);
end $$;

grant execute on function public.api_recurring_run to authenticated;
