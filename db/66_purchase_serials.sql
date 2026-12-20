-- 66: استلام السيريالات مع فاتورة الشراء نفسها
create or replace function public.api_post_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store(); v_lines jsonb := '[]'::jsonb;
  v_paid numeric; v_due numeric; v_total numeric; v_sub numeric; v_disc numeric; v_add numeric;
  v_method text := coalesce(p->>'payment_method','cash');
  v_it jsonb; v_serial text; v_qty numeric; v_added int := 0; v_dup text[] := '{}';
  v_item public.items; v_wm int; v_end date;
begin
  r := public.api_post_purchase_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or coalesce((r->>'duplicate')::boolean,false) then
    return r;
  end if;

  -- السيريالات المستلمة مع الفاتورة
  for v_it in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    continue when jsonb_array_length(coalesce(v_it->'serials','[]'::jsonb)) = 0;
    select * into v_item from public.items where id = (v_it->>'item_id')::uuid and store_id = v_store;
    v_wm := coalesce(v_item.warranty_months, 0);
    v_end := case when v_wm > 0 then current_date + (v_wm || ' months')::interval else null end;
    for v_serial in select jsonb_array_elements_text(v_it->'serials') loop
      begin
        insert into public.item_serials(store_id, item_id, warehouse_id, serial, status, cost, purchase_id,
          purchase_date, warranty_months, warranty_end)
        values (v_store, v_item.id, coalesce((p->>'warehouse_id')::uuid, public.current_warehouse()),
          trim(v_serial), 'in_stock', coalesce((v_it->>'unit_price')::numeric,0), (r->>'purchase_id')::uuid,
          current_date, v_wm, v_end::date);
        v_added := v_added + 1;
      exception when unique_violation then
        v_dup := v_dup || v_serial;
      end;
    end loop;
    update public.items set track_serials = true where id = v_item.id and track_serials = false;
  end loop;

  v_sub := coalesce((r->>'total')::numeric,0) + coalesce((r->>'discount')::numeric,0);
  v_disc := public.inv_calc(v_sub, coalesce(p->>'discount_type','amount'), coalesce((p->>'discount_value')::numeric, coalesce((r->>'discount')::numeric,0)));
  v_add := public.inv_calc(v_sub, coalesce(p->>'addition_type','amount'), coalesce((p->>'addition_value')::numeric, 0));
  v_total := round(v_sub - v_disc + v_add, 2);
  v_paid := coalesce((r->>'paid')::numeric, 0);
  if v_paid > v_total then v_paid := v_total; end if;
  v_due := round(greatest(v_total - v_paid, 0), 2);

  update public.purchases set subtotal = v_sub, discount = v_disc, addition = v_add, total = v_total,
    paid = v_paid, due = v_due, discount_type = coalesce(p->>'discount_type','amount'),
    addition_type = coalesce(p->>'addition_type','amount')
   where id = (r->>'purchase_id')::uuid;

  if v_total > 0 then v_lines := v_lines || jsonb_build_object('account','inventory','debit',v_total,'memo','مخزون مشتريات'); end if;
  if v_paid > 0 then
    v_lines := v_lines || jsonb_build_object('account', case when v_method='card' then 'bank' else 'cash' end,
      'credit', v_paid, 'memo', 'دفع مشتريات');
  end if;
  if v_due > 0 then v_lines := v_lines || jsonb_build_object('account','ap','credit',v_due,'memo','آجل مشتريات'); end if;
  perform public.ledger_post(v_store, current_date, 'purchase', (r->>'purchase_id')::uuid,
    'فاتورة شراء ' || coalesce(r->>'invoice_no',''), v_lines);

  return r || jsonb_build_object('subtotal', v_sub, 'discount', v_disc, 'addition', v_add,
    'total', v_total, 'paid', v_paid, 'due', v_due,
    'serials_added', v_added, 'serials_duplicates', to_jsonb(v_dup));
end $$;
grant execute on function public.api_post_purchase(jsonb) to authenticated;
