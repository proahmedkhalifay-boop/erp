-- 86: تقرير المبيعات يقرأ الكاش/الفيزا من الدفعات الفعلية (مش من طريقة الدفع الكلية)
create or replace function public.api_report_sales(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select s.sale_date::date as day, count(*) as invoices, sum(s.total) as total,
           sum(case when p.sale_id is null
                    then case when s.payment_method = 'cash' then s.total else 0 end
                    else coalesce(p.cash, 0) end) as cash,
           sum(case when p.sale_id is null
                    then case when s.payment_method = 'card' then s.total else 0 end
                    else coalesce(p.card, 0) end) as card,
           sum(case when p.sale_id is null
                    then case when s.payment_method = 'credit' then s.total else 0 end
                    else coalesce(s.due, 0) end) as credit
      from public.sales s
      left join (
        select sale_id,
               sum(case when method = 'cash' then amount else 0 end) as cash,
               sum(case when method = 'card' then amount else 0 end) as card
          from public.sale_payments
         group by sale_id
      ) p on p.sale_id = s.id
     where s.store_id = v_store and s.status = 'posted'
       and s.sale_date::date between p_from and p_to
     group by 1 order by 1
  ) x;
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out,'[]'::jsonb));
end $$;
