-- 131: توحيد تحويل التاريخ على توقيت القاهرة في كل الدوال اللي لسه بتقارن بـ ::date مباشرة
-- المشكلة: Supabase بيشغّل الجلسة على UTC، فأي مستند/فاتورة بتتسجل من ١٢ بالليل لـ٢ الصبح بتتخزن بتاريخ اليوم اللي قبله بالـUTC،
-- فكانت تختفي من «النهاردة» في المستندات وتقرير المبيعات ولوحة التحكم. اتصلحت في 08_tz_fix وبعدها رجعت تاني في 86 و118 وغيرهم.

-- من db/86_report_sales_payments.sql
create or replace function public.api_report_sales(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x) into v_out from (
    select (s.sale_date at time zone 'Africa/Cairo')::date as day, count(*) as invoices, sum(s.total) as total,
           sum(case when p.sale_id is null
                    then case when s.payment_method = 'cash' then s.total else 0 end
                    else coalesce(p.cash, 0) end) as cash,
           sum(case when p.sale_id is null
                    then case when s.payment_method = 'card' then s.total else 0 end
                    else coalesce(p.card, 0) end) as card,
           sum(case when p.sale_id is null
                    then case when s.payment_method = 'credit' then s.total else 0 end
                    else coalesce(s.due, 0) end) as credit
      from public.sales s
      left join (
        select sale_id,
               sum(case when method = 'cash' then amount else 0 end) as cash,
               sum(case when method = 'card' then amount else 0 end) as card
          from public.sale_payments
         group by sale_id
      ) p on p.sale_id = s.id
     where s.store_id = v_store and s.status = 'posted'
       and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to
     group by 1 order by 1
  ) x;
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out,'[]'::jsonb));
end $$;

-- من db/15_documents.sql
create or replace function public.api_docs_list(p_from date, p_to date, p_type text default null, p_q text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x order by x.doc_date desc, x.doc_no desc) into v_out from (
    select 'sales' as doc_type, 'فاتورة بيع' as type_label, s.id, s.invoice_no as doc_no, s.sale_date as doc_date,
           coalesce(c.name, 'عميل نقدي') as party, s.total, s.status, s.void_reason
    from public.sales s left join public.customers c on c.id = s.customer_id
    where s.store_id = v_store and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select 'purchases', 'فاتورة شراء', p.id, p.invoice_no, p.purchase_date,
           coalesce(sp.name, '—'), p.total, p.status, p.void_reason
    from public.purchases p left join public.suppliers sp on sp.id = p.supplier_id
    where p.store_id = v_store and (p.purchase_date at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select 'returns', case when r.kind = 'sale' then 'مرتجع بيع' else 'مرتجع شراء' end, r.id,
           'RET-' || upper(substr(r.id::text, 1, 6)), r.return_date,
           coalesce(case when r.kind = 'sale' then (select c2.name from public.customers c2 where c2.id = r.party_id)
                         else (select sp2.name from public.suppliers sp2 where sp2.id = r.party_id) end, '—'),
           r.total, r.status, r.void_reason
    from public.returns r
    where r.store_id = v_store and (r.return_date at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select 'vouchers', case when v.kind = 'receipt' then 'سند قبض' else 'سند صرف' end, v.id, v.voucher_no, v.voucher_date,
           coalesce(v.party_name, '—'), v.amount, v.status, v.void_reason
    from public.vouchers v
    where v.store_id = v_store and (v.voucher_date at time zone 'Africa/Cairo')::date between p_from and p_to
  ) x
  where (p_type is null or p_type = '' or x.doc_type = p_type)
    and (p_q is null or p_q = '' or x.doc_no ilike '%' || p_q || '%' or x.party ilike '%' || p_q || '%');
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out, '[]'::jsonb));
end $$;

grant execute on function public.api_doc_void, public.api_docs_list to authenticated;

-- من db/118_shift_drawer_safe_expenses.sql
create or replace function public.api_expense_list(p_from date default null, p_to date default null, p_shift uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v jsonb; v_role text; v_me uuid := public.current_user_id();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select role into v_role from public.app_users where id = v_me;
  select coalesce(jsonb_agg(x order by (x->>'date') desc), '[]'::jsonb) into v from (
    select jsonb_build_object('id', e.id, 'date', e.expense_date, 'reason', e.reason, 'category', e.category,
      'amount', e.amount, 'method', e.method, 'shift_id', e.shift_id,
      'user', (select full_name from public.app_users where id = e.user_id),
      'note', e.note) as x
    from public.expenses e
    where e.store_id = v_store
      and (p_from is null or (e.expense_date at time zone 'Africa/Cairo')::date >= p_from)
      and (p_to is null or (e.expense_date at time zone 'Africa/Cairo')::date <= p_to)
      and (p_shift is null or e.shift_id = p_shift)
      and (v_role <> 'cashier' or e.user_id = v_me)
  ) q;
  return jsonb_build_object('ok', true, 'rows', v);
end $$;
grant execute on function public.api_expense_list(date, date, uuid) to authenticated;

-- ============ (٤) ملخص وتقفيل بخانتين ============

-- من db/29_prices_tax.sql
create or replace function public.api_report_tax(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.has_perm('reports.view') and not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بعرض التقارير');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(row_to_json(x) order by x.day)
    from (
      select (s.sale_date at time zone 'Africa/Cairo')::date as day,
             count(*) as invoices,
             round(sum(s.total), 2) as total,
             round(sum(s.tax), 2) as tax
        from public.sales s
       where s.store_id = v_store and s.status = 'posted'
         and s.sale_date >= p_from and s.sale_date <= p_to
       group by 1
    ) x), '[]'::jsonb),
    'summary', (select jsonb_build_object(
        'total', round(coalesce(sum(total),0),2), 'tax', round(coalesce(sum(tax),0),2))
      from public.sales where store_id = v_store and status='posted' and sale_date between p_from and p_to));
end $$;

grant execute on function public.api_report_tax to authenticated;

-- من db/88_admin_overview.sql
create or replace function public.api_admin_overview(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط');
  end if;
  select coalesce(jsonb_agg(x order by x->>'code'), '[]'::jsonb) into v from (
    select jsonb_build_object(
      'store_id', s.id, 'code', s.code, 'name', s.name,
      'invoices', coalesce(sa.n, 0),
      'sales', coalesce(sa.total, 0),
      'purchases', coalesce(pu.total, 0),
      'due', coalesce(sa.due, 0)) as x
      from public.stores s
      left join (select store_id, count(*) n, sum(total) total, sum(due) due
                   from public.sales
                  where status = 'posted' and (sale_date at time zone 'Africa/Cairo')::date between p_from and p_to
                  group by store_id) sa on sa.store_id = s.id
      left join (select store_id, sum(total) total
                   from public.purchases
                  where status <> 'void' and (purchase_date at time zone 'Africa/Cairo')::date between p_from and p_to
                  group by store_id) pu on pu.store_id = s.id
     where s.deleted_at is null
  ) t;
  return jsonb_build_object('ok', true, 'rows', v);
end $$;
grant execute on function public.api_admin_overview(date, date) to anon, authenticated;

-- من db/75_period_void_shift.sql
create or replace function public.api_void_sale(p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_s public.sales; v_si record; v_lines jsonb;
begin
  if v_store is null or not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select * into v_s from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_s.status = 'void' then return jsonb_build_object('ok', true, 'already', true); end if;

  for v_si in select * from public.sale_items where sale_id = p_sale_id loop
    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind, ref_table, ref_id, user_id, note)
    values (v_store, v_s.warehouse_id, v_si.item_id, v_si.unit_id, v_si.base_qty, v_si.cost_price, 'return_in', 'sales_void', p_sale_id, public.current_user_id(), 'إلغاء فاتورة');
    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    values (v_store, v_s.warehouse_id, v_si.item_id, v_si.base_qty, v_si.cost_price)
    on conflict (store_id, warehouse_id, item_id) do update set qty = public.item_stock.qty + v_si.base_qty, updated_at = now();
  end loop;

  -- عكس قيد الفاتورة الأصلي في الدفاتر
  if not exists (select 1 from public.journal_entries where store_id = v_store and source = 'sale_void' and source_id = p_sale_id) then
    select jsonb_agg(jsonb_build_object('account', l.account_id, 'debit', l.credit, 'credit', l.debit,
                                        'memo', 'إلغاء ' || coalesce(l.memo, '')))
      into v_lines
      from public.journal_lines l
      join public.journal_entries e on e.id = l.entry_id
     where e.store_id = v_store and e.source = 'sale' and e.source_id = p_sale_id;
    if v_lines is not null then
      perform public.ledger_post(v_store, (v_s.sale_date at time zone 'Africa/Cairo')::date, 'sale_void', p_sale_id,
        'إلغاء فاتورة ' || coalesce(v_s.invoice_no, ''), v_lines);
    end if;
  end if;

  update public.sales set status = 'void' where id = p_sale_id;
  insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, user_id, note, move_date, shift_id)
  values (v_store, case when v_s.payment_method = 'card' then 'bank' else 'cash' end, 'out', v_s.paid,
          'sales', p_sale_id, public.current_user_id(), 'إلغاء فاتورة ' || coalesce(v_s.invoice_no,''),
          (v_s.sale_date at time zone 'Africa/Cairo')::date, v_s.shift_id);
  return jsonb_build_object('ok', true);
end $$;

-- (٣) تقفيل الوردية

-- من db/128_rebuild_cash_from_sales.sql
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
            'تحصيل فاتورة ' || coalesce(v_s.invoice_no, ''), (v_s.sale_date at time zone 'Africa/Cairo')::date, v_s.shift_id);
    v_ins := v_ins + 1; v_in := v_in + v_s.paid;

    if v_s.status = 'void' then
      insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, move_date, shift_id)
      values (v_store, case when v_s.payment_method = 'card' then 'bank' else 'cash' end, 'out', v_s.paid,
              'sales_void', v_s.id, v_s.period_id, v_s.user_id,
              'إلغاء فاتورة ' || coalesce(v_s.invoice_no, ''), coalesce((v_s.voided_at at time zone 'Africa/Cairo')::date, (v_s.sale_date at time zone 'Africa/Cairo')::date), v_s.shift_id);
      v_ins := v_ins + 1; v_out := v_out + v_s.paid;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'removed', v_removed, 'inserted', v_ins,
    'cash_in', round(v_in, 2), 'cash_out', round(v_out, 2), 'net', round(v_in - v_out, 2),
    'ledger_balance', round((select coalesce(sum(case when kind = 'in' then amount else -amount end), 0)
                              from public.cash_movements where store_id = v_store), 2));
end $function$;

-- من db/81_review_units.sql
create or replace function public.api_ledger_backfill(p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_store uuid := public.current_store(); v_done int := 0; v_skip int := 0; v_err int := 0;
  s record; p record; r record; vc record; v_lines jsonb; v_cost numeric; v_cash text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;

  for s in select * from sales where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source = 'sale' and j.source_id = sales.id) loop
    begin
      select coalesce(sum(cost_price*base_qty),0) into v_cost from sale_items where sale_id = s.id;
      v_lines := '[]'::jsonb;
      if coalesce(s.paid,0) > 0 then v_lines := v_lines || jsonb_build_object('account', case when s.payment_method='card' then 'bank' else 'cash' end, 'debit', s.paid, 'memo','تحصيل فاتورة'); end if;
      if coalesce(s.due,0) > 0 then v_lines := v_lines || jsonb_build_object('account','ar','debit',s.due,'memo','آجل فاتورة'); end if;
      if coalesce(s.discount,0) > 0 then v_lines := v_lines || jsonb_build_object('account','sales_discount','debit',s.discount,'memo','خصم مسموح به'); end if;
      if coalesce(s.addition,0) > 0 then v_lines := v_lines || jsonb_build_object('account','other_income','credit',s.addition,'memo','زيادة على الفاتورة'); end if;
      if v_cost > 0 then
        v_lines := v_lines || jsonb_build_object('account','cogs','debit',v_cost,'memo','تكلفة المبيعات');
        v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_cost,'memo','صرف مخزون');
      end if;
      if coalesce(s.subtotal,0) > 0 then v_lines := v_lines || jsonb_build_object('account','sales','credit',s.subtotal,'memo','مبيعات'); end if;
      if p_apply then perform public.ledger_post(v_store, (s.sale_date at time zone 'Africa/Cairo')::date, 'sale', s.id, 'فاتورة بيع ' || coalesce(s.invoice_no,''), v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  for p in select * from purchases where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source = 'purchase' and j.source_id = purchases.id) loop
    begin
      v_lines := '[]'::jsonb;
      if coalesce(p.total,0) > 0 then v_lines := v_lines || jsonb_build_object('account','inventory','debit',p.total,'memo','مخزون مشتريات'); end if;
      if coalesce(p.paid,0) > 0 then v_lines := v_lines || jsonb_build_object('account','cash','credit',p.paid,'memo','دفع مشتريات'); end if;
      if coalesce(p.due,0) > 0 then v_lines := v_lines || jsonb_build_object('account','ap','credit',p.due,'memo','آجل مشتريات'); end if;
      if p_apply then perform public.ledger_post(v_store, (p.purchase_date at time zone 'Africa/Cairo')::date, 'purchase', p.id, 'فاتورة شراء ' || coalesce(p.invoice_no,''), v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  for r in select * from returns where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source like 'return%' and j.source_id = returns.id) loop
    begin
      v_lines := '[]'::jsonb;
      select coalesce(sum(unit_cost*base_qty),0) into v_cost from return_items where return_id = r.id;
      if r.kind = 'sale' then
        if coalesce(r.total,0) > 0 then
          v_lines := v_lines || jsonb_build_object('account','sales_returns','debit',r.total,'memo','مرتجع مبيعات');
          v_lines := v_lines || jsonb_build_object('account','cash','credit',r.total,'memo','رد مرتجع');
        end if;
        if v_cost > 0 then
          v_lines := v_lines || jsonb_build_object('account','inventory','debit',v_cost,'memo','رجوع مخزون');
          v_lines := v_lines || jsonb_build_object('account','cogs','credit',v_cost,'memo','عكس تكلفة');
        end if;
      else
        if coalesce(r.total,0) > 0 then
          v_lines := v_lines || jsonb_build_object('account','ap','debit',r.total,'memo','مرتجع مشتريات');
          v_lines := v_lines || jsonb_build_object('account','cash','credit',r.total,'memo','تحصيل من مورد');
        end if;
        if v_cost > 0 then
          v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_cost,'memo','صرف مخزون مرتجع');
          v_lines := v_lines || jsonb_build_object('account','purchase_returns','debit',v_cost,'memo','مرتجع مشتريات');
        end if;
      end if;
      if p_apply then perform public.ledger_post(v_store, (r.return_date at time zone 'Africa/Cairo')::date, case when r.kind='sale' then 'return_sale' else 'return_purchase' end, r.id, 'مرتجع', v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  return jsonb_build_object('ok', true, 'applied', coalesce(p_apply,false), 'documents', v_done, 'errors', v_err);
end $$;

-- وحدات الوزن القياسية لكل المحلات
do $$
declare s record;
begin
  for s in select id from public.stores where deleted_at is null loop
    insert into public.units(store_id, name, symbol)
    select s.id, v.n, v.sy from (values ('جرام','جم'), ('طن','طن'), ('ملليلتر','مل')) as v(n, sy)
     where not exists (select 1 from public.units u where u.store_id = s.id and u.name = v.n and u.deleted_at is null);
  end loop;
end $$;

grant execute on function public.api_store_payment_link(uuid, uuid) to authenticated, anon;
grant execute on function public.api_store_detail(uuid) to authenticated, anon;
grant execute on function public.api_store_payment_add(jsonb) to authenticated, anon;
grant execute on function public.api_ledger_backfill(boolean) to authenticated, anon;

-- من db/69_ledger_backfill.sql
create or replace function public.api_ledger_missing(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := coalesce(p_store, public.current_store()); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_build_object(
    'sales', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'no', s.invoice_no, 'date', (s.sale_date at time zone 'Africa/Cairo')::date, 'total', s.total) order by s.sale_date)
        from sales s where s.store_id = v_store and s.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = s.id)), '[]'::jsonb),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'no', p.invoice_no, 'date', (p.purchase_date at time zone 'Africa/Cairo')::date, 'total', p.total) order by p.purchase_date)
        from purchases p where p.store_id = v_store and p.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = p.id)), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'date', (r.return_date at time zone 'Africa/Cairo')::date, 'total', r.total) order by r.return_date)
        from returns r where r.store_id = v_store and coalesce(r.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = r.id)), '[]'::jsonb),
    'vouchers', coalesce((select jsonb_agg(jsonb_build_object('id', vc.id, 'no', vc.voucher_no, 'kind', vc.kind, 'date', (vc.voucher_date at time zone 'Africa/Cairo')::date, 'total', vc.amount) order by vc.voucher_date)
        from vouchers vc where vc.store_id = v_store and coalesce(vc.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = vc.id)), '[]'::jsonb)
  ) into v;
  return jsonb_build_object('ok', true, 'missing', v);
end $$;

