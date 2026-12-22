-- db/127_cash_flow.sql
-- البند ٦: قائمة التدفقات النقدية — داخل/خارج مقسّم تشغيل/استثمار/تمويل + رصيد افتتاحي وإقفال
create or replace function public.api_report_cash_flow(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_store uuid := public.current_store();
  v_open numeric := 0; v_in numeric := 0; v_out numeric := 0; v_rows jsonb := '[]'::jsonb;
begin
  if not public.has_perm('reports.view') then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح'); end if;
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session', 'message', 'مفيش جلسة'); end if;

  -- رصيد أول الفترة = كل الحركات قبل تاريخ البداية
  select coalesce(sum(case when kind = 'in' then amount else -amount end), 0)
    into v_open
    from public.cash_movements
   where store_id = v_store and (move_date at time zone 'Africa/Cairo')::date < p_from;

  with mv as (
    select
      case
        when coalesce(ref_table,'') in ('assets','asset_purchases','fixed_assets','asset_depreciations') then 'investing'
        when coalesce(ref_table,'') in ('loans','loan','capital','owner','store_subscriptions','subscription_payments','financing') then 'financing'
        else 'operating'
      end as activity,
      case coalesce(ref_table,'')
        when 'sales' then 'مبيعات وتحصيل'
        when 'sales_void' then 'عكس فواتير ملغية'
        when 'sale_payments' then 'مدفوعات فواتير'
        when 'returns' then 'مرتجعات'
        when 'purchases' then 'مشتريات'
        when 'expenses' then 'مصروفات'
        when 'vouchers' then 'سندات'
        when 'dues' then 'تحصيل آجل'
        when 'transfers' then 'تحويلات'
        when 'shifts' then 'ورديات'
        when 'assets' then 'أصول ثابتة'
        when 'asset_purchases' then 'أصول ثابتة'
        when 'fixed_assets' then 'أصول ثابتة'
        when 'loans' then 'قروض'
        when 'loan' then 'قروض'
        when 'capital' then 'رأس مال'
        when 'owner' then 'حساب المالك'
        when 'store_subscriptions' then 'اشتراكات'
        when 'subscription_payments' then 'اشتراكات'
        else coalesce(nullif(ref_table,''), 'أخرى')
      end as label,
      coalesce(sum(case when kind = 'in' then amount else 0 end), 0) as inflow,
      coalesce(sum(case when kind = 'out' then amount else 0 end), 0) as outflow
    from public.cash_movements
    where store_id = v_store
      and (move_date at time zone 'Africa/Cairo')::date between p_from and p_to
    group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'activity', activity,
      'activity_label', case activity when 'investing' then 'استثمار' when 'financing' then 'تمويل' else 'تشغيل' end,
      'label', label, 'inflow', round(inflow,2), 'outflow', round(outflow,2), 'net', round(inflow - outflow,2))
      order by case activity when 'operating' then 1 when 'investing' then 2 else 3 end, inflow desc), '[]'::jsonb)
    into v_rows from mv;

  select coalesce(sum(case when kind = 'in' then amount else 0 end),0),
         coalesce(sum(case when kind = 'out' then amount else 0 end),0)
    into v_in, v_out
    from public.cash_movements
   where store_id = v_store and (move_date at time zone 'Africa/Cairo')::date between p_from and p_to;

  return jsonb_build_object('ok', true, 'rows', v_rows,
    'opening', round(v_open,2), 'inflow', round(v_in,2), 'outflow', round(v_out,2),
    'net', round(v_in - v_out,2), 'closing', round(v_open + v_in - v_out,2));
end $function$;
