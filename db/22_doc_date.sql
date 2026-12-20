-- 22_doc_date: تحديد تاريخ المستند (فاتورة/مرتجع) وتاريخ حركاته
create or replace function public.api_set_doc_date(p_type text, p_id uuid, p_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_date is null then return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  if p_date > (now() at time zone 'Africa/Cairo')::date then
    return jsonb_build_object('ok', false, 'error', 'future', 'message', 'مينفعش تاريخ في المستقبل');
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
  else
    return jsonb_build_object('ok', false, 'error', 'bad_type');
  end if;
  return jsonb_build_object('ok', true, 'date', p_date);
end $$;

grant execute on function public.api_set_doc_date to authenticated;
