-- 10_periods_fix: open_period creates the month's period if none is open; backfill period_id
create or replace function public.open_period(p_store uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  select id into v_id from public.periods where store_id = p_store and status = 'open' order by start_date desc limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.periods(store_id, name, start_date, end_date, status)
  values (p_store, 'فترة ' || to_char(v_today, 'YYYY-MM'), date_trunc('month', v_today)::date,
          (date_trunc('month', v_today) + interval '1 month - 1 day')::date, 'open')
  returning id into v_id;
  return v_id;
end $$;

-- backfill period_id on existing documents from their dates
update public.sales s set period_id = (
  select p.id from public.periods p where p.store_id = s.store_id
    and (s.sale_date at time zone 'Africa/Cairo')::date between p.start_date and p.end_date limit 1)
where s.period_id is null;

update public.purchases s set period_id = (
  select p.id from public.periods p where p.store_id = s.store_id
    and (s.purchase_date at time zone 'Africa/Cairo')::date between p.start_date and p.end_date limit 1)
where s.period_id is null;

update public.stock_moves m set period_id = (
  select p.id from public.periods p where p.store_id = m.store_id
    and (m.moved_at at time zone 'Africa/Cairo')::date between p.start_date and p.end_date limit 1)
where m.period_id is null;

update public.cash_movements m set period_id = (
  select p.id from public.periods p where p.store_id = m.store_id
    and (m.move_date at time zone 'Africa/Cairo')::date between p.start_date and p.end_date limit 1)
where m.period_id is null;

grant execute on function public.open_period to anon, authenticated;
