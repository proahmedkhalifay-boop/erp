-- 45: إشعارات الاستحقاقات (عميل متأخر / مورد مستحق / مستند بانتظار اعتماد / باتشات قرب الانتهاء)
create or replace function public.api_alerts(p_days int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_cust jsonb; v_sup jsonb; v_appr jsonb; v_exp jsonb; v_exp_days int := 30;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(expiry_alert_days, 30) into v_exp_days from public.store_settings where store_id = v_store;

  select coalesce(jsonb_agg(x order by x.days desc), '[]'::jsonb) into v_cust from (
    select c.name, c.phone,
           round(sum(s.due),2) as due,
           max((current_date - (s.sale_date at time zone 'Africa/Cairo')::date)) as days
      from public.sales s join public.customers c on c.id = s.customer_id
     where s.store_id = v_store and s.status = 'posted' and s.due > 0
       and (s.sale_date at time zone 'Africa/Cairo')::date <= current_date - p_days
     group by c.id, c.name, c.phone
     order by sum(s.due) desc limit 20) x;

  select coalesce(jsonb_agg(x order by x.days desc), '[]'::jsonb) into v_sup from (
    select sp.name, sp.phone,
           round(sum(p.due),2) as due,
           max((current_date - p.purchase_date::date)) as days
      from public.purchases p join public.suppliers sp on sp.id = p.supplier_id
     where p.store_id = v_store and p.due > 0
       and p.purchase_date::date <= current_date - p_days
     group by sp.id, sp.name, sp.phone
     order by sum(p.due) desc limit 20) x;

  select coalesce(jsonb_agg(x order by x.order_date), '[]'::jsonb) into v_appr from (
    select po.po_no, po.order_date, po.total, coalesce(s.name,'—') as supplier
      from public.purchase_orders po left join public.suppliers s on s.id = po.supplier_id
     where po.store_id = v_store and po.status = 'draft'
     order by po.order_date limit 20) x;

  select coalesce(jsonb_agg(x order by x.expiry_date), '[]'::jsonb) into v_exp from (
    select i.name, b.batch_no, b.expiry_date, b.qty,
           (b.expiry_date - current_date) as days_left
      from public.item_batches b join public.items i on i.id = b.item_id
     where b.store_id = v_store and b.qty > 0 and b.expiry_date is not null
       and b.expiry_date <= current_date + v_exp_days
     order by b.expiry_date limit 20) x;

  return jsonb_build_object('ok', true,
    'customers', v_cust, 'suppliers', v_sup, 'approvals', v_appr, 'expiring', v_exp,
    'customers_total', coalesce((select sum((e->>'due')::numeric) from jsonb_array_elements(v_cust) e),0),
    'suppliers_total', coalesce((select sum((e->>'due')::numeric) from jsonb_array_elements(v_sup) e),0),
    'days', p_days);
end $$;
grant execute on function public.api_alerts(int) to authenticated;
