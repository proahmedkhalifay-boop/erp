-- 76: حركة الخزينة اليدوية تدخل الدفاتر + تقفيل اليوم يحسب المصروفات صح
create or replace function public.api_cash_move(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_id uuid; v_kind text; v_acc text; v_amount numeric; v_note text;
begin
  if v_store is null or not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  v_kind := coalesce(p->>'kind','out');
  v_acc := coalesce(p->>'account','cash');
  v_amount := coalesce((p->>'amount')::numeric, 0);
  v_note := coalesce(nullif(trim(p->>'note'),''), case when v_kind='in' then 'إيداع' else 'مصروف' end);
  if v_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount', 'message', 'المبلغ لازم يكون أكبر من صفر'); end if;

  insert into public.cash_movements(store_id, account, kind, amount, period_id, user_id, note, cost_center_id)
  values (v_store, v_acc, v_kind, v_amount, public.open_period(v_store), public.current_user_id(),
          v_note, nullif(p->>'cost_center_id','')::uuid)
  returning id into v_id;

  -- القيد: مصروف → مدين مصروفات / دائن خزينة أو بنك. إيداع → مدين خزينة أو بنك / دائن إيرادات أخرى
  if v_kind = 'in' then
    perform public.ledger_post(v_store, current_date, 'cash_move', v_id, v_note,
      jsonb_build_array(
        jsonb_build_object('account', case when v_acc='bank' then 'bank' else 'cash' end, 'debit', v_amount, 'memo', v_note),
        jsonb_build_object('account','other_income','credit', v_amount, 'memo', v_note)));
  else
    perform public.ledger_post(v_store, current_date, 'cash_move', v_id, v_note,
      jsonb_build_array(
        jsonb_build_object('account','expense_default','debit', v_amount, 'memo', v_note),
        jsonb_build_object('account', case when v_acc='bank' then 'bank' else 'cash' end, 'credit', v_amount, 'memo', v_note)));
  end if;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_day_close(p_day date default ((now() at time zone 'Africa/Cairo'))::date)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_store uuid := public.current_store();
  v_sales numeric; v_returns numeric; v_purch numeric; v_cash_in numeric; v_cash_out numeric;
  v_exp numeric; v_count int;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(sum(total),0), count(*) into v_sales, v_count from public.sales
    where store_id = v_store and status = 'posted' and (sale_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(total),0) into v_returns from public.returns
    where store_id = v_store and kind = 'sale' and (return_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(paid),0) into v_purch from public.purchases
    where store_id = v_store and (purchase_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(amount) filter (where kind = 'in'),0), coalesce(sum(amount) filter (where kind = 'out'),0)
    into v_cash_in, v_cash_out from public.cash_movements
    where store_id = v_store and account = 'cash' and (move_date at time zone 'Africa/Cairo')::date = p_day;
  select coalesce(sum(amount),0) into v_exp from public.cash_movements
    where store_id = v_store and kind = 'out'
      and coalesce(ref_table,'') not in ('purchases','returns','transfers','sales','shifts')
      and (move_date at time zone 'Africa/Cairo')::date = p_day;
  return jsonb_build_object('ok', true, 'day', p_day, 'invoices', v_count, 'sales_total', v_sales,
    'sale_returns', v_returns, 'purchases_paid', v_purch, 'cash_in', v_cash_in, 'cash_out', v_cash_out,
    'expenses', v_exp, 'cash_net', round(v_cash_in - v_cash_out, 2));
end $$;
