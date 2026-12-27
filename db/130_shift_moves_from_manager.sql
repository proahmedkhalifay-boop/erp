-- db/130_shift_moves_from_manager.sql
-- (١) حركة كاش من المدير/المحاسب أثناء وردية الكاشير كانت بتتسجل بـshift_id فاضي
--     فالتقفيل يطلع عجز/زيادة وهمية على الكاشير.
--     الحل: التريجر بيربط الحركة بالوردية المفتوحة في المحل لو صاحبها مش فاتح وردية،
--     والملخص والتقفيل بيعدّوا كمان الحركات اللي من غير وردية جوه وقت الوردية (للبيانات القديمة).
-- (٢) شيل نسخة api_shift_close القديمة (٣ باراميتر) عشان PGRST203 ambiguous.

create or replace function public.cash_move_shift_stamp()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare v_open int;
begin
  if new.shift_id is null then
    -- (أ) وردية صاحب الحركة
    if new.user_id is not null then
      select sh.id into new.shift_id from public.shifts sh
       where sh.store_id = new.store_id and sh.user_id = new.user_id and sh.status = 'open'
       order by sh.opened_at desc limit 1;
    end if;
    -- (ب) مفيش وردية لصاحبه → الوردية المفتوحة الوحيدة في المحل (مدير/محاسب بيسجل حركة)
    if new.shift_id is null then
      select count(*) into v_open from public.shifts where store_id = new.store_id and status = 'open';
      if v_open = 1 then
        select sh.id into new.shift_id from public.shifts sh
         where sh.store_id = new.store_id and sh.status = 'open' limit 1;
      end if;
    end if;
  end if;
  return new;
end $function$;

drop trigger if exists trg_cash_move_shift on public.cash_movements;
create trigger trg_cash_move_shift before insert on public.cash_movements
for each row execute function public.cash_move_shift_stamp();

-- ربط الحركات القديمة اللي من غير وردية بالوردية اللي كانت مفتوحة وقتها (لو فيه وردية واحدة تغطيها)
update public.cash_movements m set shift_id = s.id
  from public.shifts s
 where m.shift_id is null and m.store_id = s.store_id
   and m.created_at >= s.opened_at and (s.closed_at is null or m.created_at <= s.closed_at)
   and (select count(*) from public.shifts s2
         where s2.store_id = m.store_id and s2.status = 'open'
           and m.created_at >= s2.opened_at and (s2.closed_at is null or m.created_at <= s2.closed_at)) = 1;

drop function if exists public.api_shift_close(uuid, numeric, text);

CREATE OR REPLACE FUNCTION public.api_shift_summary(p_shift_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_store uuid := public.current_store(); s public.shifts;
  v_sales numeric := 0; v_returns numeric := 0; v_drawer_in numeric := 0; v_drawer_out numeric := 0;
  v_safe_in numeric := 0; v_safe_out numeric := 0;
  v_count int := 0; v_credit numeric := 0; v_role text; v_exp numeric := 0; v_exp_n int := 0;
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select role into v_role from public.app_users where id = public.current_user_id();
  if v_role = 'cashier' and s.user_id <> public.current_user_id() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'الملخص ده لوردية كاشير تاني');
  end if;
  select coalesce(sum(total),0), count(*) into v_sales, v_count
    from public.sales where shift_id = s.id and status = 'posted';
  select coalesce(sum(total),0) into v_returns from public.returns
    where store_id = v_store and kind = 'sale' and status <> 'void'
      and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at);
  select coalesce(sum(total),0) into v_credit from public.sales
    where shift_id = s.id and status = 'posted' and due > 0;
  -- نفس منطق التقفيل: حركات الوردية + الحركات اللي من غير وردية جوه وقتها
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_drawer_in, v_drawer_out
    from public.cash_movements
   where store_id = v_store and account = 'cash'
     and (shift_id = s.id
          or (shift_id is null and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at)));
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_safe_in, v_safe_out
    from public.cash_movements
   where store_id = v_store and account = 'safe'
     and (shift_id = s.id
          or (shift_id is null and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at)));
  select coalesce(sum(amount),0), count(*) into v_exp, v_exp_n
    from public.expenses where shift_id = s.id;
  return jsonb_build_object('ok', true,
    'shift', to_jsonb(s),
    'sales_total', v_sales, 'sales_count', v_count, 'returns_total', v_returns,
    'credit_total', v_credit,
    'cash_in', v_drawer_in, 'cash_out', v_drawer_out,
    'safe_in', v_safe_in, 'safe_out', v_safe_out,
    'expenses_total', v_exp, 'expenses_count', v_exp_n,
    'expected_drawer', round(v_drawer_in - v_drawer_out, 2),
    'expected_safe', round(v_safe_in - v_safe_out, 2),
    'expected_cash', round(v_drawer_in - v_drawer_out, 2));
end $function$;

CREATE OR REPLACE FUNCTION public.api_shift_close(p_shift_id uuid, p_counted_cash numeric, p_notes text DEFAULT NULL::text, p_counted_safe numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_store uuid := public.current_store(); s public.shifts;
  v_din numeric := 0; v_dout numeric := 0; v_sin numeric := 0; v_sout numeric := 0;
  v_exp_drawer numeric; v_exp_safe numeric; v_period uuid;
  v_counted_drawer numeric := coalesce(p_counted_cash, 0);
  v_counted_safe numeric := coalesce(p_counted_safe, 0);
begin
  select * into s from public.shifts where id = p_shift_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if s.status <> 'open' then return jsonb_build_object('ok', false, 'error', 'closed', 'message', 'الوردية مقفولة بالفعل'); end if;
  if not (s.user_id = public.current_user_id() or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  -- حركات الخزينة على الوردية دي + أي حركة اتعملت من غير وردية (مدير/محاسب) جوه وقت الوردية
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_din, v_dout
    from public.cash_movements
   where store_id = v_store and account = 'cash'
     and (shift_id = s.id
          or (shift_id is null and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at)));
  select coalesce(sum(case when kind='in' then amount else 0 end),0),
         coalesce(sum(case when kind='out' then amount else 0 end),0)
    into v_sin, v_sout
    from public.cash_movements
   where store_id = v_store and account = 'safe'
     and (shift_id = s.id
          or (shift_id is null and created_at >= s.opened_at and (s.closed_at is null or created_at <= s.closed_at)));
  v_exp_drawer := round(v_din - v_dout, 2);
  v_exp_safe := round(v_sin - v_sout, 2);

  update public.shifts set status='closed', closed_at=now(),
    expected_cash = v_exp_drawer, counted_cash = v_counted_drawer,
    difference = round(v_counted_drawer - v_exp_drawer, 2),
    expected_drawer = v_exp_drawer, expected_safe = v_exp_safe,
    counted_drawer = v_counted_drawer, counted_safe = v_counted_safe,
    diff_drawer = round(v_counted_drawer - v_exp_drawer, 2),
    diff_safe = round(v_counted_safe - v_exp_safe, 2),
    notes=p_notes, closed_by=public.current_user_id()
   where id = s.id;

  if coalesce(s.opening_float,0) > 0 then
    v_period := s.period_id;
    insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, shift_id)
    values (v_store, 'cash', 'out', s.opening_float, 'shifts', s.id, v_period, public.current_user_id(), 'إرجاع عهدة افتتاحية', s.id);
    perform public.ledger_post(v_store, (now() at time zone 'Africa/Cairo')::date, 'shift_float', s.id, 'إرجاع عهدة الوردية',
      jsonb_build_array(
        jsonb_build_object('account','cashier_float','debit', s.opening_float, 'memo','إرجاع عهدة الكاشير'),
        jsonb_build_object('account','cash','credit', s.opening_float, 'memo','إرجاع عهدة افتتاحية')
      ), v_period);
  end if;

  select * into s from public.shifts where id = p_shift_id;
  return jsonb_build_object('ok', true, 'shift', to_jsonb(s),
    'expected_drawer', v_exp_drawer, 'expected_safe', v_exp_safe,
    'counted_drawer', v_counted_drawer, 'counted_safe', v_counted_safe,
    'diff_drawer', round(v_counted_drawer - v_exp_drawer, 2),
    'diff_safe', round(v_counted_safe - v_exp_safe, 2),
    'expected_cash', v_exp_drawer, 'counted_cash', v_counted_drawer,
    'difference', round(v_counted_drawer - v_exp_drawer, 2));
end $function$;
