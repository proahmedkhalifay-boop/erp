-- 43: متغيرات الصنف (مقاس/لون/سعة) — كل متغير SKU مستقل بباركود خاص
alter table public.items add column if not exists parent_item_id uuid references public.items(id) on delete set null;
alter table public.items add column if not exists variant_attrs jsonb;
alter table public.items add column if not exists variant_label text;
create index if not exists items_parent_idx on public.items(parent_item_id);

create or replace function public.api_variants_generate(p_parent uuid, p_attrs jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_parent public.items;
  v_combos jsonb := '[{}]'::jsonb;
  v_attr jsonb; v_vals jsonb; v_val text; v_new_combos jsonb; v_combo jsonb;
  v_label text; v_name text; v_code text; v_id uuid; v_bc text; v_created int := 0; v_skip int := 0; v_i int := 0;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.has_perm('items.price') or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بتعديل الأصناف');
  end if;
  select * into v_parent from public.items where id = p_parent and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'الصنف مش موجود'); end if;
  if jsonb_array_length(coalesce(p_attrs,'[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'error', 'no_attrs', 'message', 'حدد خاصية واحدة على الأقل');
  end if;

  -- جداء ديكارتي لكل الخصائص والقيم
  for v_attr in select value from jsonb_array_elements(p_attrs) loop
    v_vals := v_attr->'values';
    if jsonb_array_length(v_vals) = 0 then continue; end if;
    v_new_combos := '[]'::jsonb;
    for v_combo in select value from jsonb_array_elements(v_combos) loop
      for v_val in select jsonb_array_elements_text(v_vals) loop
        v_new_combos := v_new_combos || jsonb_build_array(v_combo || jsonb_build_object(v_attr->>'name', v_val));
      end loop;
    end loop;
    v_combos := v_new_combos;
  end loop;

  for v_combo in select value from jsonb_array_elements(v_combos) loop
    select string_agg(value, ' / ') into v_label from jsonb_each_text(v_combo);
    if exists (select 1 from public.items where store_id = v_store and parent_item_id = v_parent.id and variant_label = v_label) then
      v_skip := v_skip + 1; continue;
    end if;
    v_i := v_i + 1;
    v_id := gen_random_uuid();
    v_name := v_parent.name || ' — ' || v_label;
    v_code := coalesce(v_parent.code, 'ITM') || '-' || lpad(v_i::text, 2, '0');
    insert into public.items(id, store_id, code, name, category_id, default_warehouse_id, base_unit_id,
        purchase_price, sale_price, min_qty, tax_rate, notes, active, track_expiry, parent_item_id, variant_attrs, variant_label)
    values (v_id, v_store, v_code, v_name, v_parent.category_id, v_parent.default_warehouse_id, v_parent.base_unit_id,
        v_parent.purchase_price, v_parent.sale_price, v_parent.min_qty, v_parent.tax_rate, v_parent.notes, true,
        v_parent.track_expiry, v_parent.id, v_combo, v_label);
    v_bc := '2' || lpad(public.next_number(v_store, 'barcode')::text, 12, '0');
    insert into public.item_barcodes(store_id, item_id, barcode, kind, is_primary)
    values (v_store, v_id, v_bc, 'fixed', true);
    insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
    select v_store, w.id, v_id, 0, v_parent.purchase_price
      from public.warehouses w where w.store_id = v_store and w.active is not false
    on conflict do nothing;
    v_created := v_created + 1;
  end loop;
  return jsonb_build_object('ok', true, 'created', v_created, 'skipped', v_skip);
end $$;
grant execute on function public.api_variants_generate(uuid, jsonb) to authenticated;
