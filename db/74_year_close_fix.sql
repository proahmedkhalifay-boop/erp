-- 74: تقفيل السنة يحسب الربح من الدفاتر (إيرادات − مصروفات) مش مبيعات − مشتريات
create or replace function public.api_year_close(p_year integer)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_store uuid := public.current_store();
  v_sales numeric; v_purch numeric; v_exp numeric; v_rev numeric; v_profit numeric; v_je_count int;
begin
  if v_store is null or not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if p_year is null or p_year < 2000 then return jsonb_build_object('ok', false, 'error', 'bad_year'); end if;
  if exists (select 1 from public.periods where store_id = v_store and status = 'closed'
              and name = 'تقفيل سنة ' || p_year) then
    return jsonb_build_object('ok', false, 'error', 'already', 'message', 'السنة مقفولة بالفعل');
  end if;

  -- معلومات إجمالية للعرض
  select coalesce(sum(total),0) into v_sales from public.sales
    where store_id = v_store and status='posted' and extract(year from sale_date) = p_year;
  select coalesce(sum(total),0) into v_purch from public.purchases
    where store_id = v_store and status<>'void' and extract(year from purchase_date) = p_year;

  -- الربح والمصروفات من القيود الفعلية
  select coalesce(sum(case when a.kind='expense' then l.debit - l.credit else 0 end),0),
         coalesce(sum(case when a.kind='revenue' then l.credit - l.debit else 0 end),0)
    into v_exp, v_rev
    from public.journal_entries e
    join public.journal_lines l on l.entry_id = e.id
    join public.coa_accounts a on a.id = l.account_id
   where e.store_id = v_store
     and e.entry_date between make_date(p_year,1,1) and make_date(p_year,12,31)
     and a.kind in ('revenue','expense');
  select count(*) into v_je_count from public.journal_entries e
   where e.store_id = v_store and e.entry_date between make_date(p_year,1,1) and make_date(p_year,12,31);
  v_profit := round(v_rev - v_exp, 2);

  update public.periods set status='closed', closed_at=now(), closed_by=public.current_user_id()
   where store_id = v_store and status='open' and start_date <= make_date(p_year,12,31);
  insert into public.periods(store_id, name, start_date, end_date, status, closed_at, closed_by, opening_note)
  values (v_store, 'تقفيل سنة ' || p_year, make_date(p_year,1,1), make_date(p_year,12,31), 'closed', now(),
          public.current_user_id(),
          'إيرادات ' || v_rev || ' — مصروفات ' || v_exp || ' — ربح ' || v_profit || ' (' || v_je_count || ' قيد)');
  return jsonb_build_object('ok', true, 'year', p_year,
    'sales', v_sales, 'purchases', v_purch,
    'revenue', v_rev, 'expenses', v_exp, 'profit', v_profit, 'entries', v_je_count);
end $$;
