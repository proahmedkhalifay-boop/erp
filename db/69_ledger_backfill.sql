-- 69: أداة ترحيل قيود المستندات القديمة اللي مالهاش قيود (تشغيل جاف ثم تنفيذ)
create or replace function public.api_ledger_missing(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := coalesce(p_store, public.current_store()); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_build_object(
    'sales', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'no', s.invoice_no, 'date', s.sale_date::date, 'total', s.total) order by s.sale_date)
        from sales s where s.store_id = v_store and s.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = s.id)), '[]'::jsonb),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'no', p.invoice_no, 'date', p.purchase_date::date, 'total', p.total) order by p.purchase_date)
        from purchases p where p.store_id = v_store and p.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = p.id)), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'date', r.return_date::date, 'total', r.total) order by r.return_date)
        from returns r where r.store_id = v_store and coalesce(r.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = r.id)), '[]'::jsonb),
    'vouchers', coalesce((select jsonb_agg(jsonb_build_object('id', vc.id, 'no', vc.voucher_no, 'kind', vc.kind, 'date', vc.voucher_date::date, 'total', vc.amount) order by vc.voucher_date)
        from vouchers vc where vc.store_id = v_store and coalesce(vc.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = vc.id)), '[]'::jsonb)
  ) into v;
  return jsonb_build_object('ok', true, 'missing', v);
end $$;

create or replace function public.api_ledger_backfill(p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_store uuid := public.current_store(); v_done int := 0; v_skip int := 0; v_err int := 0;
  s record; p record; r record; vc record; v_lines jsonb; v_cost numeric; v_cash text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;

  -- فواتير البيع
  for s in select * from sales where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = sales.id) loop
    begin
      select coalesce(sum(cost_price*base_qty),0) into v_cost from sale_items where sale_id = s.id;
      v_lines := '[]'::jsonb;
      if coalesce(s.paid,0) > 0 then v_lines := v_lines || jsonb_build_object('account', case when s.payment_method='card' then 'bank' else 'cash' end, 'debit', s.paid, 'memo','تحصيل فاتورة'); end if;
      if coalesce(s.due,0) > 0 then v_lines := v_lines || jsonb_build_object('account','ar','debit',s.due,'memo','آجل فاتورة'); end if;
      if coalesce(s.discount,0) > 0 then v_lines := v_lines || jsonb_build_object('account','sales_discount','debit',s.discount,'memo','خصم مسموح به'); end if;
      if coalesce(s.addition,0) > 0 then v_lines := v_lines || jsonb_build_object('account','other_income','credit',s.addition,'memo','زيادة على الفاتورة'); end if;
      if v_cost > 0 then
        v_lines := v_lines || jsonb_build_object('account','cogs','debit',v_cost,'memo','تكلفة المبيعات');
        v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_cost,'memo','صرف مخزون');
      end if;
      if coalesce(s.subtotal,0) > 0 then v_lines := v_lines || jsonb_build_object('account','sales','credit',s.subtotal,'memo','مبيعات'); end if;
      if p_apply then perform public.ledger_post(v_store, s.sale_date::date, 'sale', s.id, 'فاتورة بيع ' || coalesce(s.invoice_no,''), v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  -- فواتير الشراء
  for p in select * from purchases where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = purchases.id) loop
    begin
      v_lines := '[]'::jsonb;
      if coalesce(p.total,0) > 0 then v_lines := v_lines || jsonb_build_object('account','inventory','debit',p.total,'memo','مخزون مشتريات'); end if;
      if coalesce(p.paid,0) > 0 then v_lines := v_lines || jsonb_build_object('account', case when p.status='posted' then 'cash' else 'cash' end, 'credit', p.paid, 'memo','دفع مشتريات'); end if;
      if coalesce(p.due,0) > 0 then v_lines := v_lines || jsonb_build_object('account','ap','credit',p.due,'memo','آجل مشتريات'); end if;
      if p_apply then perform public.ledger_post(v_store, p.purchase_date::date, 'purchase', p.id, 'فاتورة شراء ' || coalesce(p.invoice_no,''), v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  -- المرتجعات
  for r in select * from returns where store_id = v_store and coalesce(status,'posted') = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = returns.id) loop
    begin
      v_lines := '[]'::jsonb;
      if r.kind = 'sale' then
        v_lines := v_lines || jsonb_build_object('account','sales_returns','debit',r.total,'memo','مرتجع مبيعات');
        v_lines := v_lines || jsonb_build_object('account','cash','credit',r.total,'memo','رد نقدي');
      else
        v_lines := v_lines || jsonb_build_object('account','cash','debit',r.total,'memo','استرداد من مورد');
        v_lines := v_lines || jsonb_build_object('account','inventory','credit',r.total,'memo','خروج مخزون مرتجع');
      end if;
      if p_apply then perform public.ledger_post(v_store, r.return_date::date, 'return_'||r.kind, r.id, 'مرتجع ' || r.kind, v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  -- السندات
  for vc in select * from vouchers where store_id = v_store and coalesce(status,'posted') = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = vouchers.id) loop
    begin
      v_lines := '[]'::jsonb;
      select coalesce((select case when a.kind = 'bank' then 'bank' else 'cash' end from accounts a where a.id = vc.account_id), 'cash') into v_cash;
      if vc.kind = 'receipt' then
        v_lines := v_lines || jsonb_build_object('account', v_cash, 'debit', vc.amount, 'memo','قبض');
        v_lines := v_lines || jsonb_build_object('account', case when vc.party_type='supplier' then 'ap' when vc.party_type='customer' then 'ar' else 'other_income' end, 'credit', vc.amount, 'memo','قبض');
      else
        v_lines := v_lines || jsonb_build_object('account', case when vc.party_type='supplier' then 'ap' when vc.party_type='customer' then 'ar' else 'other_expense' end, 'debit', vc.amount, 'memo','صرف');
        v_lines := v_lines || jsonb_build_object('account', v_cash, 'credit', vc.amount, 'memo','صرف');
      end if;
      if p_apply then perform public.ledger_post(v_store, vc.voucher_date::date, 'voucher', vc.id, 'سند ' || coalesce(vc.voucher_no,''), v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  return jsonb_build_object('ok', true, 'applied', p_apply, 'processed', v_done, 'errors', v_err);
end $$;

grant execute on function public.api_ledger_missing(uuid) to authenticated, anon;
grant execute on function public.api_ledger_backfill(boolean) to authenticated, anon;
