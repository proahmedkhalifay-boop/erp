-- 27d: العهدة الافتتاحية مسجلة كحركة دخول، فالمتوقع = الداخل - الخارج (بدون إضافة العهدة مرتين)
create or replace function public.api_shift_summary(p_shift_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_sales numeric := 0; v_returns numeric := 0; v_cash_in numeric := 0; v_cash_out numeric := 0;
  v_count int := 0; v_credit numeric := 0;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select coalesce(sum(total),0), count(*) into v_sales, v_count
    from public.sales where shift_id = s.id and status = 'posted';
  select coalesce(sum(total),0) into v_returns from public.returns
    where store_id = v_store and kind = 'sale' and status <> 'void'
      and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at);
  select coalesce(sum(total),0) into v_credit from public.sales
    where shift_id = s.id and status = 'posted' and due > 0;
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_cash_in, v_cash_out
    from public.cash_movements where shift_id = s.id and account = 'cash';
  return jsonb_build_object('ok', true,
    'shift', to_jsonb(s),
    'sales_total', v_sales, 'sales_count', v_count, 'returns_total', v_returns,
    'credit_total', v_credit,
    'cash_in', v_cash_in, 'cash_out', v_cash_out,
    'expected_cash', round(v_cash_in - v_cash_out, 2));
end $$;

create or replace function public.api_shift_close(p_shift_id uuid, p_counted_cash numeric, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_in numeric := 0; v_out numeric := 0; v_expected numeric;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if s.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'closed', 'message', 'الوردية مقفولة بالفعل'); end if;
  if not (s.user_id = public.current_user_id() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_in, v_out from public.cash_movements where shift_id = s.id and account = 'cash';
  v_expected := round(v_in - v_out, 2);
  update public.shifts set status='closed', closed_at=now(), expected_cash=v_expected,
    counted_cash=p_counted_cash, difference=round(p_counted_cash - v_expected,2),
    notes=p_notes, closed_by=public.current_user_id()
   where id = s.id;
  select * into s from public.shifts where id = p_shift_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s),
    'expected_cash', v_expected, 'counted_cash', p_counted_cash,
    'difference', round(p_counted_cash - v_expected, 2));
end $$;
