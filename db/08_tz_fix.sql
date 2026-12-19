-- 08 تصحيح المنطقة الزمنية: كل تجميع باليوم على توقيت القاهرة
create or replace function public.api_day_close(p_day date default (now() at time zone 'Africa/Cairo')::date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_sales numeric; v_returns numeric; v_purch numeric; v_cash_in numeric; v_cash_out numeric;
  v_exp numeric; v_count int;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(sum(total),0), count(*) into v_sales, v_count from public.sales
    where store_id = v_store and status = 'posted' and (sale_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(total),0) into v_returns from public.returns
    where store_id = v_store and kind = 'sale' and (return_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(paid),0) into v_purch from public.purchases
    where store_id = v_store and (purchase_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(amount) filter (where kind = 'in'),0), coalesce(sum(amount) filter (where kind = 'out'),0)
    into v_cash_in, v_cash_out from public.cash_movements
    where store_id = v_store and account = 'cash' and (move_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(amount),0) into v_exp from public.cash_movements
    where store_id = v_store and kind = 'out' and note ilike 'مصروف%' and (move_date at time zone 'Africa/Cairo')::date = p_day;
  return jsonb_build_object('ok', true, 'day', p_day, 'invoices', v_count, 'sales_total', v_sales,
    'sale_returns', v_returns, 'purchases_paid', v_purch, 'cash_in', v_cash_in, 'cash_out', v_cash_out,
    'expenses', v_exp, 'cash_net', round(v_cash_in - v_cash_out, 2));
end $$;

create or replace function public.api_report_sales(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select (sale_date at time zone 'Africa/Cairo')::date as day, count(*) as invoices, sum(total) as total,
           sum(case when payment_method = 'cash' then total else 0 end) as cash,
           sum(case when payment_method = 'card' then total else 0 end) as card,
           sum(case when payment_method = 'credit' then total else 0 end) as credit
    from public.sales where store_id = v_store and status = 'posted'
      and (sale_date at time zone 'Africa/Cairo')::date between p_from and p_to
    group by 1 order by 1
  ) x;
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out,'[]'::jsonb));
end $$;

create or replace function public.api_report_top(p_from date, p_to date, p_limit int default 10) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select i.name, sum(si.base_qty) as qty, sum(si.total) as revenue
    from public.sale_items si join public.sales s on s.id = si.sale_id
    join public.items i on i.id = si.item_id
    where s.store_id = v_store and s.status = 'posted'
      and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to
    group by i.name order by revenue desc limit p_limit
  ) x;
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out,'[]'::jsonb));
end $$;

create or replace function public.api_report_profit(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_rev numeric; v_cost numeric; v_cur_cost numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(sum(si.total),0), coalesce(sum(si.cost_price * si.base_qty),0)
    into v_rev, v_cost
    from public.sale_items si join public.sales s on s.id = si.sale_id
    where s.store_id = v_store and s.status = 'posted'
      and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to;
  select coalesce(sum(si.base_qty * coalesce(st.avg_cost, si.cost_price)),0) into v_cur_cost
    from public.sale_items si join public.sales s on s.id = si.sale_id
    left join public.item_stock st on st.store_id = v_store and st.warehouse_id = s.warehouse_id and st.item_id = si.item_id
    where s.store_id = v_store and s.status = 'posted'
      and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to;
  return jsonb_build_object('ok', true, 'revenue', v_rev, 'cost_avg', v_cost, 'profit_avg', round(v_rev - v_cost, 2),
    'cost_current', round(v_cur_cost,2), 'profit_current', round(v_rev - v_cur_cost, 2));
end $$;

create or replace function public.api_report_item_moves(p_item uuid, p_from date default (now() at time zone 'Africa/Cairo')::date - 30, p_to date default (now() at time zone 'Africa/Cairo')::date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select m.moved_at, m.kind, m.qty, m.unit_cost, w.name as warehouse, m.note
    from public.stock_moves m left join public.warehouses w on w.id = m.warehouse_id
    where m.store_id = v_store and m.item_id = p_item
      and (m.moved_at at time zone 'Africa/Cairo')::date between p_from and p_to
    order by m.moved_at desc limit 200
  ) x;
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out,'[]'::jsonb));
end $$;

grant execute on function public.api_day_close, public.api_report_sales, public.api_report_top,
  public.api_report_profit, public.api_report_item_moves to anon, authenticated;
