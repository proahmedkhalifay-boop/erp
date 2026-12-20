-- 12_reset_scope: تصفير بيانات المحل متاح لمدير المحل كمان + تغطية كاملة للتصفير الشامل
create or replace function public.api_admin_reset_store(p_store uuid, p_mode text default 'transactions')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid;
begin
  if public.is_super() then
    v_store := p_store;
  else
    v_store := public.current_store();
    if v_store is null or not public.can_manage() then
      return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير أو الأدمن الأعلى فقط');
    end if;
    if p_store is not null and p_store <> v_store then
      return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'مش مسموح بمحل تاني');
    end if;
  end if;

  if v_store is null or not exists (select 1 from public.stores where id = v_store) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_mode not in ('transactions', 'items', 'everything') then
    return jsonb_build_object('ok', false, 'error', 'bad_mode');
  end if;

  -- الحركات المالية والمخزنية
  delete from public.return_items where store_id = v_store;
  delete from public.returns where store_id = v_store;
  delete from public.sale_items where store_id = v_store;
  delete from public.sales where store_id = v_store;
  delete from public.purchase_items where store_id = v_store;
  delete from public.purchases where store_id = v_store;
  delete from public.stocktake_items where store_id = v_store;
  delete from public.stocktakes where store_id = v_store;
  delete from public.stock_moves where store_id = v_store;
  delete from public.cash_movements where store_id = v_store;
  delete from public.periods where store_id = v_store;
  delete from public.counters where store_id = v_store;
  perform public.open_period(v_store);

  if p_mode in ('items', 'everything') then
    update public.item_stock set qty = 0, avg_cost = 0 where store_id = v_store;
    delete from public.item_barcodes where store_id = v_store;
    delete from public.item_units where store_id = v_store;
    delete from public.item_stock where store_id = v_store;
    delete from public.items where store_id = v_store;
  else
    update public.item_stock set qty = 0 where store_id = v_store;
  end if;

  if p_mode = 'everything' then
    delete from public.customers where store_id = v_store;
    delete from public.suppliers where store_id = v_store;
  end if;

  return jsonb_build_object('ok', true, 'mode', p_mode, 'store_id', v_store);
end $$;

grant execute on function public.api_admin_reset_store to authenticated;
