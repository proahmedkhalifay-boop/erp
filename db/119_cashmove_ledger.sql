-- 119: كل حركة خزينة يدوية (سند/مصروف) بتتسجل بقيد + تصحيح حركات البيع القديمة لتساوي المدفوع
create or replace function public.api_cash_move(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid;
        v_acct text := coalesce(p->>'account','cash');
        v_kind text := coalesce(p->>'kind','out');
        v_amt numeric := coalesce((p->>'amount')::numeric,0);
        v_note text := coalesce(nullif(p->>'note',''), 'حركة خزينة');
        v_period uuid; v_je uuid;
begin
  if v_store is null or not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if v_amt <= 0 then return jsonb_build_object('ok', false, 'error', 'amount', 'message', 'المبلغ لازم يكون أكبر من صفر'); end if;
  v_period := public.open_period(v_store);
  insert into public.cash_movements(store_id, account, kind, amount, period_id, user_id, note)
  values (v_store, v_acct, v_kind, v_amt, v_period, public.current_user_id(), v_note)
  returning id into v_id;

  if v_kind = 'in' then
    v_je := public.ledger_post(v_store, (now() at time zone 'Africa/Cairo')::date, 'cash_move', v_id, v_note,
      jsonb_build_array(
        jsonb_build_object('account', v_acct, 'debit', v_amt, 'memo', v_note),
        jsonb_build_object('account','other_income','credit', v_amt, 'memo', 'إيراد متنوع')
      ), v_period);
  else
    v_je := public.ledger_post(v_store, (now() at time zone 'Africa/Cairo')::date, 'cash_move', v_id, v_note,
      jsonb_build_array(
        jsonb_build_object('account','expense_default','debit', v_amt, 'memo', v_note),
        jsonb_build_object('account', v_acct, 'credit', v_amt, 'memo', 'دفع من الخزينة')
      ), v_period);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'journal_id', v_je);
end $$;
grant execute on function public.api_cash_move(jsonb) to authenticated;

-- تصحيح حركات الخزينة القديمة للبيع: الحركة = المدفوع الفعلي
update public.cash_movements m
   set amount = s.paid
  from public.sales s
 where m.ref_table = 'sales' and m.ref_id = s.id and m.account = 'cash'
   and s.status = 'posted' and s.paid > 0 and m.amount <> s.paid;

delete from public.cash_movements m
 using public.sales s
 where m.ref_table = 'sales' and m.ref_id = s.id and m.account = 'cash' and coalesce(s.paid,0) = 0;

-- قيود للحركات اليدوية القديمة اللي ملهاش قيد
do $$
declare r record;
begin
  for r in
    select m.id, m.store_id, m.account, m.kind, m.amount, m.note, m.period_id, m.created_at
      from public.cash_movements m
     where m.ref_table is null and m.kind in ('in','out')
       and not exists (select 1 from public.journal_entries j where j.source = 'cash_move' and j.source_id = m.id)
  loop
    if r.kind = 'in' then
      perform public.ledger_post(r.store_id, r.created_at::date, 'cash_move', r.id, coalesce(r.note,'حركة خزينة'),
        jsonb_build_array(
          jsonb_build_object('account', r.account, 'debit', r.amount, 'memo', coalesce(r.note,'حركة خزينة')),
          jsonb_build_object('account','other_income','credit', r.amount, 'memo', 'إيراد متنوع')
        ), r.period_id);
    else
      perform public.ledger_post(r.store_id, r.created_at::date, 'cash_move', r.id, coalesce(r.note,'حركة خزينة'),
        jsonb_build_array(
          jsonb_build_object('account','expense_default','debit', r.amount, 'memo', coalesce(r.note,'حركة خزينة')),
          jsonb_build_object('account', r.account, 'credit', r.amount, 'memo', 'دفع من الخزينة')
        ), r.period_id);
    end if;
  end loop;
end $$;
