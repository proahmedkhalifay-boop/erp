-- 75: إصلاحات محاسبية من المراجعة
-- (١) القيود ترفض التاريخ اللي جوه فترة مقفولة
-- (٢) إلغاء فاتورة بيع يعكس القيد الأصلي في الدفاتر (كان بيصحّح المخزون بس)
-- (٣) تقفيل الوردية يحسب النقدية المتوقعة صح (رصيد افتتاحي + داخل − خارج خلال الوردية)
-- (٤) تقرير الأرباح: النسبة المئوية متطلعش أرقام غريبة، وإلغاء الفاتورة مش مصروف

-- (١) ledger_post — نفس التوقيع + فحص الفترة المقفولة
create or replace function public.ledger_post(p_store uuid, p_date date, p_source text, p_source_id uuid, p_memo text, p_lines jsonb, p_period uuid default null::uuid)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid := gen_random_uuid();
  v_no text;
  v_d numeric := 0; v_c numeric := 0;
  v_line jsonb; v_acc uuid; v_key text; v_date date := coalesce(p_date, current_date);
begin
  if p_store is null then raise exception 'ledger: no store'; end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then return null; end if;

  if exists (select 1 from public.periods where store_id = p_store and status = 'closed'
              and v_date between start_date and end_date) then
    raise exception 'الفترة المحاسبية مقفولة (%) — مش ممكن تسجيل قيد بالتاريخ ده. افتح فترة جديدة أو غيّر التاريخ.', v_date;
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_d := v_d + coalesce((v_line->>'debit')::numeric, 0);
    v_c := v_c + coalesce((v_line->>'credit')::numeric, 0);
  end loop;
  if round(v_d, 2) <> round(v_c, 2) then
    raise exception 'ledger: unbalanced entry (%) debit % vs credit %', p_source, v_d, v_c;
  end if;
  if round(v_d, 2) = 0 then return null; end if;

  v_no := coalesce(p_source, 'JE') || '-' || lpad(public.next_number(p_store, 'journal')::text, 5, '0');

  insert into public.journal_entries(id, store_id, entry_no, entry_date, period_id, source, source_id, memo, total, created_by)
  values (v_id, p_store, v_no, v_date, coalesce(p_period, public.open_period(p_store)),
          coalesce(p_source,'manual'), p_source_id, p_memo, round(v_d,2), public.current_user_id());

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_key := v_line->>'account';
    if v_key ~* '^[0-9a-f]{8}-' then
      v_acc := v_key::uuid;
    else
      select id into v_acc from public.coa_accounts where store_id = p_store and system_key = v_key and active limit 1;
    end if;
    if v_acc is null then
      raise exception 'ledger: account not found for "%" in store %', v_key, p_store;
    end if;
    insert into public.journal_lines(store_id, entry_id, account_id, debit, credit, memo, cost_center_id)
    values (p_store, v_id, v_acc, round(coalesce((v_line->>'debit')::numeric,0),2),
            round(coalesce((v_line->>'credit')::numeric,0),2), v_line->>'memo',
            nullif(v_line->>'cost_center_id','')::uuid);
  end loop;
  return v_id;
end $$;

-- (٢) إلغاء فاتورة بيع: يرجّع المخزون + يعكس القيد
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
      perform public.ledger_post(v_store, v_s.sale_date::date, 'sale_void', p_sale_id,
        'إلغاء فاتورة ' || coalesce(v_s.invoice_no, ''), v_lines);
    end if;
  end if;

  update public.sales set status = 'void' where id = p_sale_id;
  insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, user_id, note, move_date, shift_id)
  values (v_store, case when v_s.payment_method = 'card' then 'bank' else 'cash' end, 'out', v_s.paid,
          'sales', p_sale_id, public.current_user_id(), 'إلغاء فاتورة ' || coalesce(v_s.invoice_no,''),
          v_s.sale_date::date, v_s.shift_id);
  return jsonb_build_object('ok', true);
end $$;

-- (٣) تقفيل الوردية
create or replace function public.api_shift_close(p_shift_id uuid, p_counted_cash numeric, p_notes text default null::text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_store uuid := public.current_store(); s public.shifts;
  v_in numeric := 0; v_out numeric := 0; v_expected numeric;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if s.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'closed', 'message', 'الوردية مقفولة بالفعل'); end if;
  if not (s.user_id = public.current_user_id() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;

  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_in, v_out
    from public.cash_movements
   where store_id = v_store and account = 'cash'
     and (shift_id = s.id or (shift_id is null and created_at >= s.opened_at));
  -- رصيد الافتتاح بيتسجل كحركة «داخل» وقت فتح الوردية، فالمتوقع = داخل − خارج
  v_expected := round(v_in - v_out, 2);

  update public.shifts set status='closed', closed_at=now(), expected_cash=v_expected,
    counted_cash=p_counted_cash, difference=round(p_counted_cash - v_expected,2),
    notes=p_notes, closed_by=public.current_user_id()
   where id = s.id;
  select * into s from public.shifts where id = p_shift_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s),
    'opening_float', coalesce(s.opening_float,0), 'cash_in', round(v_in,2), 'cash_out', round(v_out,2),
    'expected_cash', v_expected, 'counted_cash', p_counted_cash,
    'difference', round(p_counted_cash - v_expected, 2));
end $$;

-- (٤) تقرير الأرباح: استثناء إلغاء الفواتير من المصروفات + حماية النسب
create or replace function public.api_report_income(p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_store uuid := public.current_store();
  v_sales numeric := 0; v_ret numeric := 0; v_cost numeric := 0; v_ret_cost numeric := 0;
  v_exp numeric := 0; v_by jsonb := '[]'::jsonb; v_net_rev numeric; v_gross numeric; v_net numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session', 'message', 'مفيش جلسة'); end if;

  select coalesce(sum(si.total),0), coalesce(sum(si.cost_price * si.base_qty),0)
    into v_sales, v_cost
    from public.sale_items si join public.sales s on s.id = si.sale_id
   where s.store_id = v_store and s.status = 'posted'
     and (s.sale_date at time zone 'Africa/Cairo')::date between p_from and p_to;

  select coalesce(sum(r.total),0) into v_ret
    from public.returns r
   where r.store_id = v_store and r.kind = 'sale' and r.status = 'posted'
     and r.return_date::date between p_from and p_to;

  select coalesce(sum(abs(m.qty) * m.unit_cost),0) into v_ret_cost
    from public.stock_moves m
   where m.store_id = v_store and m.ref_table = 'returns' and m.kind = 'return_in'
     and m.moved_at::date between p_from and p_to;

  select coalesce(sum(cm.amount),0) into v_exp
    from public.cash_movements cm
   where cm.store_id = v_store and cm.kind = 'out'
     and coalesce(cm.ref_table,'') not in ('purchases','returns','transfers','sales')
     and (cm.move_date at time zone 'Africa/Cairo')::date between p_from and p_to;

  select coalesce(jsonb_agg(jsonb_build_object('label', t.label, 'amount', t.amount) order by t.amount desc), '[]'::jsonb)
    into v_by
    from (
      select coalesce(nullif(trim(cm.note), ''), 'مصروف') as label, sum(cm.amount) as amount
        from public.cash_movements cm
       where cm.store_id = v_store and cm.kind = 'out'
         and coalesce(cm.ref_table,'') not in ('purchases','returns','transfers','sales')
         and (cm.move_date at time zone 'Africa/Cairo')::date between p_from and p_to
       group by 1 order by 2 desc limit 12
    ) t;

  v_net_rev := v_sales - v_ret;
  v_gross := v_net_rev - (v_cost - v_ret_cost);
  v_net := v_gross - v_exp;

  return jsonb_build_object('ok', true,
    'sales', round(v_sales,2), 'returns', round(v_ret,2), 'net_revenue', round(v_net_rev,2),
    'cogs', round(v_cost - v_ret_cost,2), 'gross_profit', round(v_gross,2),
    'expenses', round(v_exp,2), 'expenses_by', v_by, 'net_profit', round(v_net,2),
    'gross_margin_pct', case when v_net_rev > 0 then round(v_gross / v_net_rev * 100, 2) else 0 end,
    'net_margin_pct', case when v_net_rev > 0 then round(v_net / v_net_rev * 100, 2) else 0 end);
end $$;
