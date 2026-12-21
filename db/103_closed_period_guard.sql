-- 103: تعديل تاريخ مستند لفترة مقفولة كان مسموح
--  المستخدم يقدر ياخد فاتورة ويحوّل تاريخها لفترة اتقفلت (أو قيد يدوي بتاريخ قديم)
--  والنتيجة: تقارير «بالتاريخ» و«بالفترة» تختلف، وأرقام فترة مقفولة تتغيّر.
create or replace function public.date_in_closed_period(p_store uuid, p_date date)
returns boolean language sql security definer set search_path to 'public' stable
as $fn$
  select exists (
    select 1 from public.periods pe
     where pe.store_id = p_store and pe.status = 'closed'
       and p_date between pe.start_date and pe.end_date
  );
$fn$;

create or replace function public.api_set_doc_date(p_type text, p_id uuid, p_date date)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_date is null then return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  if p_date > (now() at time zone 'Africa/Cairo')::date then
    return jsonb_build_object('ok', false, 'error', 'future', 'message', 'مينفعش تاريخ في المستقبل');
  end if;
  if public.date_in_closed_period(v_store, p_date) then
    return jsonb_build_object('ok', false, 'error', 'period_closed',
      'message', 'الفترة اللي فيها التاريخ ده مقفولة — مينفعش تحوّل مستند ليها');
  end if;

  if p_type = 'sales' then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    update public.sales set sale_date = p_date + time '12:00' at time zone 'Africa/Cairo' where id = p_id and store_id = v_store;
    update public.stock_moves set moved_at = p_date + time '12:00' at time zone 'Africa/Cairo' where store_id = v_store and ref_table = 'sales' and ref_id = p_id;
    update public.cash_movements set move_date = p_date + time '12:00' at time zone 'Africa/Cairo' where store_id = v_store and ref_table = 'sales' and ref_id = p_id;
  elsif p_type = 'purchases' then
    if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    update public.purchases set purchase_date = p_date + time '12:00' at time zone 'Africa/Cairo' where id = p_id and store_id = v_store;
    update public.stock_moves set moved_at = p_date + time '12:00' at time zone 'Africa/Cairo' where store_id = v_store and ref_table = 'purchases' and ref_id = p_id;
    update public.cash_movements set move_date = p_date + time '12:00' at time zone 'Africa/Cairo' where store_id = v_store and ref_table = 'purchases' and ref_id = p_id;
  elsif p_type = 'returns' then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    update public.returns set return_date = p_date + time '12:00' at time zone 'Africa/Cairo' where id = p_id and store_id = v_store;
    update public.stock_moves set moved_at = p_date + time '12:00' at time zone 'Africa/Cairo' where store_id = v_store and ref_table = 'returns' and ref_id = p_id;
    update public.cash_movements set move_date = p_date + time '12:00' at time zone 'Africa/Cairo' where store_id = v_store and ref_table = 'returns' and ref_id = p_id;
  elsif p_type = 'vouchers' then
    if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
    update public.vouchers set voucher_date = p_date where id = p_id and store_id = v_store;
    update public.cash_movements set move_date = p_date + time '12:00' at time zone 'Africa/Cairo' where store_id = v_store and ref_table = 'vouchers' and ref_id = p_id;
  else
    return jsonb_build_object('ok', false, 'error', 'bad_type');
  end if;
  return jsonb_build_object('ok', true);
end $fn$;

-- القيد اليدوي كان بيقبل تاريخ جوّه فترة مقفولة
create or replace function public.api_manual_entry(p_date date, p_memo text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare v_store uuid := public.current_store(); v_id uuid; v_date date := coalesce(p_date, current_date);
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط'); end if;
  if v_date > (now() at time zone 'Africa/Cairo')::date then
    return jsonb_build_object('ok', false, 'error', 'future', 'message', 'مينفعش تاريخ في المستقبل');
  end if;
  if public.date_in_closed_period(v_store, v_date) then
    return jsonb_build_object('ok', false, 'error', 'period_closed', 'message', 'الفترة دي مقفولة — مينفعش قيد فيها');
  end if;
  begin
    v_id := public.ledger_post(v_store, v_date, 'manual', null, p_memo, p_lines);
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'ledger', 'message', SQLERRM);
  end;
  return jsonb_build_object('ok', true, 'entry_id', v_id);
end $fn$;
