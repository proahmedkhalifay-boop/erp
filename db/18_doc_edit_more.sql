-- 18_doc_edit_more: تعديل فواتير الشراء والمرتجعات والسندات
create or replace function public.api_doc_update(p_type text, p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_sale public.sales; v_pur public.purchases; v_ret public.returns; v_vou public.vouchers;
  v_it jsonb; v_si public.sale_items; v_pi public.purchase_items; v_ri public.return_items;
  v_sub numeric := 0; v_total numeric; v_paid numeric; v_due numeric; v_disc numeric;
  v_period uuid; v_acc uuid; v_amt numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;

  if p_type = 'sales' then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    select * into v_sale from public.sales where id = p_id and store_id = v_store;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    if v_sale.status = 'void' then return jsonb_build_object('ok', false, 'error', 'voided', 'message', 'الفاتورة ملغية — مش قابلة للتعديل'); end if;

    for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
      select * into v_si from public.sale_items where id = (v_it->>'id')::uuid and sale_id = p_id and store_id = v_store;
      if not found then continue; end if;
      if v_it ? 'qty' and coalesce((v_it->>'qty')::numeric, -1) >= 0 then
        v_si.qty := (v_it->>'qty')::numeric; v_si.base_qty := round(v_si.qty * coalesce(v_si.factor,1), 3);
      end if;
      if v_it ? 'unit_price' and coalesce((v_it->>'unit_price')::numeric, -1) >= 0 then
        v_si.unit_price := (v_it->>'unit_price')::numeric;
      end if;
      v_si.total := round(v_si.qty * v_si.unit_price - coalesce(v_si.discount,0), 2);
      update public.sale_items set qty = v_si.qty, base_qty = v_si.base_qty, unit_price = v_si.unit_price, total = v_si.total where id = v_si.id;
    end loop;
    v_disc := coalesce((p->>'discount')::numeric, v_sale.discount, 0);
    select coalesce(sum(total),0) into v_sub from public.sale_items where sale_id = p_id;
    v_total := round(v_sub - v_disc, 2);
    v_paid := coalesce((p->>'paid')::numeric, v_sale.paid, v_total);
    if v_paid < 0 then v_paid := 0; end if;
    v_due := round(v_total - v_paid, 2);
    v_period := coalesce(v_sale.period_id, public.open_period(v_store));
    update public.sales set subtotal = v_sub, discount = v_disc, total = v_total, paid = v_paid, due = v_due, updated_at = now() where id = p_id;
    delete from public.stock_moves where store_id = v_store and ref_table = 'sales' and ref_id = p_id;
    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
    select v_store, v_sale.warehouse_id, si.item_id, si.unit_id, -si.base_qty, si.cost_price, 'sale', 'sales', p_id, v_period, public.current_user_id()
    from public.sale_items si where si.sale_id = p_id and si.store_id = v_store;
    perform public.recalc_item_stock(v_store);
    select account_id into v_acc from public.cash_movements where store_id = v_store and ref_table = 'sales' and ref_id = p_id limit 1;
    delete from public.cash_movements where store_id = v_store and ref_table = 'sales' and ref_id = p_id;
    if v_paid > 0 then
      insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, account_id)
      values (v_store, case when v_sale.payment_method = 'card' then 'bank' else 'cash' end, 'in', v_paid, 'sales', p_id, v_period,
              public.current_user_id(), 'تحصيل فاتورة ' || coalesce(v_sale.invoice_no,'') || ' (بعد تعديل)', v_acc);
    end if;
    return jsonb_build_object('ok', true, 'total', v_total, 'paid', v_paid, 'due', v_due);

  elsif p_type = 'purchases' then
    if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    select * into v_pur from public.purchases where id = p_id and store_id = v_store;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    if v_pur.status = 'void' then return jsonb_build_object('ok', false, 'error', 'voided', 'message', 'الفاتورة ملغية — مش قابلة للتعديل'); end if;

    for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
      select * into v_pi from public.purchase_items where id = (v_it->>'id')::uuid and purchase_id = p_id and store_id = v_store;
      if not found then continue; end if;
      if v_it ? 'qty' and coalesce((v_it->>'qty')::numeric, -1) >= 0 then
        v_pi.qty := (v_it->>'qty')::numeric; v_pi.base_qty := round(v_pi.qty * coalesce(v_pi.factor,1), 3);
      end if;
      if v_it ? 'unit_price' and coalesce((v_it->>'unit_price')::numeric, -1) >= 0 then
        v_pi.unit_price := (v_it->>'unit_price')::numeric;
      end if;
      v_pi.total := round(v_pi.qty * v_pi.unit_price - coalesce(v_pi.discount,0), 2);
      update public.purchase_items set qty = v_pi.qty, base_qty = v_pi.base_qty, unit_price = v_pi.unit_price, total = v_pi.total where id = v_pi.id;
    end loop;
    v_disc := coalesce((p->>'discount')::numeric, v_pur.discount, 0);
    select coalesce(sum(total),0) into v_sub from public.purchase_items where purchase_id = p_id;
    v_total := round(v_sub - v_disc, 2);
    v_paid := coalesce((p->>'paid')::numeric, v_pur.paid, v_total);
    if v_paid < 0 then v_paid := 0; end if;
    v_due := round(v_total - v_paid, 2);
    v_period := coalesce(v_pur.period_id, public.open_period(v_store));
    update public.purchases set subtotal = v_sub, discount = v_disc, total = v_total, paid = v_paid, due = v_due, updated_at = now() where id = p_id;
    delete from public.stock_moves where store_id = v_store and ref_table = 'purchases' and ref_id = p_id;
    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
    select v_store, v_pur.warehouse_id, pi.item_id, pi.unit_id, pi.base_qty, pi.unit_price, 'purchase', 'purchases', p_id, v_period, public.current_user_id()
    from public.purchase_items pi where pi.purchase_id = p_id and pi.store_id = v_store;
    perform public.recalc_item_stock(v_store);
    -- إعادة حساب المتوسط المرجح من حركات الشراء والرصيد الافتتاحي
    update public.item_stock s set avg_cost = coalesce((
      select case when sum(m.qty) > 0 then round(sum(m.qty * m.unit_cost) / sum(m.qty), 4) else s.avg_cost end
      from public.stock_moves m
      where m.store_id = v_store and m.warehouse_id = s.warehouse_id and m.item_id = s.item_id
        and m.kind in ('purchase','opening')), s.avg_cost)
    where s.store_id = v_store;
    select account_id into v_acc from public.cash_movements where store_id = v_store and ref_table = 'purchases' and ref_id = p_id limit 1;
    delete from public.cash_movements where store_id = v_store and ref_table = 'purchases' and ref_id = p_id;
    if v_paid > 0 then
      insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, account_id)
      values (v_store, 'cash', 'out', v_paid, 'purchases', p_id, v_period, public.current_user_id(),
              'دفع فاتورة ' || coalesce(v_pur.invoice_no,'') || ' (بعد تعديل)', v_acc);
    end if;
    return jsonb_build_object('ok', true, 'total', v_total, 'paid', v_paid, 'due', v_due);

  elsif p_type = 'returns' then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    select * into v_ret from public.returns where id = p_id and store_id = v_store;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    if v_ret.status = 'void' then return jsonb_build_object('ok', false, 'error', 'voided', 'message', 'المرتجع ملغي — مش قابل للتعديل'); end if;
    for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
      select * into v_ri from public.return_items where id = (v_it->>'id')::uuid and return_id = p_id and store_id = v_store;
      if not found then continue; end if;
      if v_it ? 'qty' and coalesce((v_it->>'qty')::numeric, -1) >= 0 then
        v_ri.qty := (v_it->>'qty')::numeric; v_ri.base_qty := v_ri.qty;
      end if;
      if v_it ? 'unit_price' and coalesce((v_it->>'unit_price')::numeric, -1) >= 0 then
        v_ri.unit_price := (v_it->>'unit_price')::numeric;
      end if;
      v_ri.total := round(v_ri.qty * v_ri.unit_price, 2);
      update public.return_items set qty = v_ri.qty, base_qty = v_ri.base_qty, unit_price = v_ri.unit_price, total = v_ri.total where id = v_ri.id;
    end loop;
    select coalesce(sum(total),0) into v_sub from public.return_items where return_id = p_id;
    v_total := round(v_sub, 2);
    v_period := coalesce(v_ret.period_id, public.open_period(v_store));
    update public.returns set total = v_total, reason = coalesce(p->>'reason', reason), updated_at = now() where id = p_id;
    delete from public.stock_moves where store_id = v_store and ref_table = 'returns' and ref_id = p_id;
    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
    select v_store, v_ret.warehouse_id, ri.item_id, ri.unit_id,
           case when v_ret.kind = 'sale' then ri.base_qty else -ri.base_qty end,
           ri.unit_price,
           case when v_ret.kind = 'sale' then 'return_in' else 'return_out' end,
           'returns', p_id, v_period, public.current_user_id()
    from public.return_items ri where ri.return_id = p_id and ri.store_id = v_store;
    perform public.recalc_item_stock(v_store);
    delete from public.cash_movements where store_id = v_store and ref_table = 'returns' and ref_id = p_id;
    if v_total > 0 then
      insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note)
      values (v_store, 'cash', case when v_ret.kind = 'sale' then 'out' else 'in' end, v_total, 'returns', p_id, v_period,
              public.current_user_id(), case when v_ret.kind = 'sale' then 'مرتجع بيع (بعد تعديل)' else 'مرتجع شراء (بعد تعديل)' end);
    end if;
    return jsonb_build_object('ok', true, 'total', v_total);

  elsif p_type = 'vouchers' then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    select * into v_vou from public.vouchers where id = p_id and store_id = v_store;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
    if v_vou.status = 'void' then return jsonb_build_object('ok', false, 'error', 'voided', 'message', 'السند ملغي — مش قابل للتعديل'); end if;
    v_amt := coalesce((p->>'amount')::numeric, v_vou.amount);
    if v_amt <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount', 'message', 'المبلغ لازم يكون أكبر من صفر'); end if;
    update public.vouchers set amount = v_amt, note = coalesce(p->>'note', note) where id = p_id;
    delete from public.cash_movements where store_id = v_store and ref_table = 'vouchers' and ref_id = p_id;
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, account_id)
    values (v_store, case when v_vou.kind = 'receipt' then 'cash' else 'cash' end,
            case when v_vou.kind = 'receipt' then 'in' else 'out' end, v_amt, 'vouchers', p_id,
            coalesce(v_vou.period_id, public.open_period(v_store)), public.current_user_id(),
            coalesce(p->>'note', v_vou.note, v_vou.voucher_no), v_vou.account_id);
    return jsonb_build_object('ok', true, 'amount', v_amt);
  end if;

  return jsonb_build_object('ok', false, 'error', 'bad_type');
end $$;

grant execute on function public.api_doc_update to authenticated;
