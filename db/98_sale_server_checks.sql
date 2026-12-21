-- 98: تحقق السيرفر من البيع (بعد مراجعة خارجية):
--   (١) رفض الكمية صفر/سالبة أو معامل سالب
--   (٢) منع تعديل السعر تحت المعلن بدون صلاحية أو موافقة مدير بالـPIN (+ احترام no_price_change)
--   (٣) حد الائتمان على السيرفر: البيع الآجل محتاج عميل، ولو السياسة "منع" لازم موافقة مدير
--   (٤) api_set_doc_date: منع تغيير تاريخ مستند لفترة مقفولة
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_post_sale_base' limit 1;
  if d is null then raise notice 'api_post_sale_base not found'; return; end if;
  if d like '%guard98%' then raise notice 'already patched'; return; end if;

  -- (١) الكمية
  d := replace(d, '    v_qty := coalesce((v_it->>''qty'')::numeric, 0);
    v_factor := coalesce((v_it->>''factor'')::numeric, 1);',
    '    v_qty := coalesce((v_it->>''qty'')::numeric, 0);
    v_factor := coalesce((v_it->>''factor'')::numeric, 1);
    -- guard98: كمية/معامل غير صالحين
    if v_qty <= 0 or v_factor <= 0 then
      return jsonb_build_object(''ok'', false, ''error'', ''bad_qty'', ''message'', ''الكمية لازم تكون أكبر من صفر'');
    end if;');

  -- (٢) السعر تحت المعلن
  d := replace(d, '    v_disc := coalesce((v_it->>''discount'')::numeric, 0);
    v_sub := v_sub + round(v_qty * v_price - v_disc, 2);',
    '    v_disc := coalesce((v_it->>''discount'')::numeric, 0);
    -- guard98: السعر أقل من المعلن محتاج صلاحية سعر أو موافقة مدير
    declare
      v_list numeric := coalesce(
        (select pr.price from public.item_prices pr
          where pr.item_id = v_item.id
            and pr.price_list_id = nullif(p->>''price_list_id'', '''')::uuid
            and pr.unit_id is not distinct from nullif(v_it->>''unit_id'', '''')::uuid limit 1),
        (select iu.sale_price from public.item_units iu
          where iu.item_id = v_item.id and iu.unit_id = nullif(v_it->>''unit_id'', '''')::uuid
            and coalesce(iu.sale_price, 0) > 0 limit 1),
        round(coalesce(v_item.sale_price, 0) * v_factor, 2));
    begin
      if v_list > 0 and v_price < v_list - 0.005 then
        if coalesce(v_item.no_price_change, false) then
          return jsonb_build_object(''ok'', false, ''error'', ''price_locked'', ''message'', ''الصنف '' || v_item.name || '' ممنوع تغيير سعره'');
        end if;
        if not (public.can_manage() or public.has_perm(''items.price'') or public.has_perm(''pos.override'')) then
          if v_pin is null or coalesce((public.api_verify_pin(v_pin)->>''ok'')::boolean, false) is not true then
            return jsonb_build_object(''ok'', false, ''error'', ''need_approval'',
              ''message'', ''سعر '' || v_item.name || '' أقل من المعلن ('' || round(v_list, 2) || '') — محتاج موافقة مدير بالـPIN'');
          end if;
        end if;
      end if;
    end;
    v_sub := v_sub + round(v_qty * v_price - v_disc, 2);');

  -- (٣) حد الائتمان + عميل إلزامي للآجل
  d := replace(d, '  -- نقاط الولاء: استبدال',
    '  -- guard98: الآجل محتاج عميل + حد الائتمان على السيرفر
  if v_total > coalesce((p->>''paid'')::numeric, 0) then
    if nullif(p->>''customer_id'', '''') is null then
      return jsonb_build_object(''ok'', false, ''error'', ''credit_needs_customer'', ''message'', ''البيع الآجل محتاج اختيار العميل'');
    end if;
    declare
      v_limit numeric; v_out numeric; v_policy text;
    begin
      select coalesce(c.credit_limit, 0) into v_limit from public.customers c
       where c.id = (p->>''customer_id'')::uuid and c.store_id = v_store;
      select coalesce(sum(s.due), 0) into v_out from public.sales s
       where s.customer_id = (p->>''customer_id'')::uuid and s.store_id = v_store and s.status = ''posted'' and s.due > 0;
      select coalesce(credit_policy, ''warn'') into v_policy from public.store_settings where store_id = v_store;
      if coalesce(v_limit, 0) > 0 and v_out + (v_total - coalesce((p->>''paid'')::numeric, 0)) > v_limit
         and coalesce(v_policy, ''warn'') = ''block'' then
        if v_pin is null or coalesce((public.api_verify_pin(v_pin)->>''ok'')::boolean, false) is not true then
          return jsonb_build_object(''ok'', false, ''error'', ''credit_blocked'',
            ''message'', ''العميل عدّى حد الائتمان ('' || round(v_limit, 2) || '') — محتاج موافقة مدير بالـPIN'');
        end if;
      end if;
    end;
  end if;

  -- نقاط الولاء: استبدال');
  execute d;
end $$;

-- (٤) منع تغيير تاريخ مستند داخل فترة مقفولة
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_set_doc_date' limit 1;
  if d is null then return; end if;
  if d like '%guard98%' then return; end if;
  d := replace(d, '  if p_date > (now() at time zone ''Africa/Cairo'')::date then',
    '  -- guard98: ممنوع تعديل تاريخ مستند داخل فترة مقفولة
  if exists (select 1 from public.periods pe where pe.store_id = v_store and pe.status = ''closed''
              and p_date between pe.start_date and pe.end_date) then
    return jsonb_build_object(''ok'', false, ''error'', ''period_closed'', ''message'', ''الفترة دي مقفولة — مينفعش تعدّل تاريخ مستند فيها'');
  end if;
  if p_date > (now() at time zone ''Africa/Cairo'')::date then');
  execute d;
end $$;
