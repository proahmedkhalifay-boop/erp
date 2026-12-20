-- 19_settle: تحصيل من عميل / دفع لمورد يوزّع المبلغ على أقدم المديونيات
create or replace function public.api_settle_party(
  p_party_type text, p_party_id uuid, p_amount numeric, p_account_id uuid default null, p_mode text default 'cash', p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_left numeric := round(coalesce(p_amount, 0), 2);
  v_applied numeric := 0;
  v_rec record; v_take numeric;
  v_voucher uuid; v_no text; v_acc uuid; v_kind text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if v_left <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount', 'message', 'المبلغ لازم يكون أكبر من صفر'); end if;
  if p_party_type not in ('customer','supplier') then return jsonb_build_object('ok', false, 'error', 'bad_party'); end if;

  v_kind := case when p_party_type = 'customer' then 'receipt' else 'payment' end;
  v_acc := p_account_id;
  if v_acc is null then
    select id into v_acc from public.accounts where store_id = v_store and kind = 'cash' and active order by created_at limit 1;
  end if;

  v_no := (case when v_kind = 'receipt' then 'RCV-' else 'PAY-' end)
          || lpad(public.next_number(v_store, v_kind)::text, 5, '0');

  insert into public.vouchers(store_id, voucher_no, kind, account_id, party_type, party_id, amount, mode, note, period_id, user_id)
  values (v_store, v_no, v_kind, v_acc, p_party_type, p_party_id, v_left, coalesce(p_mode,'cash'), p_note,
          public.open_period(v_store), public.current_user_id())
  returning id into v_voucher;

  if p_party_type = 'customer' then
    for v_rec in select id, due from public.sales
      where store_id = v_store and customer_id = p_party_id and status = 'posted' and due > 0
      order by sale_date loop
      exit when v_left <= 0;
      v_take := least(v_left, v_rec.due);
      update public.sales set due = round(due - v_take, 2), paid = round(paid + v_take, 2) where id = v_rec.id;
      v_left := round(v_left - v_take, 2); v_applied := v_applied + v_take;
    end loop;
  else
    for v_rec in select id, due from public.purchases
      where store_id = v_store and supplier_id = p_party_id and status = 'posted' and due > 0
      order by purchase_date loop
      exit when v_left <= 0;
      v_take := least(v_left, v_rec.due);
      update public.purchases set due = round(due - v_take, 2), paid = round(paid + v_take, 2) where id = v_rec.id;
      v_left := round(v_left - v_take, 2); v_applied := v_applied + v_take;
    end loop;
  end if;

  insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, account_id)
  values (v_store, 'cash', case when v_kind = 'receipt' then 'in' else 'out' end, coalesce(p_amount, 0),
          'vouchers', v_voucher, public.open_period(v_store), public.current_user_id(), coalesce(p_note, v_no), v_acc);

  return jsonb_build_object('ok', true, 'voucher_no', v_no, 'applied', v_applied, 'unapplied', v_left);
end $$;

grant execute on function public.api_settle_party to authenticated;
