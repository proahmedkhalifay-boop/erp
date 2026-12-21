-- 111: تصفير بيانات المحل بأقسام + نسخة احتياطية إلزامية قبل أي حذف + سجل عمليات
create or replace function public.api_store_reset(p_scope text, p_word text, p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare
  v_store uuid;
  v_bk jsonb;
  v_bk_id uuid;
  v_tables text[];
  v_t text;
  v_n bigint;
  v_counts jsonb := '{}'::jsonb;
  v_total bigint := 0;
begin
  -- (١) الصلاحية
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

  -- (٢) التأكيد الكتابي
  if coalesce(btrim(p_word), '') <> 'تصفير' then
    return jsonb_build_object('ok', false, 'error', 'bad_word', 'message', 'لازم تكتب كلمة «تصفير» للتأكيد');
  end if;
  if p_scope not in ('sales','purchases','inventory','parties','finance','operations','hr','everything',
                     'd_items','d_units','d_categories','d_warehouses','d_accounts','d_cash',
                     'd_receipts','d_payments','d_journal','d_opening','d_banks') then
    return jsonb_build_object('ok', false, 'error', 'bad_scope', 'message', 'بند غير معروف');
  end if;

  -- (٣) نسخة احتياطية إلزامية — لو فشلت مفيش أي حذف
  v_bk := public.api_backup_store(v_store);
  if v_bk is null or not coalesce((v_bk->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'backup_failed', 'message', 'تعذر إنشاء نسخة احتياطية — التصفير اتلغى');
  end if;
  insert into public.backups(store_id, kind, size_bytes, payload, user_id)
  values (v_store, 'pre_reset', length(v_bk::text), v_bk, public.current_user_id())
  returning id into v_bk_id;

  begin
    -- (٤) الحذف بترتيب آمن (الأبناء قبل الآباء)
    if p_scope = 'sales' then
      v_tables := array['sale_payments','sales_docs','sale_items','return_items','returns','sales','promotions'];
      delete from public.stock_moves where store_id = v_store and kind in ('sale','return_in');
    elsif p_scope = 'purchases' then
      v_tables := array['purchase_order_items','purchase_orders','supplier_item_prices','purchase_items','purchases'];
      delete from public.stock_moves where store_id = v_store and kind in ('purchase','return_out');
    elsif p_scope = 'inventory' then
      v_tables := array['stocktake_items','stocktakes','transfer_items','transfers','item_batches','item_serials',
                        'item_prices','item_units','item_barcodes','item_stock','holds','promotions',
                        'supplier_item_prices','items','categories','units'];
    elsif p_scope = 'parties' then
      if exists (select 1 from public.sales where store_id = v_store) or exists (select 1 from public.sales_docs where store_id = v_store) then
        raise exception 'فيه فواتير/أوامر بيع لسه موجودة — صفّر «المبيعات» الأول';
      end if;
      if exists (select 1 from public.purchases where store_id = v_store) or exists (select 1 from public.purchase_orders where store_id = v_store) then
        raise exception 'فيه فواتير/أوامر شراء لسه موجودة — صفّر «المشتريات» الأول';
      end if;
      v_tables := array['credit_alerts','customers','suppliers'];
    elsif p_scope = 'finance' then
      if exists (select 1 from public.transfers where store_id = v_store) then
        raise exception 'فيه تحويلات مخزنية لسه موجودة — صفّر «المخزون» الأول';
      end if;
      v_tables := array['cash_movements','vouchers','cheques','sale_payments','payroll_items','payroll_runs',
                        'asset_depreciations','assets','journal_lines','journal_entries','recurring_expenses',
                        'cost_centers','price_lists','accounts'];
    elsif p_scope = 'operations' then
      v_tables := array['doc_attachments','holds','shifts'];
      delete from public.periods where store_id = v_store;
      delete from public.counters where store_id = v_store;
      perform public.open_period(v_store);
    elsif p_scope = 'hr' then
      v_tables := array['attendance','payroll_items','payroll_runs','employees'];
    elsif p_scope = 'd_items' then
      if exists (select 1 from public.sales where store_id = v_store) or exists (select 1 from public.purchases where store_id = v_store)
         or exists (select 1 from public.stock_moves where store_id = v_store) or exists (select 1 from public.stocktakes where store_id = v_store)
         or exists (select 1 from public.transfers where store_id = v_store) or exists (select 1 from public.purchase_orders where store_id = v_store)
         or exists (select 1 from public.sales_docs where store_id = v_store) then
        raise exception 'فيه حركات أو فواتير مرتبطة بالأصناف — صفّر «المبيعات» و«المشتريات» و«المخزون» الأول';
      end if;
      v_tables := array['item_barcodes','item_units','item_stock','item_prices','item_batches','item_serials',
                        'supplier_item_prices','promotions','stocktake_items','transfer_items','sale_items',
                        'purchase_items','purchase_order_items','items'];
    elsif p_scope = 'd_units' then
      if exists (select 1 from public.items where store_id = v_store) then
        raise exception 'فيه أصناف مسجلة على الوحدات — صفّر «الأصناف» الأول';
      end if;
      v_tables := array['units'];
    elsif p_scope = 'd_categories' then
      if exists (select 1 from public.items where store_id = v_store) then
        raise exception 'فيه أصناف مسجلة على الأقسام — صفّر «الأصناف» الأول';
      end if;
      update public.categories set parent_id = null where store_id = v_store;
      v_tables := array['categories'];
    elsif p_scope = 'd_warehouses' then
      if exists (select 1 from public.items where store_id = v_store) or exists (select 1 from public.sales where store_id = v_store)
         or exists (select 1 from public.purchases where store_id = v_store) or exists (select 1 from public.stock_moves where store_id = v_store)
         or exists (select 1 from public.shifts where store_id = v_store) or exists (select 1 from public.transfers where store_id = v_store)
         or exists (select 1 from public.stocktakes where store_id = v_store) or exists (select 1 from public.holds where store_id = v_store)
         or exists (select 1 from public.purchase_orders where store_id = v_store) or exists (select 1 from public.sales_docs where store_id = v_store) then
        raise exception 'المخازن مربوطة بأصناف أو حركات أو ورديات — صفّر «المخزون» و«التشغيل» الأول';
      end if;
      v_tables := array['warehouses'];
    elsif p_scope = 'd_accounts' then
      if exists (select 1 from public.cash_movements where store_id = v_store) or exists (select 1 from public.vouchers where store_id = v_store)
         or exists (select 1 from public.transfers where store_id = v_store) or exists (select 1 from public.recurring_expenses where store_id = v_store) then
        raise exception 'فيه حركات أو سندات أو تحويلات على الحسابات — صفّر «حركات الخزينة» و«السندات» و«المخزون» الأول';
      end if;
      delete from public.accounts where store_id = v_store and kind = 'cash';
    elsif p_scope = 'd_cash' then
      v_tables := array['cash_movements'];
    elsif p_scope = 'd_receipts' then
      delete from public.vouchers where store_id = v_store and kind = 'receipt';
      get diagnostics v_n = row_count; v_total := v_total + v_n;
      if v_n > 0 then v_counts := v_counts || jsonb_build_object('vouchers_receipt', v_n); end if;
    elsif p_scope = 'd_payments' then
      delete from public.vouchers where store_id = v_store and kind = 'payment';
      get diagnostics v_n = row_count; v_total := v_total + v_n;
      if v_n > 0 then v_counts := v_counts || jsonb_build_object('vouchers_payment', v_n); end if;
    elsif p_scope = 'd_journal' then
      if exists (select 1 from public.payroll_runs where store_id = v_store) or exists (select 1 from public.asset_depreciations where store_id = v_store) then
        raise exception 'فيه مرتبات أو إهلاك أصول مرتبط بالقيود — صفّر «الموظفين والمرتبات» و«المالية» الأول';
      end if;
      v_tables := array['journal_lines','journal_entries'];
    elsif p_scope = 'd_opening' then
      update public.accounts set opening_balance = 0 where store_id = v_store;
      get diagnostics v_n = row_count; v_total := v_total + v_n;
      if v_n > 0 then v_counts := v_counts || jsonb_build_object('accounts_opening', v_n); end if;
      update public.customers set opening_balance = 0 where store_id = v_store;
      get diagnostics v_n = row_count; v_total := v_total + v_n;
      if v_n > 0 then v_counts := v_counts || jsonb_build_object('customers_opening', v_n); end if;
      update public.suppliers set opening_balance = 0 where store_id = v_store;
      get diagnostics v_n = row_count; v_total := v_total + v_n;
      if v_n > 0 then v_counts := v_counts || jsonb_build_object('suppliers_opening', v_n); end if;
    elsif p_scope = 'd_banks' then
      if exists (select 1 from public.cash_movements c join public.accounts a on a.id = c.account_id
                 where c.store_id = v_store and a.kind = 'bank')
         or exists (select 1 from public.vouchers c join public.accounts a on a.id = c.account_id
                 where c.store_id = v_store and a.kind = 'bank') then
        raise exception 'فيه حركات أو سندات على البنوك — صفّر «حركات الخزينة» و«السندات» الأول';
      end if;
      delete from public.accounts where store_id = v_store and kind = 'bank';
      get diagnostics v_n = row_count; v_total := v_total + v_n;
      if v_n > 0 then v_counts := v_counts || jsonb_build_object('bank_accounts', v_n); end if;
    else  -- everything
      v_tables := array['sale_payments','sales_docs','sale_items','return_items','returns','sales',
                        'purchase_order_items','purchase_orders','supplier_item_prices','purchase_items','purchases',
                        'stocktake_items','stocktakes','transfer_items','transfers',
                        'item_batches','item_serials','item_prices','item_units','item_barcodes','item_stock',
                        'holds','promotions','items','categories','units',
                        'credit_alerts','customers','suppliers',
                        'cash_movements','vouchers','cheques','asset_depreciations','assets','journal_lines','journal_entries',
                        'recurring_expenses','attendance','payroll_items','payroll_runs','employees',
                        'cost_centers','price_lists','accounts',
                        'doc_attachments','shifts','stock_moves','periods','counters'];
    end if;

    if v_tables is not null then
      foreach v_t in array v_tables loop
        execute format('delete from public.%I where store_id = $1', v_t) using v_store;
        get diagnostics v_n = row_count;
        v_total := v_total + v_n;
        if v_n > 0 then v_counts := v_counts || jsonb_build_object(v_t, v_n); end if;
      end loop;
    end if;

    if p_scope = 'everything' then
      perform public.open_period(v_store);
      delete from public.warehouses where store_id = v_store;
    end if;

  exception when foreign_key_violation or raise_exception or not_null_violation then
    raise exception '%', SQLERRM;
  end;

  -- (٥) السجل
  insert into public.audit_log(store_id, user_id, action, table_name, row_id, after, at)
  values (v_store, public.current_user_id(), 'data_reset', p_scope, v_bk_id,
          jsonb_build_object('scope', p_scope, 'deleted', v_counts, 'rows', v_total, 'backup_id', v_bk_id), now());

  return jsonb_build_object('ok', true, 'scope', p_scope, 'store_id', v_store,
                            'backup_id', v_bk_id, 'rows', v_total, 'deleted', v_counts);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'failed', 'message', SQLERRM);
end $fn$;

revoke execute on function public.api_store_reset(text, text, uuid) from public;
grant execute on function public.api_store_reset(text, text, uuid) to anon, authenticated;
