-- 70: فحص وإصلاح الأرصدة (مخزون، أرصدة العملاء/الموردين، الخزينة)
create or replace function public.api_balance_audit()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_build_object(
    'stock', coalesce((select jsonb_agg(jsonb_build_object('item_id', z.item_id, 'item', z.name, 'warehouse_id', z.warehouse_id, 'warehouse', z.wname,
                'stock_qty', z.q1, 'moves_qty', z.q2, 'diff', round(z.q1 - z.q2, 3)) order by abs(z.q1 - z.q2) desc)
        from (
          select i.id item_id, i.name, w.id warehouse_id, w.name wname,
            coalesce((select sum(qty) from item_stock st where st.item_id=i.id and st.warehouse_id=w.id),0) q1,
            coalesce((select sum(m.qty) from stock_moves m where m.item_id=i.id and m.warehouse_id=w.id),0) q2
          from items i join warehouses w on w.store_id=i.store_id
          where i.store_id=v_store and i.active
        ) z where abs(z.q1 - z.q2) > 0.001), '[]'::jsonb),
    'negative', coalesce((select jsonb_agg(jsonb_build_object('item_id', i.id, 'item', i.name, 'warehouse', w.name, 'qty', st.qty))
        from item_stock st join items i on i.id=st.item_id join warehouses w on w.id=st.warehouse_id
        where st.store_id=v_store and st.qty < 0), '[]'::jsonb),
    'orphan_moves', coalesce((select count(*) from stock_moves m where m.store_id=v_store
        and not exists(select 1 from items i where i.id=m.item_id)), 0),
    'unbalanced_entries', coalesce((select count(*) from (
        select entry_id from journal_lines where store_id=v_store group by entry_id
        having abs(sum(debit)-sum(credit)) > 0.001) q), 0)
  ) into v;
  return jsonb_build_object('ok', true, 'audit', v);
end $$;

-- إصلاح: إعادة بناء أرصدة المخزون من حركات المخزون (stock_moves هي المصدر)
create or replace function public.api_balance_fix_stock()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_n int := 0; r record;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  for r in select i.id item_id, w.id warehouse_id,
             coalesce((select sum(qty) from item_stock st where st.item_id=i.id and st.warehouse_id=w.id),0) q1,
             coalesce((select sum(m.qty) from stock_moves m where m.item_id=i.id and m.warehouse_id=w.id),0) q2
           from items i join warehouses w on w.store_id=i.store_id
           where i.store_id=v_store and i.active loop
    continue when abs(r.q1 - r.q2) <= 0.001;
    if exists(select 1 from item_stock st where st.item_id=r.item_id and st.warehouse_id=r.warehouse_id) then
      update item_stock set qty = r.q2, updated_at = now() where item_id=r.item_id and warehouse_id=r.warehouse_id;
    else
      insert into item_stock(store_id, item_id, warehouse_id, qty) values (v_store, r.item_id, r.warehouse_id, r.q2);
    end if;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'fixed', v_n);
end $$;

grant execute on function public.api_balance_audit() to authenticated, anon;
grant execute on function public.api_balance_fix_stock() to authenticated, anon;
