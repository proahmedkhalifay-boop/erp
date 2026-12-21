-- 115: فحص السعر — بيانات أكتر (وحدات وأسعارها، مخزون لكل مخزن، آخر سعر بيع، التكلفة)
create or replace function public.api_price_check(p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); i public.items; b public.item_barcodes; v_unit_name text;
        v_last record; v_units jsonb; v_wh jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into b from public.item_barcodes where store_id = v_store and barcode = p_code limit 1;
  if found then
    select * into i from public.items where id = b.item_id;
    select name into v_unit_name from public.units where id = b.unit_id;
  else
    select * into i from public.items
     where store_id = v_store and (code = p_code or name = p_code or name ilike '%' || p_code || '%')
     order by (code = p_code) desc, name limit 1;
  end if;
  if i.id is null then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'الصنف مش موجود'); end if;

  select jsonb_agg(jsonb_build_object('name', u.name, 'factor', iu.factor, 'is_base', iu.is_base,
           'sale_price', iu.sale_price, 'purchase_price', iu.purchase_price) order by iu.factor) into v_units
    from public.item_units iu join public.units u on u.id = iu.unit_id
   where iu.item_id = i.id;

  select jsonb_agg(jsonb_build_object('name', w.name, 'qty', coalesce(st.qty, 0)) order by w.name) into v_wh
    from public.warehouses w
    left join public.item_stock st on st.warehouse_id = w.id and st.item_id = i.id
   where w.store_id = v_store;

  select s.sale_date, si.unit_price into v_last
    from public.sale_items si join public.sales s on s.id = si.sale_id
   where si.item_id = i.id and s.store_id = v_store and s.status = 'posted'
   order by s.sale_date desc limit 1;

  return jsonb_build_object('ok', true, 'item', jsonb_build_object(
    'id', i.id, 'name', i.name, 'code', i.code, 'sale_price', i.sale_price, 'purchase_price', i.purchase_price,
    'unit_name', v_unit_name,
    'stock', coalesce((select sum(qty) from public.item_stock where item_id = i.id and store_id = v_store), 0),
    'min_qty', i.min_qty,
    'last_sale_price', v_last.unit_price, 'last_sale_date', v_last.sale_date,
    'avg_cost', coalesce((select sum(avg_cost * qty) / nullif(sum(qty), 0) from public.item_stock where item_id = i.id and store_id = v_store), 0),
    'units', coalesce(v_units, '[]'::jsonb),
    'warehouses', coalesce(v_wh, '[]'::jsonb),
    'barcodes', coalesce((select jsonb_agg(barcode) from public.item_barcodes where item_id = i.id), '[]'::jsonb)));
end $$;
grant execute on function public.api_price_check(text) to authenticated, anon;
