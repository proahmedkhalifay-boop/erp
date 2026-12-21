-- 117: حركة الخزينة في البيع تتبع المدفوع الفعلي
-- ============ (٤) api_post_sale تحترم المدفوع ============
create or replace function public.api_post_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store();
  v_lines jsonb := '[]'::jsonb;
  v_paid numeric; v_due numeric; v_disc numeric; v_add numeric; v_sub numeric; v_cost numeric; v_total numeric;
  v_method text := coalesce(p->>'payment_method','cash');
  v_it jsonb; v_serial text; v_item uuid; v_sid uuid; v_bad text[] := '{}'; v_qty numeric;
  v_line_add numeric; v_line_disc numeric; v_line_base numeric;
begin
  -- تحقق السيريالات
  for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    continue when jsonb_array_length(coalesce(v_it->'serials','[]'::jsonb)) = 0;
    v_item := (v_it->>'item_id')::uuid;
    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    if jsonb_array_length(v_it->'serials') <> v_qty then
      return jsonb_build_object('ok', false, 'error', 'serial_count', 'message', 'عدد السيريالات لازم يساوي الكمية المطلوبة');
    end if;
    for v_serial in select jsonb_array_elements_text(v_it->'serials') loop
      select id into v_sid from public.item_serials
        where store_id = v_store and lower(serial) = lower(trim(v_serial)) and item_id = v_item and status = 'in_stock';
      if v_sid is null then v_bad := v_bad || v_serial; end if;
    end loop;
  end loop;
  if array_length(v_bad, 1) is not null then
    return jsonb_build_object('ok', false, 'error', 'serial_unavailable',
      'message', 'السيريالات دي مش متاحة للبيع: ' || array_to_string(v_bad, ', '));
  end if;

  r := public.api_post_sale_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or coalesce((r->>'duplicate')::boolean,false) then
    return r;
  end if;

  -- وسم السيريالات
  for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    continue when jsonb_array_length(coalesce(v_it->'serials','[]'::jsonb)) = 0;
    for v_serial in select jsonb_array_elements_text(v_it->'serials') loop
      update public.item_serials set status = 'sold', sale_id = (r->>'sale_id')::uuid, sale_date = current_date, updated_at = now()
       where store_id = v_store and lower(serial) = lower(trim(v_serial))
         and item_id = (v_it->>'item_id')::uuid and status = 'in_stock';
    end loop;
  end loop;

  -- الخصم/الزيادة: على الفاتورة (نسبة أو مبلغ) + على السطور
  v_sub := coalesce((r->>'subtotal')::numeric, 0);
  v_disc := public.inv_calc(v_sub, coalesce(p->>'discount_type','amount'), coalesce((p->>'discount_value')::numeric, coalesce((r->>'discount')::numeric,0)));
  v_add := public.inv_calc(v_sub, coalesce(p->>'addition_type','amount'), coalesce((p->>'addition_value')::numeric, 0));
  v_total := round(v_sub - v_disc + v_add + coalesce((r->>'tax')::numeric,0), 2);
  -- المدفوع: لو فيه دفعات مفصّلة نستخدم اللي اتحصّل فعلاً، وإلا حسب طريقة الدفع
  if jsonb_array_length(coalesce(p->'payments','[]'::jsonb)) > 0 then
    v_paid := coalesce((r->>'paid')::numeric, 0);
  elsif p ? 'paid' then
    -- المدفوع اللي جاي من الشاشة بيتحترم زي ما هو (كان بيتجاهله ويحسب الفاتورة مدفوعة بالكامل)
    v_paid := coalesce((p->>'paid')::numeric, 0);
  else
    v_paid := case when v_method = 'credit' then 0 else v_total end;
  end if;
  v_paid := least(greatest(v_paid, 0), v_total);
  v_due := round(greatest(v_total - v_paid, 0), 2);

  -- حركة الخزينة تتبع المدفوع الفعلي (كانت بتتسجل بالإجمالي لما مفيش دفعات مفصّلة)
  if jsonb_array_length(coalesce(p->'payments','[]'::jsonb)) = 0 then
    if v_paid > 0 then
      update public.cash_movements set amount = v_paid
       where ref_table = 'sales' and ref_id = (r->>'sale_id')::uuid and amount <> v_paid;
    else
      delete from public.cash_movements where ref_table = 'sales' and ref_id = (r->>'sale_id')::uuid;
    end if;
  end if;

  update public.sales set subtotal = v_sub, discount = v_disc, addition = v_add, total = v_total,
    paid = v_paid, due = v_due, discount_type = coalesce(p->>'discount_type','amount'),
    addition_type = coalesce(p->>'addition_type','amount'),
    payment_method = case when v_paid <= 0 then 'credit'
                          when v_due > 0 then 'mixed'
                          else payment_method end
   where id = (r->>'sale_id')::uuid;

  select coalesce(sum(cost_price*base_qty),0) into v_cost from public.sale_items where sale_id = (r->>'sale_id')::uuid;

  if v_paid > 0 then
    v_lines := v_lines || jsonb_build_object('account', case when v_method='card' then 'bank' else 'cash' end,
      'debit', v_paid, 'memo', 'تحصيل فاتورة');
  end if;
  if v_due > 0 then v_lines := v_lines || jsonb_build_object('account','ar','debit',v_due,'memo','آجل فاتورة'); end if;
  if v_disc > 0 then v_lines := v_lines || jsonb_build_object('account','sales_discount','debit',v_disc,'memo','خصم مسموح به'); end if;
  if v_add > 0 then v_lines := v_lines || jsonb_build_object('account','other_income','credit',v_add,'memo','زيادة على الفاتورة'); end if;
  if v_cost > 0 then
    v_lines := v_lines || jsonb_build_object('account','cogs','debit',v_cost,'memo','تكلفة المبيعات');
    v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_cost,'memo','صرف مخزون');
  end if;
  if v_sub > 0 then v_lines := v_lines || jsonb_build_object('account','sales','credit',v_sub,'memo','مبيعات'); end if;
  perform public.ledger_post(v_store, current_date, 'sale', (r->>'sale_id')::uuid,
    'فاتورة بيع ' || coalesce(r->>'invoice_no',''), v_lines);

  return r || jsonb_build_object('subtotal', v_sub, 'discount', v_disc, 'addition', v_add,
    'total', v_total, 'paid', v_paid, 'due', v_due);
end $$;

grant execute on function public.api_post_sale(jsonb) to authenticated;
