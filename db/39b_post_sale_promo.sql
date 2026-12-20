-- 39b: ترحيل بيع بالوردية والدفع المقسّم ومنع البيع بدون رصيد وحد الخصم + ضريبة لكل صنف + قائمة أسعار
create or replace function public.api_post_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_wh uuid := (p->>'warehouse_id')::uuid;
  v_period uuid; v_inv text;
  v_items jsonb := coalesce(p->'items','[]'::jsonb);
  v_it jsonb; v_item public.items;
  v_qty numeric; v_factor numeric; v_base numeric; v_price numeric; v_disc numeric;
  v_sub numeric := 0; v_tax numeric := 0; v_total numeric := 0; v_disc_total numeric := 0;
  v_line_total numeric; v_cost numeric; v_paid numeric; v_due numeric;
  v_method text := coalesce(p->>'payment_method','cash');
  v_exists uuid; v_count int := 0;
  v_avail numeric; v_short jsonb := '[]'::jsonb;
  v_shift uuid; v_s public.shifts; v_role text; v_sess_user public.app_users;
  v_settings public.store_settings;
  v_approver uuid; v_pin text := nullif(p->>'approval_pin','');
  v_disc_pct numeric;
  v_pay jsonb := coalesce(p->'payments','[]'::jsonb); v_p jsonb; v_paid_sum numeric := 0; v_methods int := 0;
  v_rate numeric; v_line_tax numeric := 0;
  v_redeem numeric := coalesce((p->>'redeem_points')::numeric, 0); v_redeem_value numeric := 0;
  v_cust public.customers; v_award numeric := 0; v_promo numeric := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بالبيع'); end if;
  if v_wh is null then v_wh := public.current_warehouse(); end if;
  if v_wh is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse', 'message', 'اختر المخزن الأول'); end if;
  if not public.in_scope_wh(v_wh) then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'المخزن ده مش ضمن صلاحياتك'); end if;
  select id into v_exists from public.sales where id = v_id;
  if v_exists is not null then return jsonb_build_object('ok', true, 'sale_id', v_id, 'duplicate', true); end if;
  if jsonb_array_length(v_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'الفاتورة فاضية');
  end if;
  select * into v_settings from public.store_settings where store_id = v_store;
  select * into v_sess_user from public.app_users where id = public.current_user_id();
  v_role := coalesce(v_sess_user.role, '');

  -- الوردية: الكاشير لازم يفتح وردية الأول
  if v_role = 'cashier' then
    select * into v_s from public.shifts where store_id = v_store and user_id = public.current_user_id() and status = 'open' limit 1;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'no_shift', 'message', 'افتح وردية الأول (مبلغ افتتاحي) قبل البيع');
    end if;
    v_shift := v_s.id;
  else
    v_shift := coalesce(nullif(p->>'shift_id','')::uuid,
      (select id from public.shifts where store_id = v_store and user_id = public.current_user_id() and status = 'open' limit 1));
  end if;

  -- حساب الإجماليات وفحص الرصيد قبل أي كتابة
  for v_it in select * from jsonb_array_elements(v_items) loop
    select * into v_item from public.items where id = (v_it->>'item_id')::uuid and store_id = v_store;
    if not found then continue; end if;
    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    v_factor := coalesce((v_it->>'factor')::numeric, 1);
    v_base := v_qty * v_factor;
    v_price := coalesce((v_it->>'unit_price')::numeric,
      public.item_price_for(v_item.id, nullif(v_it->>'unit_id','')::uuid, nullif(p->>'price_list_id','')::uuid),
      v_item.sale_price);
    v_disc := coalesce((v_it->>'discount')::numeric, 0);
    v_sub := v_sub + round(v_qty * v_price - v_disc, 2);
    v_count := v_count + 1;
    if not coalesce(v_settings.allow_negative_stock, false) then
      select coalesce(qty, 0) into v_avail from public.item_stock
        where store_id = v_store and warehouse_id = v_wh and item_id = v_item.id;
      if coalesce(v_avail, 0) < v_base then
        v_short := v_short || jsonb_build_object('name', v_item.name, 'available', coalesce(v_avail,0), 'requested', v_base);
      end if;
    end if;
  end loop;

  if v_count = 0 then return jsonb_build_object('ok', false, 'error', 'no_items', 'message', 'مفيش أصناف صحيحة'); end if;

  if jsonb_array_length(v_short) > 0 then
    return jsonb_build_object('ok', false, 'error', 'insufficient_stock', 'message',
      'الرصيد مش كافي: ' || (select string_agg(x->>'name' || ' (متاح ' || (x->>'available') || ')', '، ')
                             from jsonb_array_elements(v_short) x), 'items', v_short);
  end if;

  -- عروض تلقائية (اشتري X وخد Y / نسبة على صنف أو قسم)
  for v_it in select value from jsonb_array_elements(v_items) loop
    select * into v_item from public.items where id = (v_it->>'item_id')::uuid and store_id = v_store;
    if not found then continue; end if;
    v_promo := v_promo + public.promo_discount_for(v_item.id, v_item.category_id,
      coalesce((v_it->>'qty')::numeric,0),
      coalesce((v_it->>'unit_price')::numeric, public.item_price_for(v_item.id, nullif(v_it->>'unit_id','')::uuid, nullif(p->>'price_list_id','')::uuid), v_item.sale_price));
  end loop;
  v_promo := least(round(v_promo, 2), v_sub);

  v_disc_total := coalesce((p->>'discount')::numeric, 0);
  if coalesce(v_settings.tax_inclusive, true) then
    v_total := round(v_sub - v_disc_total - v_promo, 2);
  else
    v_total := round(v_sub - v_disc_total - v_promo + v_tax, 2);
  end if;

  -- حد الخصم: فوق الحد لازم موافقة مدير بالـPIN
  if v_sub > 0 then
    v_disc_pct := round((v_disc_total / v_sub) * 100, 2);
    if v_disc_pct > coalesce(v_settings.max_discount_pct, 100) then
      if v_pin is null then
        return jsonb_build_object('ok', false, 'error', 'need_approval', 'message',
          'الخصم ' || v_disc_pct || '% أكبر من الحد المسموح (' || coalesce(v_settings.max_discount_pct,0) || '%) — محتاج موافقة مدير بالـPIN');
      end if;
      v_approver := (public.api_verify_pin(v_pin)->>'user_id')::uuid;
      if v_approver is null then
        return jsonb_build_object('ok', false, 'error', 'need_approval', 'message', 'الـPIN غلط أو المستخدم مش معاه صلاحية الموافقة');
      end if;
    end if;
  end if;

  -- نقاط الولاء: استبدال
  if v_redeem > 0 and nullif(p->>'customer_id','') is not null then
    select * into v_cust from public.customers where id = (p->>'customer_id')::uuid and store_id = v_store;
    if found then
      v_redeem := least(v_redeem, coalesce(v_cust.loyalty_points, 0));
      v_redeem_value := round(v_redeem * coalesce(v_settings.point_value, 0), 2);
      v_redeem_value := least(v_redeem_value, v_total);
      v_total := round(v_total - v_redeem_value, 2);
    end if;
  end if;

  v_period := public.open_period(v_store);
  v_inv := coalesce((select invoice_prefix from public.store_settings where store_id = v_store), 'INV')
           || '-' || lpad(public.next_number(v_store, 'sale')::text, 5, '0');

  insert into public.sales(id, store_id, warehouse_id, customer_id, invoice_no, period_id, subtotal, discount, tax, total, paid, due, payment_method, status, user_id, notes, shift_id)
  values (v_id, v_store, v_wh, nullif(p->>'customer_id','')::uuid, v_inv, v_period, 0, 0, 0, 0, 0, 0, v_method, 'posted', public.current_user_id(), p->>'notes', v_shift);

  for v_it in select * from jsonb_array_elements(v_items) loop
    select * into v_item from public.items where id = (v_it->>'item_id')::uuid and store_id = v_store;
    if not found then continue; end if;
    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    v_factor := coalesce((v_it->>'factor')::numeric, 1);
    v_base := v_qty * v_factor;
    v_price := coalesce((v_it->>'unit_price')::numeric,
      public.item_price_for(v_item.id, nullif(v_it->>'unit_id','')::uuid, nullif(p->>'price_list_id','')::uuid),
      v_item.sale_price);
    v_disc := coalesce((v_it->>'discount')::numeric, 0);
    v_line_total := round(v_qty * v_price - v_disc, 2);
    v_rate := coalesce(v_item.tax_rate, v_settings.default_tax_rate, 0);
    if coalesce(v_settings.tax_inclusive, true) then
      v_line_tax := round(v_line_total * v_rate / (100 + v_rate), 2);
    else
      v_line_tax := round(v_line_total * v_rate / 100, 2);
    end if;
    v_tax := v_tax + v_line_tax;
    select coalesce(avg_cost, 0) into v_cost from public.item_stock
      where store_id = v_store and warehouse_id = v_wh and item_id = v_item.id;
    v_cost := coalesce(v_cost, 0);

    insert into public.sale_items(store_id, sale_id, item_id, unit_id, qty, factor, base_qty, unit_price, cost_price, discount, tax, total, barcode_used)
    values (v_store, v_id, v_item.id, nullif(v_it->>'unit_id','')::uuid, v_qty, v_factor, v_base, v_price, v_cost, v_disc, v_line_tax, v_line_total, v_it->>'barcode');

    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id)
    values (v_store, v_wh, v_item.id, nullif(v_it->>'unit_id','')::uuid, -v_base, v_cost, 'sale', 'sales', v_id, v_period, public.current_user_id());

    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    values (v_store, v_wh, v_item.id, -v_base, v_cost)
    on conflict (store_id, warehouse_id, item_id) do update
      set qty = public.item_stock.qty - v_base, updated_at = now();

    -- FEFO: نستهلك من الباتشات الأقرب انتهاءً
    if coalesce(v_item.track_expiry, false) then
      perform public.consume_batches_fefo(v_item.id, v_wh, v_base);
    end if;
  end loop;

  -- الدفع: كاش / فيزا / آجل (مقسّم)
  if jsonb_array_length(v_pay) = 0 then
    v_pay := jsonb_build_array(jsonb_build_object('method', v_method, 'amount',
      case when v_method = 'credit' then coalesce((p->>'paid')::numeric, 0) else v_total end));
  end if;
  for v_p in select value from jsonb_array_elements(v_pay) loop
    if coalesce((v_p->>'amount')::numeric, 0) <= 0 then continue; end if;
    insert into public.sale_payments(store_id, sale_id, method, amount, account_id)
    values (v_store, v_id, coalesce(v_p->>'method','cash'), coalesce((v_p->>'amount')::numeric, 0),
            nullif(v_p->>'account_id','')::uuid);
    if coalesce(v_p->>'method','cash') <> 'credit' then
      v_paid_sum := v_paid_sum + coalesce((v_p->>'amount')::numeric, 0);
    end if;
  end loop;
  select count(distinct method) into v_methods from public.sale_payments where sale_id = v_id and method <> 'credit';
  v_paid := round(least(v_paid_sum, v_total), 2);
  v_due := round(v_total - v_paid, 2);
  if v_due > 0 then
    v_method := case when v_paid_sum > 0 then 'mixed' else 'credit' end;
  elsif v_methods > 1 then
    v_method := 'mixed';
  else
    v_method := coalesce((select method from public.sale_payments where sale_id = v_id and method <> 'credit' limit 1), 'cash');
  end if;

  update public.sales set subtotal = v_sub, discount = v_disc_total, tax = v_tax,
    total = v_total, paid = v_paid, due = v_due, payment_method = v_method,
    discount_approved_by = v_approver
   where id = v_id;

  insert into public.cash_movements(store_id, account, account_id, kind, amount, ref_table, ref_id, period_id, user_id, note, shift_id)
  select v_store,
         case when sp.method = 'card' then 'bank' else 'cash' end,
         sp.account_id, 'in', sp.amount, 'sales', v_id, v_period, public.current_user_id(),
         'تحصيل فاتورة ' || v_inv, v_shift
    from public.sale_payments sp where sp.sale_id = v_id and sp.method <> 'credit' and sp.amount > 0;

  -- نقاط الولاء: كسب + خصم المستبدل
  if nullif(p->>'customer_id','') is not null then
    v_award := floor(v_total * coalesce(v_settings.points_per_egp, 0));
    update public.customers
       set loyalty_points = greatest(0, coalesce(loyalty_points,0) - v_redeem + v_award)
     where id = (p->>'customer_id')::uuid and store_id = v_store;
  end if;

  return jsonb_build_object('ok', true, 'sale_id', v_id, 'invoice_no', v_inv,
    'promo_discount', v_promo, 'points_awarded', v_award, 'points_redeemed', v_redeem, 'points_value', v_redeem_value,
    'subtotal', v_sub, 'discount', v_disc_total, 'total', v_total, 'paid', v_paid, 'due', v_due,
    'shift_id', v_shift, 'discount_approved_by', v_approver);
exception when others then
  -- تراجع كامل: مفيش فاتورة نص-نص
  delete from public.sale_payments where sale_id = v_id;
  delete from public.sale_items where sale_id = v_id;
  delete from public.stock_moves where ref_table = 'sales' and ref_id = v_id;
  update public.item_stock s set qty = coalesce((select sum(m.qty) from public.stock_moves m
      where m.item_id = s.item_id and m.warehouse_id = s.warehouse_id), 0)
   where s.store_id = v_store;
  delete from public.sales where id = v_id;
  return jsonb_build_object('ok', false, 'error', 'exception', 'message', SQLERRM);
end $$;

grant execute on function public.api_post_sale to authenticated;
