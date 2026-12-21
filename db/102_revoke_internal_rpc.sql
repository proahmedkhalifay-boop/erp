-- 102: الدوال الداخلية كانت مكشوفة للمتصفح
-- أي حد عنده anon key (وهو مكتوب في الواجهة) كان يقدر ينادي:
--   ledger_post     → يكتب قيد محاسبي مزيف في أي محل (اتجرب فعلاً: قيد ٩٩٩٩ اتسجل من غير تسجيل دخول)
--   recalc_item_stock / consume_batches_fefo / next_number → يلعب في مخزون وأرقام مستندات أي محل
-- الحل: سحب صلاحية التنفيذ من anon و authenticated و public للدوال الداخلية.
-- الدوال اللي بتتنادى من سياسات RLS أو الـviews بتفضل زي ما هي (current_store, has_perm, ...)
do $$
declare
  f text;
  names text[] := array[
    'ledger_post(uuid,date,text,uuid,text,jsonb,uuid)',
    'recalc_item_stock(uuid)',
    'consume_batches_fefo(uuid,uuid,numeric)',
    'next_number(uuid,text)',
    'next_party_code(uuid,text)',
    'ledger_seed_chart(uuid)',
    'open_period(uuid)',
    'item_price_for(uuid,uuid,uuid)',
    'promo_discount_for(uuid,uuid,numeric,numeric)',
    'employee_advance_balance(uuid,uuid)',
    'hr_cfg(uuid)',
    'auth_fail(text,uuid,text)',
    'auth_throttle(text,integer,integer)',
    'audit_row()',
    'items_price_guard()',
    'sale_item_price_guard()',
    'party_code_fill()',
    'trg_return_serials()',
    'rls_auto_enable()'
  ];
begin
  foreach f in array names loop
    begin
      execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    exception when undefined_function then
      raise notice 'skip % (مش موجودة)', f;
    end;
  end loop;
end $$;

-- api_display_get كانت بترجع شاشة أي محل لأي حد من غير تسجيل دخول
create or replace function public.api_display_get(p_store uuid)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
begin
  if p_store is null then return jsonb_build_object('ok', false); end if;
  if not (public.is_super() or p_store = public.current_store()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return coalesce(
    (select jsonb_build_object('ok', true, 'payload', d.payload, 'updated_at', d.updated_at)
       from public.display_state d where d.store_id = p_store limit 1),
    jsonb_build_object('ok', false));
end $fn$;

-- api_next_store_code كانت بتفضي عدد المحلات لأي حد — للأدمن بس
create or replace function public.api_next_store_code()
returns text language plpgsql security definer set search_path to 'public'
as $fn$
declare v_max int;
begin
  if not public.is_super() then return null; end if;
  select coalesce(max((regexp_replace(code,'[^0-9]','','g'))::int), 0) into v_max
    from public.stores where code ~* '^SM[0-9]+$';
  return 'SM' || lpad((v_max + 1)::text, 3, '0');
end $fn$;
