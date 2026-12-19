-- 07 المرتجعات، الخزينة، الجرد، الفترات، والتقارير
-- ============ مرتجع بيع / شراء ============
create or replace function public.api_post_return(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_kind text := coalesce(p->>'kind','sale');
  v_wh uuid := (p->>'warehouse_id')::uuid;
  v_items jsonb := coalesce(p->'items','[]'::jsonb);
  v_it jsonb; v_item public.items; v_qty numeric; v_factor numeric; v_base numeric; v_price numeric;
  v_total numeric := 0; v_count int := 0; v_exists uuid; v_period uuid;
  v_avg numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if v_wh is null then v_wh := public.current_warehouse(); end if;
  if v_wh is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse'); end if;
  select id into v_exists from public.returns where id = v_id;
  if v_exists is not null then return jsonb_build_object('ok', true, 'return_id', v_id, 'duplicate', true); end if;
  if v_kind not in ('sale','purchase') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  if jsonb_array_length(v_items) = 0 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  v_period := public.open_period(v_store);

  insert into public.returns(id, store_id, kind, sale_id, purchase_id, warehouse_id, party_id, total, reason, status, user_id)
  values (v_id, v_store, v_kind, nullif(p->>'sale_id','')::uuid, nullif(p->>'purchase_id','')::uuid, v_wh,
          nullif(p->>'party_id','')::uuid, 0, p->>'reason', 'posted', public.current_user_id());

  for v_it in select * from jsonb_array_elements(v_items) loop
    select * into v_item from public.items where id = (v_it->>'item_id')::uuid and store_id = v_store;
    if not found then continue; end if;
    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    v_factor := coalesce((v_it->>'factor')::numeric, 1);
    v_base := v_qty * v_factor;
    v_price := coalesce((v_it->>'unit_price')::numeric, v_item.sale_price);
    select coalesce(avg_cost,0) into v_avg from public.item_stock where store_id = v_store and warehouse_id = v_wh and item_id = v_item.id;
    v_avg := coalesce(v_avg, 0);

    insert into public.return_items(store_id, return_id, item_id, unit_id, qty, base_qty, unit_price, total)
    values (v_store, v_id, v_item.id, nullif(v_it->>'unit_id','')::uuid, v_qty, v_base, v_price, round(v_qty*v_price,2));

    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
    values (v_store, v_wh, v_item.id, nullif(v_it->>'unit_id','')::uuid,
            case when v_kind = 'sale' then v_base else -v_base end,
            v_avg, case when v_kind = 'sale' then 'return_in' else 'return_out' end,
            'returns', v_id, v_period, public.current_user_id());

    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    values (v_store, v_wh, v_item.id, case when v_kind = 'sale' then v_base else -v_base end, v_avg)
    on conflict (store_id, warehouse_id, item_id) do update
      set qty = public.item_stock.qty + (case when v_kind = 'sale' then v_base else -v_base end), updated_at = now();

    v_total := v_total + round(v_qty*v_price,2);
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    delete from public.returns where id = v_id;
    return jsonb_build_object('ok', false, 'error', 'no_items');
  end if;
  update public.returns set total = v_total where id = v_id;

  insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note)
  values (v_store, 'cash', case when v_kind = 'sale' then 'out' else 'in' end, v_total, 'returns', v_id, v_period,
          public.current_user_id(), case when v_kind = 'sale' then 'مرتجع بيع' else 'مرتجع شراء' end);

  return jsonb_build_object('ok', true, 'return_id', v_id, 'total', v_total);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'exception', 'message', SQLERRM);
end $$;

-- ============ الخزينة والمصروفات ============
create or replace function public.api_cash_move(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null or not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  insert into public.cash_movements(store_id, account, kind, amount, period_id, user_id, note)
  values (v_store, coalesce(p->>'account','cash'), coalesce(p->>'kind','out'), coalesce((p->>'amount')::numeric,0),
          public.open_period(v_store), public.current_user_id(), p->>'note')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ============ الجرد ============
create or replace function public.api_stocktake_new(p_warehouse uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null or not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  insert into public.stocktakes(store_id, warehouse_id, period_id, user_id)
  values (v_store, p_warehouse, public.open_period(v_store), public.current_user_id()) returning id into v_id;
  insert into public.stocktake_items(store_id, stocktake_id, item_id, book_qty, actual_qty, unit_cost)
  select v_store, v_id, i.id, coalesce(s.qty,0), coalesce(s.qty,0), coalesce(s.avg_cost,0)
  from public.items i
  left join public.item_stock s on s.store_id = v_store and s.warehouse_id = p_warehouse and s.item_id = i.id
  where i.store_id = v_store and i.deleted_at is null and i.active;
  return jsonb_build_object('ok', true, 'stocktake_id', v_id);
end $$;

create or replace function public.api_stocktake_save(p_id uuid, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_l jsonb;
begin
  if v_store is null or not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if not exists (select 1 from public.stocktakes where id = p_id and store_id = v_store and status = 'draft') then
    return jsonb_build_object('ok', false, 'error', 'locked', 'message', 'الجرد معتمد ومش قابل للتعديل');
  end if;
  for v_l in select * from jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) loop
    update public.stocktake_items set actual_qty = coalesce((v_l->>'actual_qty')::numeric, actual_qty)
    where id = (v_l->>'id')::uuid and stocktake_id = p_id and store_id = v_store;
  end loop;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_stocktake_approve(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_st public.stocktakes; v_it record; v_val numeric := 0;
begin
  if v_store is null or not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'اعتماد الجرد للمدير فقط'); end if;
  select * into v_st from public.stocktakes where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_st.status = 'approved' then return jsonb_build_object('ok', true, 'already', true); end if;
  for v_it in select * from public.stocktake_items where stocktake_id = p_id loop
    if coalesce(v_it.diff_qty,0) <> 0 then
      insert into public.stock_moves(store_id, warehouse_id, item_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id, note)
      values (v_store, v_st.warehouse_id, v_it.item_id, v_it.diff_qty, v_it.unit_cost, 'stocktake', 'stocktakes', p_id,
              v_st.period_id, public.current_user_id(), 'تسوية جرد');
      insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
      values (v_store, v_st.warehouse_id, v_it.item_id, v_it.actual_qty, v_it.unit_cost)
      on conflict (store_id, warehouse_id, item_id) do update set qty = v_it.actual_qty, updated_at = now();
      v_val := v_val + coalesce(v_it.diff_value,0);
    end if;
  end loop;
  update public.stocktakes set status = 'approved', updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'diff_value', v_val);
end $$;

-- ============ تقفيل اليوم ============
create or replace function public.api_day_close(p_day date default current_date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_sales numeric; v_returns numeric; v_purch numeric; v_cash_in numeric; v_cash_out numeric;
  v_exp numeric; v_count int;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(sum(total),0), count(*) into v_sales, v_count from public.sales
    where store_id = v_store and status = 'posted' and sale_date::date = p_day;
  select coalesce(sum(total),0) into v_returns from public.returns
    where store_id = v_store and kind = 'sale' and return_date::date = p_day;
  select coalesce(sum(paid),0) into v_purch from public.purchases
    where store_id = v_store and purchase_date::date = p_day;
  select coalesce(sum(amount) filter (where kind = 'in'),0), coalesce(sum(amount) filter (where kind = 'out'),0)
    into v_cash_in, v_cash_out from public.cash_movements
    where store_id = v_store and account = 'cash' and move_date::date = p_day;
  select coalesce(sum(amount),0) into v_exp from public.cash_movements
    where store_id = v_store and kind = 'out' and note ilike 'مصروف%' and move_date::date = p_day;
  return jsonb_build_object('ok', true, 'day', p_day, 'invoices', v_count, 'sales_total', v_sales,
    'sale_returns', v_returns, 'purchases_paid', v_purch, 'cash_in', v_cash_in, 'cash_out', v_cash_out,
    'expenses', v_exp, 'cash_net', round(v_cash_in - v_cash_out, 2));
end $$;

-- ============ الفترات ============
create or replace function public.api_period_close(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_p public.periods; v_new uuid;
begin
  if v_store is null or not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select * into v_p from public.periods where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_p.status = 'closed' then return jsonb_build_object('ok', true, 'already', true); end if;
  update public.periods set status = 'closed', closed_at = now(), closed_by = public.current_user_id() where id = p_id;
  insert into public.periods(store_id, name, start_date, end_date, status)
  values (v_store, 'فترة ' || to_char((v_p.end_date + 1)::date, 'YYYY-MM'),
          (v_p.end_date + 1)::date, (v_p.end_date + interval '1 month')::date, 'open')
  returning id into v_new;
  return jsonb_build_object('ok', true, 'new_period_id', v_new);
end $$;

-- ============ التقارير ============
create or replace function public.api_report_sales(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select sale_date::date as day, count(*) as invoices, sum(total) as total,
           sum(case when payment_method = 'cash' then total else 0 end) as cash,
           sum(case when payment_method = 'card' then total else 0 end) as card,
           sum(case when payment_method = 'credit' then total else 0 end) as credit
    from public.sales where store_id = v_store and status = 'posted'
      and sale_date::date between p_from and p_to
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
    where s.store_id = v_store and s.status = 'posted' and s.sale_date::date between p_from and p_to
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
    where s.store_id = v_store and s.status = 'posted' and s.sale_date::date between p_from and p_to;
  select coalesce(sum(si.base_qty * coalesce(st.avg_cost, si.cost_price)),0) into v_cur_cost
    from public.sale_items si join public.sales s on s.id = si.sale_id
    left join public.item_stock st on st.store_id = v_store and st.warehouse_id = s.warehouse_id and st.item_id = si.item_id
    where s.store_id = v_store and s.status = 'posted' and s.sale_date::date between p_from and p_to;
  return jsonb_build_object('ok', true, 'revenue', v_rev, 'cost_avg', v_cost, 'profit_avg', round(v_rev - v_cost, 2),
    'cost_current', round(v_cur_cost,2), 'profit_current', round(v_rev - v_cur_cost, 2));
end $$;

create or replace function public.api_report_stock(p_warehouse uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select i.name, i.code, w.name as warehouse, coalesce(st.qty,0) as qty,
           coalesce(st.avg_cost,0) as avg_cost, round(coalesce(st.qty,0) * coalesce(st.avg_cost,0), 2) as value,
           i.min_qty, (coalesce(st.qty,0) <= coalesce(i.min_qty,0)) as below_min
    from public.items i
    left join public.item_stock st on st.item_id = i.id and st.store_id = v_store
    left join public.warehouses w on w.id = st.warehouse_id
    where i.store_id = v_store and i.deleted_at is null
      and (p_warehouse is null or st.warehouse_id = p_warehouse)
    order by i.name
  ) x;
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out,'[]'::jsonb));
end $$;

create or replace function public.api_report_item_moves(p_item uuid, p_from date default current_date - 30, p_to date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select m.moved_at, m.kind, m.qty, m.unit_cost, w.name as warehouse, m.note
    from public.stock_moves m left join public.warehouses w on w.id = m.warehouse_id
    where m.store_id = v_store and m.item_id = p_item and m.moved_at::date between p_from and p_to
    order by m.moved_at desc limit 200
  ) x;
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out,'[]'::jsonb));
end $$;

grant execute on function public.api_post_return, public.api_cash_move, public.api_stocktake_new,
  public.api_stocktake_save, public.api_stocktake_approve, public.api_day_close, public.api_period_close,
  public.api_report_sales, public.api_report_top, public.api_report_profit, public.api_report_stock,
  public.api_report_item_moves to anon, authenticated;
