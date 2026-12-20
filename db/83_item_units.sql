-- 83: وحدات الصنف: اسم حر، منع التكرار داخل الصنف، وتغيير الوحدة الأساسية بتحويل آمن
create or replace function public.api_item_unit_add(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_item uuid := nullif(p->>'item_id','')::uuid;
  v_name text := nullif(trim(p->>'unit_name'), ''); v_factor numeric := coalesce((p->>'factor')::numeric, 1);
  v_unit uuid; v_item_row public.items;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'مش مسموح'); end if;
  if v_name is null then return jsonb_build_object('ok', false, 'error', 'no_name', 'message', 'اكتب اسم الوحدة'); end if;
  if v_factor <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_factor', 'message', 'المعامل لازم يكون أكبر من صفر'); end if;
  select * into v_item_row from public.items where id = v_item and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'الصنف مش موجود'); end if;

  -- منع تكرار اسم الوحدة داخل نفس الصنف
  if exists (select 1 from public.item_units iu join public.units u on u.id = iu.unit_id
              where iu.item_id = v_item and lower(trim(u.name)) = lower(v_name)) then
    return jsonb_build_object('ok', false, 'error', 'duplicate_unit',
      'message', 'فيه وحدة بنفس الاسم على الصنف ده — استخدم اسم تاني أو عدّل المعامل');
  end if;

  select id into v_unit from public.units
   where store_id = v_store and lower(trim(name)) = lower(v_name) and deleted_at is null limit 1;
  if v_unit is null then
    insert into public.units(store_id, name, symbol) values (v_store, v_name, v_name) returning id into v_unit;
  end if;

  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base)
  values (v_store, v_item, v_unit, v_factor, nullif(p->>'sale_price','')::numeric, nullif(p->>'purchase_price','')::numeric,
          not exists (select 1 from public.item_units where item_id = v_item))
  returning id into v_unit;

  return jsonb_build_object('ok', true, 'id', v_unit);
end $$;

create or replace function public.api_item_unit_base_impact(p_item_unit uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); iu public.item_units; v_moves int; v_stock numeric; v_base_factor numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into iu from public.item_units where id = p_item_unit and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select count(*) into v_moves from public.stock_moves where store_id = v_store and item_id = iu.item_id;
  select coalesce(sum(qty),0) into v_stock from public.item_stock where store_id = v_store and item_id = iu.item_id;
  select factor into v_base_factor from public.item_units where item_id = iu.item_id and is_base limit 1;
  return jsonb_build_object('ok', true, 'item_id', iu.item_id, 'factor', iu.factor,
    'current_base_factor', coalesce(v_base_factor, 1), 'stock_base_qty', v_stock, 'moves', v_moves,
    'stock_after', round(v_stock / nullif(iu.factor,0), 3));
end $$;

create or replace function public.api_item_unit_set_base(p_item_unit uuid, p_confirm boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); iu public.item_units; v_old_factor numeric; v_moves int; v_stock numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'مش مسموح'); end if;
  select * into iu from public.item_units where id = p_item_unit and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if iu.is_base then return jsonb_build_object('ok', true, 'already', true); end if;

  select factor into v_old_factor from public.item_units where item_id = iu.item_id and is_base limit 1;
  v_old_factor := coalesce(v_old_factor, 1);
  select count(*) into v_moves from public.stock_moves where store_id = v_store and item_id = iu.item_id;
  select coalesce(sum(qty),0) into v_stock from public.item_stock where store_id = v_store and item_id = iu.item_id;

  if (v_moves > 0 or v_stock <> 0) and not coalesce(p_confirm, false) then
    return jsonb_build_object('ok', false, 'error', 'needs_confirm',
      'message', 'الصنف عنده حركات/رصيد — تأكيدك مطلوب قبل التغيير',
      'moves', v_moves, 'stock_base_qty', v_stock,
      'stock_after', round(v_stock / nullif(iu.factor,0), 3), 'old_base_factor', v_old_factor);
  end if;

  -- تحويل المعاملات كلها على الأساس الجديد + تحويل الأرصدة
  update public.item_units set factor = round(factor / iu.factor, 6), is_base = (id = p_item_unit)
   where item_id = iu.item_id;
  update public.item_stock set qty = round(qty / iu.factor, 3), updated_at = now()
   where store_id = v_store and item_id = iu.item_id;
  update public.items set base_unit_id = iu.unit_id, updated_at = now() where id = iu.item_id;

  return jsonb_build_object('ok', true, 'new_base_factor', 1, 'converted_moves', v_moves, 'stock_after', round(v_stock / nullif(iu.factor,0), 3));
end $$;

grant execute on function public.api_item_unit_add(jsonb) to authenticated, anon;
grant execute on function public.api_item_unit_base_impact(uuid) to authenticated, anon;
grant execute on function public.api_item_unit_set_base(uuid, boolean) to authenticated, anon;
