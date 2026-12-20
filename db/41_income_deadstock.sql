-- 41: قائمة الدخل (أرباح وخسائر) + الأصناف الراكدة/بطيئة الحركة
create or replace function public.api_report_income(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_sales numeric := 0; v_ret numeric := 0; v_cost numeric := 0; v_ret_cost numeric := 0;
  v_exp numeric := 0; v_by jsonb := '[]'::jsonb; v_net_rev numeric; v_gross numeric; v_net numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session', 'message', 'مفيش جلسة'); end if;

  select coalesce(sum(si.total),0), coalesce(sum(si.cost_price * si.base_qty),0)
    into v_sales, v_cost
    from public.sale_items si join public.sales s on s.id = si.sale_id
   where s.store_id = v_store and s.status = 'posted'
     and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to;

  select coalesce(sum(r.total),0) into v_ret
    from public.returns r
   where r.store_id = v_store and r.kind = 'sale' and r.status = 'posted'
     and r.return_date::date between p_from and p_to;

  select coalesce(sum(abs(m.qty) * m.unit_cost),0) into v_ret_cost
    from public.stock_moves m
   where m.store_id = v_store and m.ref_table = 'returns' and m.kind = 'return_in'
     and m.moved_at::date between p_from and p_to;

  -- المصروفات التشغيلية: أي خارج من الخزينة/البنك مش مدفوع لمورد ومش مرتجع لعميل
  select coalesce(sum(cm.amount),0) into v_exp
    from public.cash_movements cm
   where cm.store_id = v_store and cm.kind = 'out'
     and coalesce(cm.ref_table,'') not in ('purchases','returns','transfers')
     and (cm.move_date at time zone 'Africa/Cairo')::date between p_from and p_to;

  select coalesce(jsonb_agg(jsonb_build_object('label', t.label, 'amount', t.amount) order by t.amount desc), '[]'::jsonb)
    into v_by
    from (
      select coalesce(nullif(trim(cm.note), ''), 'مصروف') as label, sum(cm.amount) as amount
        from public.cash_movements cm
       where cm.store_id = v_store and cm.kind = 'out'
         and coalesce(cm.ref_table,'') not in ('purchases','returns','transfers')
         and (cm.move_date at time zone 'Africa/Cairo')::date between p_from and p_to
       group by 1 order by 2 desc limit 12
    ) t;

  v_net_rev := v_sales - v_ret;
  v_gross := v_net_rev - (v_cost - v_ret_cost);
  v_net := v_gross - v_exp;

  return jsonb_build_object('ok', true,
    'sales', round(v_sales,2), 'returns', round(v_ret,2), 'net_revenue', round(v_net_rev,2),
    'cogs', round(v_cost - v_ret_cost,2), 'gross_profit', round(v_gross,2),
    'expenses', round(v_exp,2), 'expenses_by', v_by, 'net_profit', round(v_net,2),
    'gross_margin_pct', case when v_net_rev <> 0 then round(v_gross / v_net_rev * 100, 2) else 0 end,
    'net_margin_pct', case when v_net_rev <> 0 then round(v_net / v_net_rev * 100, 2) else 0 end);
end $$;
grant execute on function public.api_report_income(date, date) to authenticated;

create or replace function public.api_report_dead_stock(p_days int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_rows jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(x order by x.stock_value desc), '[]'::jsonb) into v_rows
  from (
    select i.id, i.name,
      (select max((s.sale_date at time zone 'Africa/Cairo')::date)
         from public.sale_items si join public.sales s on s.id = si.sale_id
        where si.item_id = i.id and s.store_id = v_store and s.status = 'posted') as last_sale,
      (select coalesce(sum(si.base_qty),0)
         from public.sale_items si join public.sales s on s.id = si.sale_id
        where si.item_id = i.id and s.store_id = v_store and s.status = 'posted'
          and (s.sale_date at time zone 'Africa/Cairo')::date > (current_date - p_days)) as sold_in_period,
      coalesce((select sum(st.qty) from public.item_stock st where st.item_id = i.id and st.store_id = v_store), 0) as qty,
      coalesce((select sum(st.qty * coalesce(st.avg_cost, i.purchase_price))
                  from public.item_stock st where st.item_id = i.id and st.store_id = v_store), 0) as stock_value,
      coalesce(i.min_qty, 0) as min_qty
    from public.items i
   where i.store_id = v_store and i.active is not false
  ) x
  where x.qty > 0
    and (x.last_sale is null or x.last_sale < (current_date - p_days));
  return jsonb_build_object('ok', true, 'days', p_days, 'rows', v_rows);
end $$;
grant execute on function public.api_report_dead_stock(int) to authenticated;
