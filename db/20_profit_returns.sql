CREATE OR REPLACE FUNCTION public.api_report_profit(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_store uuid := public.current_store();
  v_rev numeric; v_cost numeric; v_cur_cost numeric; v_ret_rev numeric; v_ret_cost numeric; v_ret_cost_cur numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(sum(si.total),0), coalesce(sum(si.cost_price * si.base_qty),0)
    into v_rev, v_cost
    from public.sale_items si join public.sales s on s.id = si.sale_id
    where s.store_id = v_store and s.status = 'posted'
      and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to;
  -- خصم مرتجعات البيع من الإيراد والتكلفة
  select coalesce(sum(r.total),0) into v_ret_rev from public.returns r
    where r.store_id = v_store and r.kind = 'sale' and r.status = 'posted'
      and r.return_date::date between p_from and p_to;
  select coalesce(sum(abs(m.qty) * m.unit_cost),0) into v_ret_cost from public.stock_moves m
    where m.store_id = v_store and m.ref_table = 'returns' and m.kind = 'return_in'
      and m.moved_at::date between p_from and p_to;
  select coalesce(sum(abs(m.qty) * coalesce(st.avg_cost, m.unit_cost)),0) into v_ret_cost_cur
    from public.stock_moves m
    left join public.item_stock st on st.store_id = v_store and st.warehouse_id = m.warehouse_id and st.item_id = m.item_id
    where m.store_id = v_store and m.ref_table = 'returns' and m.kind = 'return_in'
      and m.moved_at::date between p_from and p_to;
  v_rev := v_rev - v_ret_rev;
  v_cost := v_cost - v_ret_cost;

  select coalesce(sum(si.base_qty * coalesce(st.avg_cost, si.cost_price)),0) into v_cur_cost
    from public.sale_items si join public.sales s on s.id = si.sale_id
    left join public.item_stock st on st.store_id = v_store and st.warehouse_id = s.warehouse_id and st.item_id = si.item_id
    where s.store_id = v_store and s.status = 'posted'
      and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to;
  v_cur_cost := v_cur_cost - v_ret_cost_cur;
  return jsonb_build_object('ok', true, 'revenue', v_rev, 'cost_avg', v_cost, 'profit_avg', round(v_rev - v_cost, 2),
    'cost_current', round(v_cur_cost,2), 'profit_current', round(v_rev - v_cur_cost, 2));
end $function$;
