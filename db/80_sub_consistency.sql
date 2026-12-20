-- 80: توحيد أرقام الاشتراك — كل دفعة تتربط بفترة، والمتبقي الكلي = مجموع متبقي الفترات
update public.subscription_payments p
   set subscription_id = (select x.id from public.store_subscriptions x where x.store_id = p.store_id
                           order by x.start_date desc limit 1)
 where p.subscription_id is null
   and exists (select 1 from public.store_subscriptions x where x.store_id = p.store_id);

create or replace function public.api_store_payment_add(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := nullif(p->>'store_id','')::uuid; v_amount numeric := coalesce((p->>'amount')::numeric,0);
  v_sub uuid := nullif(p->>'subscription_id','')::uuid; v_id uuid;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  if v_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount', 'message', 'اكتب مبلغ أكبر من صفر'); end if;
  if v_sub is null then
    select id into v_sub from public.store_subscriptions where store_id = v_store order by start_date desc limit 1;
  end if;
  insert into public.subscription_payments(store_id, subscription_id, amount, paid_on, note, created_by)
  values (v_store, v_sub, v_amount, coalesce(nullif(p->>'paid_on','')::date, current_date), p->>'note', public.current_user_id())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'subscription_id', v_sub);
end $$;

create or replace function public.api_store_detail(p_store uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_s public.stores; v_cur public.store_subscriptions; v_periods jsonb; v_support jsonb; v_pays jsonb;
  v_price numeric := 0; v_paid numeric := 0; v_rem numeric := 0;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select * into v_s from public.stores where id = p_store and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;

  select * into v_cur from public.store_subscriptions where store_id = p_store
   order by (end_date is null), end_date desc, start_date desc limit 1;

  select coalesce(sum(price),0), coalesce(sum(paid),0), coalesce(sum(price - paid),0)
    into v_price, v_paid, v_rem
    from (select x.price,
                 coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id),0) paid
            from public.store_subscriptions x where x.store_id = p_store) t;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'plan_name', x.plan_name, 'start_date', x.start_date,
      'end_date', x.end_date, 'price', x.price, 'note', x.note,
      'expired', (x.end_date is not null and x.end_date < current_date),
      'paid', coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id),0),
      'remaining', x.price - coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = x.id),0))
      order by x.start_date desc), '[]'::jsonb)
    into v_periods from public.store_subscriptions x where x.store_id = p_store;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'note', p.note,
      'subscription_id', p.subscription_id) order by p.paid_on desc, p.created_at desc), '[]'::jsonb)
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
       'paid', coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = v_cur.id),0),
       'remaining', v_cur.price - coalesce((select sum(p.amount) from public.subscription_payments p where p.subscription_id = v_cur.id),0)) end,
    'periods', v_periods, 'payments', v_pays, 'support', v_support,
    'totals', jsonb_build_object('price', v_price, 'paid', v_paid, 'remaining', v_rem, 'periods', jsonb_array_length(v_periods)));
end $$;
grant execute on function public.api_store_detail(uuid) to authenticated, anon;
grant execute on function public.api_store_payment_add(jsonb) to authenticated, anon;
