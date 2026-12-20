-- 17_doc_edit: تعديل فاتورة بيع (كمية/سعر/خصم/مدفوع) مع إعادة حساب المخزون والخزينة
create or replace function public.api_doc_update(p_type text, p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store();
  v_sale public.sales;
  v_it jsonb; v_line public.sale_items;
  v_sub numeric := 0; v_total numeric; v_paid numeric; v_due numeric; v_disc numeric;
  v_period uuid; v_acc uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_type <> 'sales' then
    return jsonb_build_object('ok', false, 'error', 'not_supported', 'message', 'التعديل متاح لفواتير البيع دلوقتي');
  end if;
  if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;

  select * into v_sale from public.sales where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_sale.status = 'void' then
    return jsonb_build_object('ok', false, 'error', 'voided', 'message', 'الفاتورة ملغية — مش قابلة للتعديل');
  end if;

  for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    select * into v_line from public.sale_items
      where id = (v_it->>'id')::uuid and sale_id = p_id and store_id = v_store;
    if not found then continue; end if;
    if v_it ? 'qty' and coalesce((v_it->>'qty')::numeric, -1) >= 0 then
      v_line.qty := (v_it->>'qty')::numeric;
      v_line.base_qty := round(v_line.qty * coalesce(v_line.factor, 1), 3);
    end if;
    if v_it ? 'unit_price' and coalesce((v_it->>'unit_price')::numeric, -1) >= 0 then
      v_line.unit_price := (v_it->>'unit_price')::numeric;
    end if;
    v_line.total := round(v_line.qty * v_line.unit_price - coalesce(v_line.discount, 0), 2);
    update public.sale_items set qty = v_line.qty, base_qty = v_line.base_qty,
      unit_price = v_line.unit_price, total = v_line.total
      where id = v_line.id;
  end loop;

  v_disc := coalesce((p->>'discount')::numeric, v_sale.discount, 0);
  select coalesce(sum(total), 0) into v_sub from public.sale_items where sale_id = p_id;
  v_total := round(v_sub - v_disc, 2);
  v_paid := coalesce((p->>'paid')::numeric, v_sale.paid, v_total);
  if v_paid < 0 then v_paid := 0; end if;
  v_due := round(v_total - v_paid, 2);
  v_period := coalesce(v_sale.period_id, public.open_period(v_store));

  update public.sales set subtotal = v_sub, discount = v_disc, total = v_total, paid = v_paid, due = v_due,
    notes = coalesce(p->>'notes', notes), updated_at = now() where id = p_id;

  -- إعادة بناء أثر المخزون والخزينة من البنود الحالية
  delete from public.stock_moves where store_id = v_store and ref_table = 'sales' and ref_id = p_id;
  insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
  select v_store, v_sale.warehouse_id, si.item_id, si.unit_id, -si.base_qty, si.cost_price, 'sale', 'sales', p_id, v_period, public.current_user_id()
  from public.sale_items si where si.sale_id = p_id and si.store_id = v_store;
  perform public.recalc_item_stock(v_store);

  select account_id into v_acc from public.cash_movements
    where store_id = v_store and ref_table = 'sales' and ref_id = p_id limit 1;
  delete from public.cash_movements where store_id = v_store and ref_table = 'sales' and ref_id = p_id;
  if v_paid > 0 then
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, account_id)
    values (v_store, case when v_sale.payment_method = 'card' then 'bank' else 'cash' end, 'in', v_paid,
            'sales', p_id, v_period, public.current_user_id(), 'تحصيل فاتورة ' || coalesce(v_sale.invoice_no,'') || ' (بعد تعديل)', v_acc);
  end if;

  return jsonb_build_object('ok', true, 'total', v_total, 'paid', v_paid, 'due', v_due);
end $$;

grant execute on function public.api_doc_update to authenticated;
