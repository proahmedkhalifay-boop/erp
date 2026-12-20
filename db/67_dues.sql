-- 67: شاشة المستحقات — أرصدة العملاء والموردين
create or replace function public.api_dues_list(p_type text default 'customer') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_type = 'customer' then
    select coalesce(jsonb_agg(x order by (x->>'due')::numeric desc), '[]'::jsonb) into v from (
      select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
        'due', round(coalesce(sum(s.due),0),2), 'docs', count(s.id) filter (where s.due > 0),
        'total', round(coalesce(sum(s.total),0),2), 'paid', round(coalesce(sum(s.paid),0),2)) as x
      from public.customers c
      left join public.sales s on s.customer_id = c.id and s.store_id = v_store and s.status = 'posted'
      where c.store_id = v_store
      group by c.id, c.name, c.phone
    ) q;
  else
    select coalesce(jsonb_agg(x order by (x->>'due')::numeric desc), '[]'::jsonb) into v from (
      select jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone,
        'due', round(coalesce(sum(p.due),0),2), 'docs', count(p.id) filter (where p.due > 0),
        'total', round(coalesce(sum(p.total),0),2), 'paid', round(coalesce(sum(p.paid),0),2)) as x
      from public.suppliers s
      left join public.purchases p on p.supplier_id = s.id and p.store_id = v_store and p.status = 'posted'
      where s.store_id = v_store
      group by s.id, s.name, s.phone
    ) q;
  end if;
  return jsonb_build_object('ok', true, 'rows', v);
end $$;
grant execute on function public.api_dues_list(text) to authenticated;
