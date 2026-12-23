-- db/128_rebuild_cash_from_sales.sql
-- إصلاح أرقام الخزينة بعد تصفير جزئي: إعادة بناء حركات الخزينة من الفواتير
create or replace function public.api_rebuild_cash_from_sales(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_store uuid := coalesce(p_store, public.current_store());
  v_s record; v_removed int := 0; v_ins int := 0; v_in numeric := 0; v_out numeric := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_store'); end if;
  if not (public.is_super() or (v_store = public.current_store() and public.can_manage())) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط');
  end if;

  delete from public.cash_movements
   where store_id = v_store and coalesce(ref_table, '') in ('sales', 'sales_void');
  get diagnostics v_removed = row_count;

  for v_s in select * from public.sales where store_id = v_store and coalesce(paid, 0) > 0 loop
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, move_date, shift_id)
    values (v_store, case when v_s.payment_method = 'card' then 'bank' else 'cash' end, 'in', v_s.paid,
            'sales', v_s.id, v_s.period_id, v_s.user_id,
            'تحصيل فاتورة ' || coalesce(v_s.invoice_no, ''), v_s.sale_date::date, v_s.shift_id);
    v_ins := v_ins + 1; v_in := v_in + v_s.paid;

    if v_s.status = 'void' then
      insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, move_date, shift_id)
      values (v_store, case when v_s.payment_method = 'card' then 'bank' else 'cash' end, 'out', v_s.paid,
              'sales_void', v_s.id, v_s.period_id, v_s.user_id,
              'إلغاء فاتورة ' || coalesce(v_s.invoice_no, ''), coalesce(v_s.voided_at::date, v_s.sale_date::date), v_s.shift_id);
      v_ins := v_ins + 1; v_out := v_out + v_s.paid;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'removed', v_removed, 'inserted', v_ins,
    'cash_in', round(v_in, 2), 'cash_out', round(v_out, 2), 'net', round(v_in - v_out, 2),
    'ledger_balance', round((select coalesce(sum(case when kind = 'in' then amount else -amount end), 0)
                              from public.cash_movements where store_id = v_store), 2));
end $function$;
