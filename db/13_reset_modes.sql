-- 13_reset_modes: تصفير منفصل لكل قسم (متاح لمدير المحل والأدمن الأعلى)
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
  if p_mode not in ('sales', 'items', 'qty', 'money', 'transactions', 'everything') then
    return jsonb_build_object('ok', false, 'error', 'bad_mode');
  end if;

  -- (١) عمليات البيع والشراء: فواتير ومشتريات ومرتجعات + تأثيرها على المخزون والخزينة
  if p_mode in ('sales', 'items', 'transactions', 'everything') then
    delete from public.return_items where store_id = v_store;
    delete from public.returns where store_id = v_store;
    delete from public.sale_items where store_id = v_store;
    delete from public.sales where store_id = v_store;
    delete from public.purchase_items where store_id = v_store;
    delete from public.purchases where store_id = v_store;
    delete from public.stock_moves where store_id = v_store and kind in ('sale','purchase','return_in','return_out');
    delete from public.cash_movements where store_id = v_store and ref_id is not null;
  end if;

  -- (٢) الحركات والحسابات: الخزينة والمصروفات وأرصدة العملاء والموردين
  if p_mode in ('money', 'transactions', 'everything') then
    delete from public.cash_movements where store_id = v_store;
    update public.sales set paid = total, due = 0 where store_id = v_store;
    update public.purchases set paid = total, due = 0 where store_id = v_store;
  end if;

  -- (٣) الكميات: تصفير أرصدة المخزون وحركاته
  if p_mode in ('qty', 'transactions', 'everything') then
    delete from public.stock_moves where store_id = v_store;
    update public.item_stock set qty = 0 where store_id = v_store;
  end if;

  -- (٤) المخازن والأصناف: حذف كتالوج الأصناف بالكامل
  if p_mode in ('items', 'everything') then
    update public.item_stock set qty = 0, avg_cost = 0 where store_id = v_store;
    delete from public.item_barcodes where store_id = v_store;
    delete from public.item_units where store_id = v_store;
    delete from public.item_stock where store_id = v_store;
    delete from public.stocktake_items where store_id = v_store;
    delete from public.stocktakes where store_id = v_store;
    delete from public.items where store_id = v_store;
  end if;

  -- الفترات: نقفل القديم ونفتح فترة جديدة (في التصفير الشامل)
  if p_mode in ('everything', 'transactions') then
    delete from public.stocktake_items where store_id = v_store;
    delete from public.stocktakes where store_id = v_store;
    delete from public.periods where store_id = v_store;
    delete from public.counters where store_id = v_store;
    perform public.open_period(v_store);
  end if;

  if p_mode = 'everything' then
    delete from public.customers where store_id = v_store;
    delete from public.suppliers where store_id = v_store;
  end if;

  -- إعادة حساب أرصدة المخزون من الحركات الباقية
  update public.item_stock s set qty = coalesce((select sum(m.qty) from public.stock_moves m
    where m.store_id = v_store and m.warehouse_id = s.warehouse_id and m.item_id = s.item_id), 0)
  where s.store_id = v_store and p_mode in ('sales', 'money');

  return jsonb_build_object('ok', true, 'mode', p_mode, 'store_id', v_store);
end $$;

grant execute on function public.api_admin_reset_store to authenticated;
