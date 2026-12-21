-- 107: «الإضافة» على فاتورة البيع كانت بتضيع بصمت
--  الشاشة بتبعت addition_type/addition_value، ودالة البيع مكانتش بتقرأهم ولا بتزودهم على الإجمالي
--  (الشراء والمرتجع كانوا شغالين). هنا بنضيفها على الإجمالي وعلى صف الفاتورة.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname='public' and p.proname='api_post_sale_base' limit 1;
  if d is null then raise exception 'api_post_sale_base مش موجودة'; end if;
  if d like '%v_add_total%' then raise notice 'already patched'; return; end if;

  d := replace(d, 'v_approver uuid; v_pin text := nullif(p->>''approval_pin'','''');',
    'v_approver uuid; v_pin text := nullif(p->>''approval_pin'',''''); v_add_total numeric := 0; v_add_type text := coalesce(p->>''addition_type'',''amount'');');

  d := replace(d, '  v_disc_total := coalesce((p->>''discount'')::numeric, 0);',
$NEW$  v_disc_total := coalesce((p->>'discount')::numeric, 0);
  -- الإضافة: مبلغ أو نسبة من الإجمالي قبل الخصم
  v_add_total := round(case when v_add_type = 'percent'
      then coalesce(v_sub,0) * coalesce((p->>'addition_value')::numeric, 0) / 100
      else coalesce((p->>'addition_value')::numeric, 0) end, 2);
  v_add_total := greatest(coalesce(v_add_total,0), 0);$NEW$);

  d := replace(d, '    v_total := round(v_sub - v_disc_total - v_promo, 2);',
                  '    v_total := round(v_sub - v_disc_total - v_promo + v_add_total, 2);');
  d := replace(d, '    v_total := round(v_sub - v_disc_total - v_promo + v_tax, 2);',
                  '    v_total := round(v_sub - v_disc_total - v_promo + v_tax + v_add_total, 2);');
  d := replace(d, '  update public.sales set subtotal = v_sub, discount = v_disc_total, tax = v_tax,',
    '  update public.sales set subtotal = v_sub, discount = v_disc_total, tax = v_tax, addition = v_add_total, addition_type = v_add_type,');
  d := replace(d, '''subtotal'', v_sub, ''discount'', v_disc_total, ''total'', v_total,',
                  '''subtotal'', v_sub, ''discount'', v_disc_total, ''addition'', v_add_total, ''total'', v_total,');

  if d like '%v_add_total%' then execute d; else raise exception 'patch failed'; end if;
end $$;
