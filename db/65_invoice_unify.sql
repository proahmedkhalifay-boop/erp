-- 65: توحيد الفواتير (بيع/شراء/مرتجع) — خصم وزيادة بالنسبة أو بالمبلغ على السطر والفاتورة
alter table public.sales add column if not exists addition numeric not null default 0;
alter table public.sales add column if not exists discount_type text default 'amount';
alter table public.sales add column if not exists addition_type text default 'amount';
alter table public.purchases add column if not exists addition numeric not null default 0;
alter table public.purchases add column if not exists discount_type text default 'amount';
alter table public.purchases add column if not exists addition_type text default 'amount';
alter table public.sale_items add column if not exists addition numeric not null default 0;
alter table public.purchase_items add column if not exists addition numeric not null default 0;
alter table public.returns add column if not exists discount numeric not null default 0;
alter table public.returns add column if not exists addition numeric not null default 0;

-- دالة مساعدة: حساب الخصم/الزيادة
create or replace function public.inv_calc(p_base numeric, p_type text, p_value numeric)
returns numeric language sql immutable as $$
  select case
    when coalesce(p_value,0) = 0 then 0
    when coalesce(p_type,'amount') = 'percent' then round(coalesce(p_base,0) * coalesce(p_value,0) / 100.0, 2)
    else round(coalesce(p_value,0), 2)
  end
$$;

-- ============ بيع ============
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
  v_paid := case when v_method = 'credit' then coalesce((p->>'paid')::numeric, 0) else v_total end;
  if v_method = 'credit' and coalesce((p->>'paid')::numeric,0) > 0 then
    v_paid := coalesce((p->>'paid')::numeric, 0);
  end if;
  v_due := round(greatest(v_total - v_paid, 0), 2);

  update public.sales set subtotal = v_sub, discount = v_disc, addition = v_add, total = v_total,
    paid = v_paid, due = v_due, discount_type = coalesce(p->>'discount_type','amount'),
    addition_type = coalesce(p->>'addition_type','amount')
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

-- ============ شراء ============
create or replace function public.api_post_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store(); v_lines jsonb := '[]'::jsonb;
  v_paid numeric; v_due numeric; v_total numeric; v_sub numeric; v_disc numeric; v_add numeric;
  v_method text := coalesce(p->>'payment_method','cash');
begin
  r := public.api_post_purchase_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or coalesce((r->>'duplicate')::boolean,false) then
    return r;
  end if;
  v_sub := coalesce((r->>'total')::numeric,0) + coalesce((r->>'discount')::numeric,0);
  v_disc := public.inv_calc(v_sub, coalesce(p->>'discount_type','amount'), coalesce((p->>'discount_value')::numeric, coalesce((r->>'discount')::numeric,0)));
  v_add := public.inv_calc(v_sub, coalesce(p->>'addition_type','amount'), coalesce((p->>'addition_value')::numeric, 0));
  v_total := round(v_sub - v_disc + v_add, 2);
  v_paid := coalesce((r->>'paid')::numeric, 0);
  if v_paid > v_total then v_paid := v_total; end if;
  v_due := round(greatest(v_total - v_paid, 0), 2);

  update public.purchases set subtotal = v_sub, discount = v_disc, addition = v_add, total = v_total,
    paid = v_paid, due = v_due, discount_type = coalesce(p->>'discount_type','amount'),
    addition_type = coalesce(p->>'addition_type','amount')
   where id = (r->>'purchase_id')::uuid;

  if v_total > 0 then v_lines := v_lines || jsonb_build_object('account','inventory','debit',v_total,'memo','مخزون مشتريات'); end if;
  if v_paid > 0 then
    v_lines := v_lines || jsonb_build_object('account', case when v_method='card' then 'bank' else 'cash' end,
      'credit', v_paid, 'memo', 'دفع مشتريات');
  end if;
  if v_due > 0 then v_lines := v_lines || jsonb_build_object('account','ap','credit',v_due,'memo','آجل مشتريات'); end if;
  perform public.ledger_post(v_store, current_date, 'purchase', (r->>'purchase_id')::uuid,
    'فاتورة شراء ' || coalesce(r->>'invoice_no',''), v_lines);
  return r || jsonb_build_object('subtotal', v_sub, 'discount', v_disc, 'addition', v_add,
    'total', v_total, 'paid', v_paid, 'due', v_due);
end $$;
grant execute on function public.api_post_purchase(jsonb) to authenticated;

-- ============ مرتجع: خصم/زيادة ============
create or replace function public.api_post_return(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store(); v_lines jsonb := '[]'::jsonb;
  v_kind text := coalesce(p->>'kind','sale'); v_total numeric; v_disc numeric; v_add numeric;
begin
  r := public.api_post_return_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true then return r; end if;
  select total into v_total from public.returns where id = (r->>'return_id')::uuid;
  v_total := coalesce(v_total, 0);
  v_disc := public.inv_calc(v_total, coalesce(p->>'discount_type','amount'), coalesce((p->>'discount_value')::numeric, 0));
  v_add := public.inv_calc(v_total, coalesce(p->>'addition_type','amount'), coalesce((p->>'addition_value')::numeric, 0));
  v_total := round(v_total - v_disc + v_add, 2);
  update public.returns set discount = v_disc, addition = v_add, total = v_total where id = (r->>'return_id')::uuid;
  if v_total <= 0 then return r || jsonb_build_object('total', 0); end if;
  if v_kind = 'sale' then
    v_lines := v_lines || jsonb_build_object('account','sales_returns','debit',v_total,'memo','مرتجع مبيعات');
    v_lines := v_lines || jsonb_build_object('account','cash','credit',v_total,'memo','رد نقدي');
  else
    v_lines := v_lines || jsonb_build_object('account','cash','debit',v_total,'memo','استرداد من مورد');
    v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_total,'memo','خروج مخزون مرتجع');
  end if;
  perform public.ledger_post(v_store, current_date, 'return_'||v_kind, (r->>'return_id')::uuid, 'مرتجع ' || v_kind, v_lines);
  return r || jsonb_build_object('total', v_total, 'discount', v_disc, 'addition', v_add);
end $$;
grant execute on function public.api_post_return(jsonb) to authenticated;

-- كشف حساب عميل/مورد (فواتير + سداد)
create or replace function public.api_party_statement(p_type text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_rows jsonb; v_name text; v_total numeric; v_paid numeric; v_due numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_type = 'customer' then
    select name into v_name from public.customers where id = p_id and store_id = v_store;
    select coalesce(jsonb_agg(jsonb_build_object('date', sale_date, 'doc', invoice_no, 'total', total,
      'paid', paid, 'due', due) order by sale_date desc), '[]'::jsonb),
      coalesce(sum(total),0), coalesce(sum(paid),0), coalesce(sum(due),0)
      into v_rows, v_total, v_paid, v_due
      from public.sales where store_id = v_store and customer_id = p_id and status = 'posted';
  else
    select name into v_name from public.suppliers where id = p_id and store_id = v_store;
    select coalesce(jsonb_agg(jsonb_build_object('date', purchase_date, 'doc', invoice_no, 'total', total,
      'paid', paid, 'due', due) order by purchase_date desc), '[]'::jsonb),
      coalesce(sum(total),0), coalesce(sum(paid),0), coalesce(sum(due),0)
      into v_rows, v_total, v_paid, v_due
      from public.purchases where store_id = v_store and supplier_id = p_id and status = 'posted';
  end if;
  return jsonb_build_object('ok', true, 'name', v_name, 'rows', v_rows,
    'total', v_total, 'paid', v_paid, 'due', v_due);
end $$;
grant execute on function public.api_party_statement(text, uuid) to authenticated;
