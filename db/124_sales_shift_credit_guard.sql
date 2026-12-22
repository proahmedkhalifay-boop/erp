-- db/124_sales_shift_credit_guard.sql
-- قرارات أحمد (٢٢ ديسمبر):
-- ١) مفيش بيع من غير وردية مفتوحة لأي مستخدم (كان الكاشير بس).
-- ٢) حد الائتمان: منع افتراضيًا، والمدير يسمح بالـPIN.

alter table public.store_settings alter column credit_policy set default 'pin';
update public.store_settings set credit_policy = 'pin' where credit_policy is null or credit_policy = 'warn';

-- نحول الدالة القديمة ونحط حارس قبلها
do $$
begin
  if exists (select 1 from pg_proc where proname = 'api_post_sale' and pronamespace = 'public'::regnamespace)
     and not exists (select 1 from pg_proc where proname = 'api_post_sale_v1' and pronamespace = 'public'::regnamespace) then
    alter function public.api_post_sale(jsonb) rename to api_post_sale_v1;
  end if;
end $$;

create or replace function public.api_post_sale(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_store uuid := public.current_store();
  v_s public.shifts; v_pin text := nullif(p->>'approval_pin',''); v_approver uuid;
  v_sub numeric; v_disc numeric; v_add numeric; v_total numeric; v_paid numeric; v_due numeric;
  v_policy text; v_cust uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;

  -- ١) الوردية إلزامية لكل المستخدمين
  select * into v_s from public.shifts
   where id = nullif(p->>'shift_id','')::uuid and store_id = v_store and user_id = public.current_user_id();
  if not found then
    select * into v_s from public.shifts
     where store_id = v_store and user_id = public.current_user_id() and status = 'open'
     order by opened_at desc limit 1;
  end if;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_shift', 'message', 'افتح وردية الأول (مبلغ افتتاحي) قبل البيع');
  end if;
  if nullif(p->>'shift_id','') is null then p := p || jsonb_build_object('shift_id', v_s.id); end if;

  -- ٢) حد الائتمان قبل أي كتابة
  v_cust := nullif(p->>'customer_id','')::uuid;
  v_sub := coalesce((select sum(coalesce((it->>'total')::numeric, 0)) from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) it), 0);
  v_disc := public.inv_calc(v_sub, coalesce(p->>'discount_type','amount'), coalesce((p->>'discount_value')::numeric, coalesce((p->>'discount')::numeric, 0)));
  v_add := public.inv_calc(v_sub, coalesce(p->>'addition_type','amount'), coalesce((p->>'addition_value')::numeric, 0));
  v_total := round(v_sub - v_disc + v_add + coalesce((p->>'tax')::numeric, 0), 2);
  if jsonb_array_length(coalesce(p->'payments','[]'::jsonb)) > 0 then
    v_paid := coalesce((select sum(coalesce((x->>'amount')::numeric, 0)) from jsonb_array_elements(p->'payments') x
                         where coalesce(x->>'method','') <> 'credit'), 0);
  elsif p ? 'paid' then
    v_paid := coalesce((p->>'paid')::numeric, 0);
  else
    v_paid := case when coalesce(p->>'payment_method','cash') = 'credit' then 0 else v_total end;
  end if;
  v_due := round(greatest(v_total - least(greatest(v_paid, 0), v_total), 0), 2);

  if v_cust is not null and v_due > 0 then
    select coalesce(credit_policy, 'pin') into v_policy from public.store_settings where store_id = v_store;
    v_policy := coalesce(v_policy, 'pin');
    if v_policy = 'block' then
      return jsonb_build_object('ok', false, 'error', 'credit_blocked',
        'message', 'البيع الآجل موقوف على العميل ده — المحل مظبوط على منع تجاوز حد الائتمان');
    elsif v_policy = 'pin' then
      if v_pin is null then
        return jsonb_build_object('ok', false, 'error', 'need_approval',
          'message', 'العميل عدّى حد الائتمان — محتاج موافقة مدير (PIN)');
      end if;
      v_approver := (public.api_verify_pin(v_pin)->>'user_id')::uuid;
      if v_approver is null then
        return jsonb_build_object('ok', false, 'error', 'need_approval', 'message', 'الـPIN غلط أو المستخدم مش معاه صلاحية الموافقة');
      end if;
    end if;
  end if;

  return public.api_post_sale_v1(p);
end $function$;

grant execute on function public.api_post_sale(jsonb) to anon, authenticated;
