-- 31b: أنواع حركات المخزون للتسويات + منع التحويل لنفس الخزينة
alter table public.stock_moves drop constraint if exists stock_moves_kind_check;
alter table public.stock_moves add constraint stock_moves_kind_check
  check (kind = any (array['sale','purchase','return_in','return_out','adjust','adjust_in','adjust_out','damage',
                           'transfer_in','transfer_out','stocktake','opening']));

create or replace function public.api_transfer_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  v_kind text := coalesce(p->>'kind','warehouse');
  v_no text; v_items jsonb := coalesce(p->'items','[]'::jsonb); v_it jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_write_stock() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if v_kind = 'warehouse' then
    if nullif(p->>'from_warehouse_id','') is null or nullif(p->>'to_warehouse_id','') is null then
      return jsonb_build_object('ok', false, 'error', 'no_wh', 'message', 'اختر المخزن المرسل والمستقبل');
    end if;
    if (p->>'from_warehouse_id') = (p->>'to_warehouse_id') then
      return jsonb_build_object('ok', false, 'error', 'same_wh', 'message', 'المخزن المرسل والمستقبل نفس المخزن');
    end if;
    if jsonb_array_length(v_items) = 0 then
      return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'مفيش أصناف');
    end if;
  else
    if coalesce((p->>'amount')::numeric, 0) <= 0 then
      return jsonb_build_object('ok', false, 'error', 'no_amount', 'message', 'اكتب مبلغ التحويل');
    end if;
    if nullif(p->>'from_account_id','') is null or nullif(p->>'to_account_id','') is null then
      return jsonb_build_object('ok', false, 'error', 'no_acc', 'message', 'اختر الخزينة المرسلة والمستقبلة');
    end if;
    if (p->>'from_account_id') = (p->>'to_account_id') then
      return jsonb_build_object('ok', false, 'error', 'same_acc', 'message', 'الخزينة المرسلة والمستقبلة نفس الخزينة');
    end if;
  end if;
  if exists (select 1 from public.transfers where id = v_id) then
    if (select status from public.transfers where id = v_id) <> 'draft' then
      return jsonb_build_object('ok', false, 'error', 'posted', 'message', 'التحويل مرحّل بالفعل');
    end if;
    delete from public.transfer_items where transfer_id = v_id;
    update public.transfers set kind = v_kind,
      from_warehouse_id = nullif(p->>'from_warehouse_id','')::uuid,
      to_warehouse_id = nullif(p->>'to_warehouse_id','')::uuid,
      from_account_id = nullif(p->>'from_account_id','')::uuid,
      to_account_id = nullif(p->>'to_account_id','')::uuid,
      amount = coalesce((p->>'amount')::numeric, 0),
      received_by = p->>'received_by', notes = p->>'notes'
     where id = v_id;
  else
    v_no := (case when v_kind = 'cash' then 'CT-' else 'TR-' end) || lpad(public.next_number(v_store, case when v_kind='cash' then 'cash_transfer' else 'transfer' end)::text, 5, '0');
    insert into public.transfers(id, store_id, transfer_no, kind, from_warehouse_id, to_warehouse_id,
      from_account_id, to_account_id, amount, received_by, notes, user_id)
    values (v_id, v_store, v_no, v_kind, nullif(p->>'from_warehouse_id','')::uuid, nullif(p->>'to_warehouse_id','')::uuid,
      nullif(p->>'from_account_id','')::uuid, nullif(p->>'to_account_id','')::uuid,
      coalesce((p->>'amount')::numeric, 0), p->>'received_by', p->>'notes', public.current_user_id());
  end if;
  for v_it in select value from jsonb_array_elements(v_items) loop
    insert into public.transfer_items(store_id, transfer_id, item_id, unit_id, qty, factor)
    values (v_store, v_id, (v_it->>'item_id')::uuid, nullif(v_it->>'unit_id','')::uuid,
            coalesce((v_it->>'qty')::numeric,0), coalesce((v_it->>'factor')::numeric,1));
  end loop;
  select transfer_no into v_no from public.transfers where id = v_id;
  return jsonb_build_object('ok', true, 'transfer_id', v_id, 'transfer_no', v_no);
end $$;

grant execute on function public.api_transfer_save to authenticated;
