-- 112: تصفير بنود مختارة (تحديد متعدد) — نفس الضمانات: نسخة احتياطية + تأكيد كتابي + سجل + ترتيب آمن
create or replace function public.api_store_reset_many(p_scopes text[], p_word text, p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare
  v_store uuid;
  v_bk jsonb;
  v_bk_id uuid;
  v_ops text[] := array[]::text[];
  v_s text;
  v_op text;
  v_n bigint;
  v_counts jsonb := '{}'::jsonb;
  v_total bigint := 0;
  v_order text[] := array[
    'stock_moves_sale','stock_moves_purchase','sale_payments','sales_docs','sale_items','return_items','returns','sales',
    'purchase_order_items','purchase_orders','supplier_item_prices','purchase_items','purchases',
    'stocktake_items','stocktakes','transfer_items','transfers','item_batches','item_serials','item_prices',
    'item_units','item_barcodes','item_stock','holds','promotions','items','categories','units',
    'credit_alerts','customers','suppliers',
    'cash_movements','vouchers_receipt','vouchers_payment','cheques','asset_depreciations','assets',
    'journal_lines','journal_entries','recurring_expenses','attendance','payroll_items','payroll_runs','employees',
    'cost_centers','price_lists','accounts_cash','accounts_bank',
    'doc_attachments','shifts','stock_moves_all','periods','counters','warehouses','opening','reopen_period'
  ];
  v_allowed text[] := array['sales','purchases','inventory','parties','finance','operations','hr','everything',
    'd_items','d_units','d_categories','d_warehouses','d_accounts','d_cash','d_receipts','d_payments','d_journal','d_opening','d_banks'];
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
    return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'المحل مش موجود');
  end if;
  if coalesce(btrim(p_word), '') <> 'تصفير' then
    return jsonb_build_object('ok', false, 'error', 'bad_word', 'message', 'لازم تكتب كلمة «تصفير» للتأكيد');
  end if;
  if p_scopes is null or array_length(p_scopes, 1) is null then
    return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'اختار بند واحد على الأقل');
  end if;
  if exists (select 1 from unnest(p_scopes) x where x <> all (v_allowed)) then
    return jsonb_build_object('ok', false, 'error', 'bad_scope', 'message', 'فيه بند غير معروف في التحديد');
  end if;

  -- توسيع البنود لعمليات
  foreach v_s in array p_scopes loop
    v_ops := v_ops || case v_s
      when 'sales' then array['stock_moves_sale','sale_payments','sales_docs','sale_items','return_items','returns','sales','promotions']
      when 'purchases' then array['stock_moves_purchase','purchase_order_items','purchase_orders','supplier_item_prices','purchase_items','purchases']
      when 'inventory' then array['stocktake_items','stocktakes','transfer_items','transfers','item_batches','item_serials',
                                'item_prices','item_units','item_barcodes','item_stock','holds','promotions','supplier_item_prices','items','categories','units']
      when 'parties' then array['credit_alerts','customers','suppliers']
      when 'finance' then array['cash_movements','vouchers_receipt','vouchers_payment','cheques','sale_payments','payroll_items','payroll_runs',
                              'asset_depreciations','assets','journal_lines','journal_entries','recurring_expenses','cost_centers','price_lists','accounts_cash']
      when 'operations' then array['doc_attachments','holds','shifts','periods','counters','reopen_period']
      when 'hr' then array['attendance','payroll_items','payroll_runs','employees']
      when 'everything' then v_order
      when 'd_items' then array['item_barcodes','item_units','item_stock','item_prices','item_batches','item_serials','supplier_item_prices','promotions','stocktake_items','transfer_items','sale_items','purchase_items','purchase_order_items','items']
      when 'd_units' then array['units']
      when 'd_categories' then array['categories']
      when 'd_warehouses' then array['warehouses']
      when 'd_accounts' then array['accounts_cash']
      when 'd_cash' then array['cash_movements']
      when 'd_receipts' then array['vouchers_receipt']
      when 'd_payments' then array['vouchers_payment']
      when 'd_journal' then array['journal_lines','journal_entries']
      when 'd_opening' then array['opening']
      when 'd_banks' then array['accounts_bank']
      else array[]::text[]
    end;
  end loop;
  v_ops := array(select distinct unnest(v_ops));

  -- نسخة احتياطية إلزامية
  v_bk := public.api_backup_store(v_store);
  if v_bk is null or not coalesce((v_bk->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'backup_failed', 'message', 'تعذر إنشاء نسخة احتياطية — التصفير اتلغى');
  end if;
  insert into public.backups(store_id, kind, size_bytes, payload, user_id)
  values (v_store, 'pre_reset', length(v_bk::text), v_bk, public.current_user_id())
  returning id into v_bk_id;

  begin
    if 'categories' = any (v_ops) then
      update public.categories set parent_id = null where store_id = v_store;
    end if;

    foreach v_op in array v_order loop
      if v_op = any (v_ops) then
        case v_op
          when 'stock_moves_sale' then delete from public.stock_moves where store_id = v_store and kind in ('sale','return_in');
          when 'stock_moves_purchase' then delete from public.stock_moves where store_id = v_store and kind in ('purchase','return_out');
          when 'stock_moves_all' then delete from public.stock_moves where store_id = v_store;
          when 'vouchers_receipt' then delete from public.vouchers where store_id = v_store and kind = 'receipt';
          when 'vouchers_payment' then delete from public.vouchers where store_id = v_store and kind = 'payment';
          when 'accounts_cash' then delete from public.accounts where store_id = v_store and kind = 'cash';
          when 'accounts_bank' then delete from public.accounts where store_id = v_store and kind = 'bank';
          when 'opening' then
            update public.accounts set opening_balance = 0 where store_id = v_store;
            update public.customers set opening_balance = 0 where store_id = v_store;
            update public.suppliers set opening_balance = 0 where store_id = v_store;
          when 'periods' then delete from public.periods where store_id = v_store;
          when 'counters' then delete from public.counters where store_id = v_store;
          when 'reopen_period' then perform public.open_period(v_store);
          else execute format('delete from public.%I where store_id = $1', v_op) using v_store;
        end case;
        get diagnostics v_n = row_count;
        v_total := v_total + v_n;
        if v_n > 0 then v_counts := v_counts || jsonb_build_object(v_op, v_n); end if;
      end if;
    end loop;
  exception
    when foreign_key_violation then
      return jsonb_build_object('ok', false, 'error', 'conflict',
        'message', 'التحديد فيه تعارض: فيه بيانات مربوطة بالبنود المختارة لسه موجودة. زوّد البند المرتبط في التحديد (زي «المبيعات» أو «المشتريات» أو «المخزون») وحاول تاني.',
        'detail', SQLERRM);
    when others then
      return jsonb_build_object('ok', false, 'error', 'failed', 'message', SQLERRM);
  end;

  insert into public.audit_log(store_id, user_id, action, table_name, row_id, after, at)
  values (v_store, public.current_user_id(), 'data_reset', array_to_string(p_scopes, ','), v_bk_id,
          jsonb_build_object('scopes', to_jsonb(p_scopes), 'deleted', v_counts, 'rows', v_total, 'backup_id', v_bk_id), now());

  return jsonb_build_object('ok', true, 'scopes', to_jsonb(p_scopes), 'store_id', v_store,
                            'backup_id', v_bk_id, 'rows', v_total, 'deleted', v_counts);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'failed', 'message', SQLERRM);
end $fn$;

revoke execute on function public.api_store_reset_many(text[], text, uuid) from public;
grant execute on function public.api_store_reset_many(text[], text, uuid) to anon, authenticated;
