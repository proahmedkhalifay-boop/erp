-- 100: موافقة المدير بالـPIN على تغيير سعر البيع كانت مستحيلة — التريجر بيرفض قبل ما الدالة توصل
-- الحل: الدالة بتعلّم العملية (set_config محلي للترانزاكشن) والتريجر بيقبل لو الموافقة موجودة
do $$
declare d text;
begin
  -- (١) الدالة: بعد التحقق من الـPIN نعلّم الترانزاكشن
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_post_sale_base' limit 1;
  if d is not null and d not like '%erp.price_approved%' then
    d := replace(d,
      'if v_pin is null or coalesce((public.api_verify_pin(v_pin)->>''ok'')::boolean, false) is not true then
            return jsonb_build_object(''ok'', false, ''error'', ''need_approval'',
              ''message'', ''سعر '' || v_item.name || '' أقل من المعلن ('' || round(v_list, 2) || '') — محتاج موافقة مدير بالـPIN'');
          end if;',
      'if v_pin is null or coalesce((public.api_verify_pin(v_pin)->>''ok'')::boolean, false) is not true then
            return jsonb_build_object(''ok'', false, ''error'', ''need_approval'',
              ''message'', ''سعر '' || v_item.name || '' أقل من المعلن ('' || round(v_list, 2) || '') — محتاج موافقة مدير بالـPIN'');
          end if;
          perform set_config(''erp.price_approved'', ''1'', true);');
    execute d;
  end if;

  -- (٢) التريجر: يقبل لو فيه موافقة معلّمة في نفس الترانزاكشن
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'sale_item_price_guard' limit 1;
  if d is not null and d not like '%erp.price_approved%' then
    d := replace(d,
      '    if not v_perm then
      raise exception ''تعديل سعر البيع مش مسموح للمستخدم ده (سعر الصنف %)'', v_saved;
    end if;',
      '    if not v_perm and coalesce(current_setting(''erp.price_approved'', true), '''') <> ''1'' then
      raise exception ''تعديل سعر البيع مش مسموح للمستخدم ده (سعر الصنف %)'', v_saved;
    end if;');
    execute d;
  end if;
end $$;
