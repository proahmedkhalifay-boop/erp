-- 108: تعديل الفاتورة (api_doc_update) بقى يفهم «الإضافة» زي «الخصم»
--  كان بياخد discount بس، فأي إضافة على فاتورة محفوظة كانت تتمسح عند أول تعديل.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname='public' and p.proname='api_doc_update' limit 1;
  if d is null then raise exception 'api_doc_update مش موجودة'; end if;
  if d like '%v_add%' then raise notice 'already patched'; return; end if;

  d := replace(d, 'v_sub numeric := 0; v_total numeric; v_paid numeric; v_due numeric; v_disc numeric;',
                  'v_sub numeric := 0; v_total numeric; v_paid numeric; v_due numeric; v_disc numeric; v_add numeric := 0;');

  -- البيع
  d := replace(d, '    v_disc := coalesce((p->>''discount'')::numeric, v_sale.discount, 0);
    select coalesce(sum(total),0) into v_sub from public.sale_items where sale_id = p_id;
    v_total := round(v_sub - v_disc, 2);',
$NEW$    v_disc := coalesce((p->>'discount')::numeric, v_sale.discount, 0);
    v_add := coalesce((p->>'addition_value')::numeric, v_sale.addition, 0);
    select coalesce(sum(total),0) into v_sub from public.sale_items where sale_id = p_id;
    v_total := round(v_sub - v_disc + v_add, 2);$NEW$);
  d := replace(d, '    update public.sales set subtotal = v_sub, discount = v_disc, total = v_total, paid = v_paid, due = v_due, updated_at = now() where id = p_id;',
    '    update public.sales set subtotal = v_sub, discount = v_disc, addition = v_add, total = v_total, paid = v_paid, due = v_due, updated_at = now() where id = p_id;');

  -- الشراء
  d := replace(d, '    v_disc := coalesce((p->>''discount'')::numeric, v_pur.discount, 0);',
                  '    v_disc := coalesce((p->>''discount'')::numeric, v_pur.discount, 0);
    v_add := coalesce((p->>''addition_value'')::numeric, v_pur.addition, 0);');
  d := replace(d, '    v_total := round(v_sub - v_disc + coalesce(v_pur.addition,0), 2);',
                  '    v_total := round(v_sub - v_disc + v_add, 2);');
  d := replace(d, '    v_total := round(v_sub - v_disc, 2);
    v_paid := coalesce((p->>''paid'')::numeric, v_pur.paid, v_total);',
                  '    v_total := round(v_sub - v_disc + v_add, 2);
    v_paid := coalesce((p->>''paid'')::numeric, v_pur.paid, v_total);');
  d := replace(d, '    update public.purchases set subtotal = v_sub, discount = v_disc, total = v_total, paid = v_paid, due = v_due, updated_at = now() where id = p_id;',
    '    update public.purchases set subtotal = v_sub, discount = v_disc, addition = v_add, total = v_total, paid = v_paid, due = v_due, updated_at = now() where id = p_id;');

  if d like '%v_add%' then execute d; else raise exception 'patch failed'; end if;
end $$;
