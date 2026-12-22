-- db/126_doc_void_reversing.sql
-- قرار أحمد ٤: إلغاء المستند بقيد عكسي مش مسح — أثر المراجعة يفضل
create or replace function public.api_doc_void(p_type text, p_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_store uuid := public.current_store(); v_status text; v_date date; v_src text[]; v_lines jsonb;
  v_m record; v_n int := 0;
begin
  if not public.has_perm('docs.edit') then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بتعديل أو إلغاء المستندات'); end if;
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_type in ('sales','returns','vouchers') then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  elsif p_type = 'purchases' then
    if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  else
    return jsonb_build_object('ok', false, 'error', 'bad_type');
  end if;

  execute format('select status from public.%I where id = $1 and store_id = $2', p_type)
    into v_status using p_id, v_store;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_status = 'void' then return jsonb_build_object('ok', true, 'already', true); end if;

  -- تاريخ المستند: ممنوع إلغاء مستند جوه فترة مقفولة
  if p_type = 'sales' then
    select sale_date::date into v_date from public.sales where id = p_id and store_id = v_store;
    v_src := array['sale'];
  elsif p_type = 'purchases' then
    select purchase_date::date into v_date from public.purchases where id = p_id and store_id = v_store;
    v_src := array['purchase'];
  elsif p_type = 'returns' then
    select return_date::date into v_date from public.returns where id = p_id and store_id = v_store;
    v_src := array['return_sale','return_purchase'];
  else
    select voucher_date into v_date from public.vouchers where id = p_id and store_id = v_store;
    v_src := array['voucher'];
  end if;
  if v_date is not null and public.date_in_closed_period(v_store, v_date) then
    return jsonb_build_object('ok', false, 'error', 'period_closed',
      'message', 'المستند ده جوه فترة مقفولة — مينفعش يتلغي. افتح الفترة الأول');
  end if;

  if p_type = 'sales' then
    if exists (select 1 from public.returns r where r.store_id = v_store and r.sale_id = p_id and r.status <> 'void') then
      return jsonb_build_object('ok', false, 'error', 'has_returns',
        'message', 'الفاتورة دي عليها مرتجع — الغي المرتجع الأول وبعدين الغي الفاتورة');
    end if;
  end if;

  -- ١) قيد عكسي في الدفاتر (القيد الأصلي بيفضل زي ما هو)
  if not exists (select 1 from public.journal_entries
                  where store_id = v_store and source = p_type || '_void' and source_id = p_id) then
    select jsonb_agg(jsonb_build_object('account', l.account_id, 'debit', l.credit, 'credit', l.debit,
                                        'memo', 'إلغاء: ' || coalesce(l.memo, '')))
      into v_lines
      from public.journal_lines l
      join public.journal_entries e on e.id = l.entry_id
     where e.store_id = v_store and e.source = any(v_src) and e.source_id = p_id;
    if v_lines is not null then
      perform public.ledger_post(v_store, coalesce(v_date, current_date), p_type || '_void', p_id,
        'إلغاء مستند — ' || coalesce(p_type, ''), v_lines);
    end if;
  end if;

  -- ٢) عكس حركات المخزون بحركة معاكسة (مش مسح)
  for v_m in select * from public.stock_moves
              where store_id = v_store and ref_table = p_type and ref_id = p_id loop
    insert into public.stock_moves(store_id, warehouse_id, item_id, unit_id, qty, unit_cost, kind,
                                   ref_table, ref_id, period_id, user_id, note)
    values (v_store, v_m.warehouse_id, v_m.item_id, v_m.unit_id, -v_m.qty, v_m.unit_cost,
            case when -v_m.qty >= 0 then 'adjust_in' else 'adjust_out' end,
            p_type || '_void', p_id, v_m.period_id, public.current_user_id(),
            'عكس إلغاء ' || coalesce(nullif(trim(p_reason), ''), 'مستند'));
    v_n := v_n + 1;
  end loop;

  -- ٣) عكس حركات الخزينة بحركة معاكسة
  for v_m in select * from public.cash_movements
              where store_id = v_store and ref_table = p_type and ref_id = p_id loop
    insert into public.cash_movements(store_id, account, account_id, kind, amount, ref_table, ref_id,
                                      period_id, user_id, note, move_date, shift_id)
    values (v_store, v_m.account, v_m.account_id,
            case when v_m.kind = 'in' then 'out' else 'in' end, v_m.amount,
            p_type || '_void', p_id, v_m.period_id, public.current_user_id(),
            'عكس إلغاء ' || coalesce(nullif(trim(p_reason), ''), 'مستند'),
            coalesce(v_m.move_date, current_date), v_m.shift_id);
    v_n := v_n + 1;
  end loop;

  perform public.recalc_item_stock(v_store);
  execute format('update public.%I set status = ''void'', void_reason = $1, voided_at = now() where id = $2 and store_id = $3', p_type)
    using coalesce(nullif(trim(p_reason), ''), 'إلغاء'), p_id, v_store;
  return jsonb_build_object('ok', true, 'reversed_moves', v_n);
end $function$;
