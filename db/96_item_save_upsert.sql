-- 96: api_item_save — التطبيق بيبعت id جديد مع الإضافة، فلو مفيش صف بنفس الـid نعمل إدخال بيه (upsert)
create or replace function public.api_item_save(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid; v_row public.items;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بتعديل الأصناف'); end if;
  if coalesce(trim(p->>'name'), '') = '' then return jsonb_build_object('ok', false, 'error', 'no_name', 'message', 'اسم الصنف مطلوب'); end if;

  v_id := nullif(p->>'id', '')::uuid;
  if v_id is not null then
    update public.items set
      code = nullif(p->>'code',''), name = trim(p->>'name'),
      category_id = nullif(p->>'category_id','')::uuid,
      default_warehouse_id = nullif(p->>'default_warehouse_id','')::uuid,
      base_unit_id = nullif(p->>'base_unit_id','')::uuid,
      purchase_price = case when public.can_see_cost() and p ? 'purchase_price' then coalesce((p->>'purchase_price')::numeric, 0) else purchase_price end,
      sale_price = coalesce((p->>'sale_price')::numeric, sale_price),
      min_qty = coalesce((p->>'min_qty')::numeric, min_qty),
      tax_rate = coalesce((p->>'tax_rate')::numeric, tax_rate),
      image_url = nullif(p->>'image_url',''), notes = nullif(p->>'notes',''),
      active = coalesce((p->>'active')::boolean, active),
      track_expiry = coalesce((p->>'track_expiry')::boolean, track_expiry),
      substitute_ids = coalesce((select array_agg(x.value::uuid) from jsonb_array_elements_text(coalesce(p->'substitute_ids', '[]'::jsonb)) x), substitute_ids),
      parent_item_id = nullif(p->>'parent_item_id','')::uuid,
      variant_label = nullif(p->>'variant_label',''),
      track_serials = coalesce((p->>'track_serials')::boolean, track_serials),
      warranty_months = coalesce((p->>'warranty_months')::int, warranty_months),
      no_price_change = coalesce((p->>'no_price_change')::boolean, no_price_change),
      updated_at = now()
    where id = v_id and store_id = v_store
    returning * into v_row;
  end if;

  if v_row.id is null then
    insert into public.items(id, store_id, code, name, category_id, default_warehouse_id, base_unit_id,
      purchase_price, sale_price, min_qty, tax_rate, image_url, notes, active, track_expiry,
      substitute_ids, parent_item_id, variant_attrs, variant_label, track_serials, warranty_months, no_price_change)
    values (coalesce(v_id, gen_random_uuid()), v_store, nullif(p->>'code',''), trim(p->>'name'),
      nullif(p->>'category_id','')::uuid, nullif(p->>'default_warehouse_id','')::uuid, nullif(p->>'base_unit_id','')::uuid,
      case when public.can_see_cost() then coalesce((p->>'purchase_price')::numeric, 0) else 0 end,
      coalesce((p->>'sale_price')::numeric, 0), coalesce((p->>'min_qty')::numeric, 0),
      coalesce((p->>'tax_rate')::numeric, 0), nullif(p->>'image_url',''), nullif(p->>'notes',''),
      coalesce((p->>'active')::boolean, true), coalesce((p->>'track_expiry')::boolean, false),
      (select array_agg(x.value::uuid) from jsonb_array_elements_text(coalesce(p->'substitute_ids', '[]'::jsonb)) x),
      nullif(p->>'parent_item_id','')::uuid, nullif(p->>'variant_attrs','')::jsonb, nullif(p->>'variant_label',''),
      coalesce((p->>'track_serials')::boolean, false), coalesce((p->>'warranty_months')::int, 0),
      coalesce((p->>'no_price_change')::boolean, false))
    returning * into v_row;
  end if;

  return jsonb_build_object('ok', true, 'item', to_jsonb(v_row));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'duplicate', 'message', 'الكود أو اسم الصنف مستخدم بالفعل');
end $$;
