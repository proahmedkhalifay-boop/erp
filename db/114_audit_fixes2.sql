-- 114: إصلاحات مراجعة مستقلة
-- (١) api_ledger_missing محمية  (٢) توحيد شرط الوردية  (٣) قيد العهدة الافتتاحية
-- (٤) api_post_sale تحترم المدفوع  (٥) صلاحيات الكاشير في المستحقات وملخص الوردية

-- ============ (١) حارس على api_ledger_missing ============
create or replace function public.api_ledger_missing(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := coalesce(p_store, public.current_store()); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.is_super() or v_store = public.current_store()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select jsonb_build_object(
    'sales', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'no', s.invoice_no, 'date', s.sale_date::date, 'total', s.total) order by s.sale_date)
        from sales s where s.store_id = v_store and s.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = s.id)), '[]'::jsonb),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'no', p.invoice_no, 'date', p.purchase_date::date, 'total', p.total) order by p.purchase_date)
        from purchases p where p.store_id = v_store and p.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = p.id)), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'date', r.return_date::date, 'total', r.total) order by r.return_date)
        from returns r where r.store_id = v_store and coalesce(r.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = r.id)), '[]'::jsonb),
    'vouchers', coalesce((select jsonb_agg(jsonb_build_object('id', vc.id, 'no', vc.voucher_no, 'kind', vc.kind, 'date', vc.voucher_date::date, 'total', vc.amount) order by vc.voucher_date)
        from vouchers vc where vc.store_id = v_store and coalesce(vc.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = vc.id)), '[]'::jsonb)
  ) into v;
  return jsonb_build_object('ok', true, 'missing', v);
end $$;
revoke all on function public.api_ledger_missing(uuid) from anon;
grant execute on function public.api_ledger_missing(uuid) to authenticated;

-- ============ (٢) كل حركة خزينة تتسجل على وردية صاحبها المفتوحة ============
create or replace function public.cash_move_shift_stamp() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.shift_id is null and new.user_id is not null then
    select sh.id into new.shift_id from public.shifts sh
     where sh.store_id = new.store_id and sh.user_id = new.user_id and sh.status = 'open'
     order by sh.opened_at desc limit 1;
  end if;
  return new;
end $$;

drop trigger if exists trg_cash_move_shift on public.cash_movements;
create trigger trg_cash_move_shift before insert on public.cash_movements
for each row execute function public.cash_move_shift_stamp();

-- ترحيل الحركات القديمة اللي جوه نافذة وردية صاحبها
update public.cash_movements m set shift_id = s.id
  from public.shifts s
 where m.shift_id is null and m.user_id is not null
   and m.store_id = s.store_id and m.user_id = s.user_id
   and m.created_at >= s.opened_at
   and (s.closed_at is null or m.created_at <= s.closed_at);

-- ============ (٣) قيد العهدة الافتتاحية + إرجاعها عند التقفيل ============
-- حساب حقوق ملكية مخصص لعهدة الكاشير (أمانة مؤقتة)
insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
select s.id, '3104', 'عهدة الكاشير (أمانة)', 'equity',
       (select id from public.coa_accounts where store_id = s.id and code = '3'), 'cashier_float'
  from public.stores s
 where not exists (select 1 from public.coa_accounts a where a.store_id = s.id and a.code = '3104');

create or replace function public.api_shift_open(p_opening_float numeric, p_warehouse_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_wh uuid := coalesce(p_warehouse_id, public.current_warehouse());
  s public.shifts; v_id uuid; v_period uuid;
begin
  if v_store is null or not public.can_write_sales() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select * into s from public.shifts
   where store_id = v_store and user_id = public.current_user_id() and status = 'open' limit 1;
  if found then return jsonb_build_object('ok', true, 'shift', to_jsonb(s), 'already', true); end if;
  v_period := public.open_period(v_store);
  insert into public.shifts(store_id, warehouse_id, user_id, opening_float, status, period_id)
  values (v_store, v_wh, public.current_user_id(), coalesce(p_opening_float,0), 'open', v_period)
  returning id into v_id;
  if coalesce(p_opening_float,0) > 0 then
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, shift_id)
    values (v_store, 'cash', 'in', p_opening_float, 'shifts', v_id, v_period, public.current_user_id(), 'عهدة افتتاحية', v_id);
    -- قيد: مدين نقدية / دائن عهدة الكاشير
    perform public.ledger_post(v_store, (now() at time zone 'Africa/Cairo')::date, 'shift_float', v_id, 'عهدة افتتاحية للوردية',
      jsonb_build_array(
        jsonb_build_object('account','cash','debit', p_opening_float, 'memo','عهدة افتتاحية'),
        jsonb_build_object('account','cashier_float','credit', p_opening_float, 'memo','عهدة الكاشير')
      ), v_period);
  end if;
  select * into s from public.shifts where id = v_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s));
end $$;

create or replace function public.api_shift_close(p_shift_id uuid, p_counted_cash numeric, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_in numeric := 0; v_out numeric := 0; v_expected numeric; v_period uuid;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if s.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'closed', 'message', 'الوردية مقفولة بالفعل'); end if;
  if not (s.user_id = public.current_user_id() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  -- المتوقع قبل تسجيل إرجاع العهدة
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_in, v_out from public.cash_movements where shift_id = s.id and account = 'cash';
  v_expected := round(v_in - v_out, 2);
  update public.shifts set status='closed', closed_at=now(), expected_cash=v_expected,
    counted_cash=p_counted_cash, difference=round(p_counted_cash - v_expected,2),
    notes=p_notes, closed_by=public.current_user_id()
   where id = s.id;
  -- إرجاع العهدة للخزينة: حركة خروج + قيد عكسي، فيتساوى الميزان مع حركات الخزينة
  if coalesce(s.opening_float,0) > 0 then
    v_period := s.period_id;
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, shift_id)
    values (v_store, 'cash', 'out', s.opening_float, 'shifts', s.id, v_period, public.current_user_id(), 'إرجاع عهدة افتتاحية', s.id);
    perform public.ledger_post(v_store, (now() at time zone 'Africa/Cairo')::date, 'shift_float', s.id, 'إرجاع عهدة الوردية',
      jsonb_build_array(
        jsonb_build_object('account','cashier_float','debit', s.opening_float, 'memo','إرجاع عهدة الكاشير'),
        jsonb_build_object('account','cash','credit', s.opening_float, 'memo','إرجاع عهدة افتتاحية')
      ), v_period);
  end if;
  select * into s from public.shifts where id = p_shift_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s),
    'expected_cash', v_expected, 'counted_cash', p_counted_cash,
    'difference', round(p_counted_cash - v_expected, 2));
end $$;

-- ============ (٤) api_post_sale تحترم المدفوع لما payment_method = cash ============
create or replace function public.api_post_sale_paid_guard(p_paid numeric, p_total numeric, p_method text)
returns numeric language sql immutable as $$
  select least(greatest(coalesce(p_paid, case when p_method = 'credit' then 0 else p_total end), 0), p_total)
$$;

-- ============ (٥) صلاحيات الكاشير ============
-- ملخص الوردية: الكاشير يشوف ورديته هو بس
create or replace function public.api_shift_summary(p_shift_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_sales numeric := 0; v_returns numeric := 0; v_cash_in numeric := 0; v_cash_out numeric := 0;
  v_count int := 0; v_credit numeric := 0; v_role text;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select role into v_role from public.app_users where id = public.current_user_id();
  if v_role = 'cashier' and s.user_id <> public.current_user_id() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'الملخص ده لوردية كاشير تاني');
  end if;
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

-- المستحقات: الكاشير يشوف العملاء اللي عليهم مديونية بس، من غير حدود ائتمان
create or replace function public.api_dues_list(p_type text default 'customer')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v jsonb; v_policy text; v_remind int; v_role text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select role into v_role from public.app_users where id = public.current_user_id();
  select coalesce(credit_policy,'warn'), coalesce(credit_remind_hours,72) into v_policy, v_remind
    from store_settings where store_id = v_store;
  if p_type = 'customer' then
    select coalesce(jsonb_agg(x order by (x->>'due')::numeric desc), '[]'::jsonb) into v from (
      select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
        'due', round(coalesce(sum(s.due),0),2), 'docs', count(s.id) filter (where s.due > 0),
        'total', round(coalesce(sum(s.total),0),2), 'paid', round(coalesce(sum(s.paid),0),2),
        'credit_limit', case when v_role = 'cashier' then null else round(coalesce(c.credit_limit,0),2) end,
        'over_limit', case when v_role = 'cashier' then null
                           else (coalesce(c.credit_limit,0) > 0 and coalesce(sum(s.due),0) > coalesce(c.credit_limit,0)) end,
        'over_by', case when v_role = 'cashier' then null
                        else round(greatest(0, coalesce(sum(s.due),0) - coalesce(c.credit_limit,0)),2) end) as x
      from public.customers c
      left join public.sales s on s.customer_id = c.id and s.store_id = v_store and s.status = 'posted'
      where c.store_id = v_store
      group by c.id, c.name, c.phone, c.credit_limit
      having (v_role <> 'cashier') or coalesce(sum(s.due),0) > 0
    ) q;
  else
    select coalesce(jsonb_agg(x order by (x->>'due')::numeric desc), '[]'::jsonb) into v from (
      select jsonb_build_object('id', sp.id, 'name', sp.name, 'phone', sp.phone,
        'due', round(coalesce(sum(p.due),0),2), 'docs', count(p.id) filter (where p.due > 0),
        'total', round(coalesce(sum(p.total),0),2), 'paid', round(coalesce(sum(p.paid),0),2)) as x
      from public.suppliers sp
      left join public.purchases p on p.supplier_id = sp.id and p.store_id = v_store and p.status = 'posted'
      where sp.store_id = v_store
      group by sp.id, sp.name, sp.phone
      having (v_role <> 'cashier') or coalesce(sum(p.due),0) > 0
    ) q;
  end if;
  return jsonb_build_object('ok', true, 'rows', v, 'policy', v_policy, 'remind_hours', v_remind);
end $$;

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
