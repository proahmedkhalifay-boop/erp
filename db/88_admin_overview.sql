-- 88: تقرير مجمّع للمالك — كان بيقرا الجداول من المتصفح، وجلسة الأدمن الأعلى ملهاش محل
-- فـ RLS كانت بترجع صفر لكل محل (التقرير كان بيطلع أصفار كاذبة). بقى بيتحسب بدالة security definer للمالك فقط.
create or replace function public.api_admin_overview(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط');
  end if;
  select coalesce(jsonb_agg(x order by x->>'code'), '[]'::jsonb) into v from (
    select jsonb_build_object(
      'store_id', s.id, 'code', s.code, 'name', s.name,
      'invoices', coalesce(sa.n, 0),
      'sales', coalesce(sa.total, 0),
      'purchases', coalesce(pu.total, 0),
      'due', coalesce(sa.due, 0)) as x
      from public.stores s
      left join (select store_id, count(*) n, sum(total) total, sum(due) due
                   from public.sales
                  where status = 'posted' and sale_date::date between p_from and p_to
                  group by store_id) sa on sa.store_id = s.id
      left join (select store_id, sum(total) total
                   from public.purchases
                  where status <> 'void' and purchase_date::date between p_from and p_to
                  group by store_id) pu on pu.store_id = s.id
     where s.deleted_at is null
  ) t;
  return jsonb_build_object('ok', true, 'rows', v);
end $$;
grant execute on function public.api_admin_overview(date, date) to anon, authenticated;
