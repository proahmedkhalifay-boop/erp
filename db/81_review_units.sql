-- 81: دفعات محتاجة مراجعة (مش بتتحسب على فترة) + فحص تكرار بالـ type + وحدات الوزن
alter table public.subscription_payments add column if not exists needs_review boolean not null default false;

create or replace function public.api_store_payment_add(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := nullif(p->>'store_id','')::uuid; v_amount numeric := coalesce((p->>'amount')::numeric,0);
  v_sub uuid := nullif(p->>'subscription_id','')::uuid; v_id uuid;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  if v_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount', 'message', 'اكتب مبلغ أكبر من صفر'); end if;
  insert into public.subscription_payments(store_id, subscription_id, amount, paid_on, note, created_by, needs_review)
  values (v_store, v_sub, v_amount, coalesce(nullif(p->>'paid_on','')::date, current_date), p->>'note',
          public.current_user_id(), v_sub is null)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'needs_review', v_sub is null);
end $$;

-- ربط دفعة معلّقة بفترة (بيد المالك)
create or replace function public.api_store_payment_link(p_payment uuid, p_subscription uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select store_id into v_store from public.subscription_payments where id = p_payment;
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not exists (select 1 from public.store_subscriptions where id = p_subscription and store_id = v_store) then
    return jsonb_build_object('ok', false, 'error', 'bad_period', 'message', 'الفترة مش تابعة للمحل');
  end if;
  update public.subscription_payments set subscription_id = p_subscription, needs_review = false where id = p_payment;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_store_detail(p_store uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_s public.stores; v_cur public.store_subscriptions; v_periods jsonb; v_support jsonb; v_pays jsonb;
  v_price numeric := 0; v_paid numeric := 0; v_rem numeric := 0; v_review numeric := 0; v_review_n int := 0;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select * into v_s from public.stores where id = p_store and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;

  select * into v_cur from public.store_subscriptions where store_id = p_store
   order by (end_date is null), end_date desc, start_date desc limit 1;

  select coalesce(sum(price),0), coalesce(sum(paid),0), coalesce(sum(price - paid),0)
    into v_price, v_paid, v_rem
    from (select x.price,
                 coalesce((select sum(p.amount) from public.subscription_payments p
                            where p.subscription_id = x.id and not p.needs_review),0) paid
            from public.store_subscriptions x where x.store_id = p_store) t;

  select coalesce(sum(amount),0), count(*) into v_review, v_review_n
    from public.subscription_payments where store_id = p_store and needs_review;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'plan_name', x.plan_name, 'start_date', x.start_date,
      'end_date', x.end_date, 'price', x.price, 'note', x.note,
      'expired', (x.end_date is not null and x.end_date < current_date),
      'paid', coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id and not p.needs_review),0),
      'remaining', x.price - coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id and not p.needs_review),0))
      order by x.start_date desc), '[]'::jsonb)
    into v_periods from public.store_subscriptions x where x.store_id = p_store;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'note', p.note,
      'subscription_id', p.subscription_id, 'needs_review', p.needs_review) order by p.paid_on desc, p.created_at desc), '[]'::jsonb)
    into v_pays from public.subscription_payments p where p.store_id = p_store;

  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'log_date', l.log_date, 'kind', l.kind, 'amount', l.amount,
      'note', l.note, 'subscription_id', l.subscription_id) order by l.log_date desc, l.created_at desc), '[]'::jsonb)
    into v_support from public.support_log l where l.store_id = p_store;

  return jsonb_build_object('ok', true,
    'store', jsonb_build_object('id', v_s.id, 'code', v_s.code, 'name', v_s.name, 'owner_name', v_s.owner_name,
       'owner_phone', coalesce(v_s.owner_phone, v_s.phone), 'owner_email', v_s.owner_email,
       'status', v_s.status, 'plan_name', coalesce(v_s.plan_name, v_cur.plan_name),
       'support_notes', v_s.support_notes, 'support_status', v_s.support_status),
    'current', case when v_cur.id is null then null else jsonb_build_object(
       'id', v_cur.id, 'plan_name', v_cur.plan_name, 'start_date', v_cur.start_date, 'end_date', v_cur.end_date,
       'price', v_cur.price, 'days_left', (v_cur.end_date - current_date),
       'paid', coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = v_cur.id and not p.needs_review),0),
       'remaining', v_cur.price - coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = v_cur.id and not p.needs_review),0)) end,
    'periods', v_periods, 'payments', v_pays, 'support', v_support,
    'review', jsonb_build_object('count', v_review_n, 'total', v_review),
    'totals', jsonb_build_object('price', v_price, 'paid', v_paid, 'remaining', v_rem, 'periods', jsonb_array_length(v_periods)));
end $$;

-- فحص التكرار بقى بالنوع + المعرّف
create or replace function public.api_ledger_backfill(p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_store uuid := public.current_store(); v_done int := 0; v_skip int := 0; v_err int := 0;
  s record; p record; r record; vc record; v_lines jsonb; v_cost numeric; v_cash text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;

  for s in select * from sales where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source = 'sale' and j.source_id = sales.id) loop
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

  for p in select * from purchases where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source = 'purchase' and j.source_id = purchases.id) loop
    begin
      v_lines := '[]'::jsonb;
      if coalesce(p.total,0) > 0 then v_lines := v_lines || jsonb_build_object('account','inventory','debit',p.total,'memo','مخزون مشتريات'); end if;
      if coalesce(p.paid,0) > 0 then v_lines := v_lines || jsonb_build_object('account','cash','credit',p.paid,'memo','دفع مشتريات'); end if;
      if coalesce(p.due,0) > 0 then v_lines := v_lines || jsonb_build_object('account','ap','credit',p.due,'memo','آجل مشتريات'); end if;
      if p_apply then perform public.ledger_post(v_store, p.purchase_date::date, 'purchase', p.id, 'فاتورة شراء ' || coalesce(p.invoice_no,''), v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  for r in select * from returns where store_id = v_store and status = 'posted'
      and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source like 'return%' and j.source_id = returns.id) loop
    begin
      v_lines := '[]'::jsonb;
      select coalesce(sum(unit_cost*base_qty),0) into v_cost from return_items where return_id = r.id;
      if r.kind = 'sale' then
        if coalesce(r.total,0) > 0 then
          v_lines := v_lines || jsonb_build_object('account','sales_returns','debit',r.total,'memo','مرتجع مبيعات');
          v_lines := v_lines || jsonb_build_object('account','cash','credit',r.total,'memo','رد مرتجع');
        end if;
        if v_cost > 0 then
          v_lines := v_lines || jsonb_build_object('account','inventory','debit',v_cost,'memo','رجوع مخزون');
          v_lines := v_lines || jsonb_build_object('account','cogs','credit',v_cost,'memo','عكس تكلفة');
        end if;
      else
        if coalesce(r.total,0) > 0 then
          v_lines := v_lines || jsonb_build_object('account','ap','debit',r.total,'memo','مرتجع مشتريات');
          v_lines := v_lines || jsonb_build_object('account','cash','credit',r.total,'memo','تحصيل من مورد');
        end if;
        if v_cost > 0 then
          v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_cost,'memo','صرف مخزون مرتجع');
          v_lines := v_lines || jsonb_build_object('account','purchase_returns','debit',v_cost,'memo','مرتجع مشتريات');
        end if;
      end if;
      if p_apply then perform public.ledger_post(v_store, r.return_date::date, case when r.kind='sale' then 'return_sale' else 'return_purchase' end, r.id, 'مرتجع', v_lines); end if;
      v_done := v_done + 1;
    exception when others then v_err := v_err + 1;
    end;
  end loop;

  return jsonb_build_object('ok', true, 'applied', coalesce(p_apply,false), 'documents', v_done, 'errors', v_err);
end $$;

-- وحدات الوزن القياسية لكل المحلات
do $$
declare s record;
begin
  for s in select id from public.stores where deleted_at is null loop
    insert into public.units(store_id, name, symbol)
    select s.id, v.n, v.sy from (values ('جرام','جم'), ('طن','طن'), ('ملليلتر','مل')) as v(n, sy)
     where not exists (select 1 from public.units u where u.store_id = s.id and u.name = v.n and u.deleted_at is null);
  end loop;
end $$;

grant execute on function public.api_store_payment_link(uuid, uuid) to authenticated, anon;
grant execute on function public.api_store_detail(uuid) to authenticated, anon;
grant execute on function public.api_store_payment_add(jsonb) to authenticated, anon;
grant execute on function public.api_ledger_backfill(boolean) to authenticated, anon;
