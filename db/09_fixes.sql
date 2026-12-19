-- 09_fixes: Cairo dates for stocktakes + diff value summary
alter table public.stocktakes add column if not exists diff_value numeric not null default 0;

create or replace function public.api_stocktake_new(p_warehouse uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null or not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  insert into public.stocktakes(store_id, warehouse_id, period_id, user_id, take_date)
  values (v_store, p_warehouse, public.open_period(v_store), public.current_user_id(), (now() at time zone 'Africa/Cairo')::date)
  returning id into v_id;
  insert into public.stocktake_items(store_id, stocktake_id, item_id, book_qty, actual_qty, unit_cost)
  select v_store, v_id, i.id, coalesce(s.qty,0), coalesce(s.qty,0), coalesce(s.avg_cost,0)
  from public.items i
  left join public.item_stock s on s.store_id = v_store and s.warehouse_id = p_warehouse and s.item_id = i.id
  where i.store_id = v_store and i.deleted_at is null and i.active;
  return jsonb_build_object('ok', true, 'stocktake_id', v_id);
end $$;

create or replace function public.api_stocktake_save(p_id uuid, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_l jsonb;
begin
  if v_store is null or not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if not exists (select 1 from public.stocktakes where id = p_id and store_id = v_store and status = 'draft') then
    return jsonb_build_object('ok', false, 'error', 'locked', 'message', 'الجرد معتمد ومش قابل للتعديل');
  end if;
  for v_l in select * from jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) loop
    update public.stocktake_items set actual_qty = coalesce((v_l->>'actual_qty')::numeric, actual_qty)
    where id = (v_l->>'id')::uuid and stocktake_id = p_id and store_id = v_store;
  end loop;
  update public.stocktakes set diff_value = coalesce((select sum(diff_value) from public.stocktake_items where stocktake_id = p_id), 0),
    updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_stocktake_approve(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_st public.stocktakes; v_it record; v_val numeric := 0;
begin
  if v_store is null or not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'اعتماد الجرد للمدير فقط'); end if;
  select * into v_st from public.stocktakes where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_st.status = 'approved' then return jsonb_build_object('ok', true, 'already', true); end if;
  for v_it in select * from public.stocktake_items where stocktake_id = p_id loop
    if coalesce(v_it.diff_qty,0) <> 0 then
      insert into public.stock_moves(store_id, warehouse_id, item_id, qty, unit_cost, kind, ref_table, ref_id, period_id, user_id, note)
      values (v_store, v_st.warehouse_id, v_it.item_id, v_it.diff_qty, v_it.unit_cost, 'stocktake', 'stocktakes', p_id,
              v_st.period_id, public.current_user_id(), 'تسوية جرد');
      insert into public.item_stock(store_id, warehouse_id, item_id, qty, avg_cost)
      values (v_store, v_st.warehouse_id, v_it.item_id, v_it.actual_qty, v_it.unit_cost)
      on conflict (store_id, warehouse_id, item_id) do update set qty = v_it.actual_qty, updated_at = now();
      v_val := v_val + coalesce(v_it.diff_value,0);
    end if;
  end loop;
  update public.stocktakes set status = 'approved', diff_value = v_val, updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'diff_value', v_val);
end $$;

grant execute on function public.api_stocktake_new, public.api_stocktake_save, public.api_stocktake_approve to authenticated;
