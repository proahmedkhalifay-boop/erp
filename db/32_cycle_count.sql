-- 32: جرد جزئي (cycle count) — أصناف محددة أو قسم أو اللي ليه رصيد بس
create or replace function public.api_stocktake_new_partial(p_warehouse uuid, p_item_ids uuid[] default null,
  p_category uuid default null, p_only_stock boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null or not public.can_write_stock() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if p_warehouse is null then return jsonb_build_object('ok', false, 'error', 'no_warehouse', 'message', 'اختر المخزن'); end if;
  insert into public.stocktakes(store_id, warehouse_id, period_id, user_id, take_date)
  values (v_store, p_warehouse, public.open_period(v_store), public.current_user_id(), (now() at time zone 'Africa/Cairo')::date)
  returning id into v_id;
  insert into public.stocktake_items(store_id, stocktake_id, item_id, book_qty, actual_qty, unit_cost)
  select v_store, v_id, i.id, coalesce(s.qty,0), coalesce(s.qty,0), coalesce(s.avg_cost,0)
  from public.items i
  left join public.item_stock s on s.store_id = v_store and s.warehouse_id = p_warehouse and s.item_id = i.id
  where i.store_id = v_store and i.deleted_at is null and i.active
    and (p_item_ids is null or i.id = any(p_item_ids))
    and (p_category is null or i.category_id = p_category)
    and (not coalesce(p_only_stock, false) or coalesce(s.qty,0) <> 0);
  return jsonb_build_object('ok', true, 'stocktake_id', v_id,
    'lines', (select count(*) from public.stocktake_items where stocktake_id = v_id));
end $$;

grant execute on function public.api_stocktake_new_partial to authenticated;
