-- 101: حراسة المرتجعات على السيرفر
--  كان: العميل بيبعت سعر الوحدة → مبلغ الرد النقدي كان بإيد المستخدم (تقدر ترد 1000 على صنف بـ30)
--       ومفيش فحص كمية مرتجعة أكبر من المبيعة، ولا إن الصنف أصلاً في الفاتورة الأصلية
--  بقى: الكمية لازم > 0، الصنف لازم يكون في المستند الأصلي، السعر من المستند نفسه،
--       والمرتجع التراكمي على نفس الفاتورة مينفعش يعدّي المتبقي
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_post_return_base' limit 1;
  if d is null then raise exception 'api_post_return_base مش موجودة'; end if;
  if d like '%over_return%' then raise notice 'already patched'; return; end if;

  -- (١) فحص المستند الأصلي قبل أي كتابة
  d := replace(d,
$old$  if jsonb_array_length(v_items) = 0 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;$old$,
$new$  if jsonb_array_length(v_items) = 0 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if nullif(p->>'sale_id','') is not null and not exists (
       select 1 from public.sales s where s.id = (p->>'sale_id')::uuid and s.store_id = v_store) then
    return jsonb_build_object('ok', false, 'error', 'bad_sale', 'message', 'الفاتورة الأصلية مش موجودة في المحل');
  end if;
  if nullif(p->>'purchase_id','') is not null and not exists (
       select 1 from public.purchases pu where pu.id = (p->>'purchase_id')::uuid and pu.store_id = v_store) then
    return jsonb_build_object('ok', false, 'error', 'bad_purchase', 'message', 'فاتورة الشراء الأصلية مش موجودة في المحل');
  end if;$new$);

  -- (٢) الكمية لازم أكبر من صفر
  d := replace(d,
$old$    v_qty := coalesce((v_it->>'qty')::numeric, 0);$old$,
$new$    v_qty := coalesce((v_it->>'qty')::numeric, 0);
    if v_qty <= 0 then
      return jsonb_build_object('ok', false, 'error', 'bad_qty', 'message', 'كمية المرتجع لازم تكون أكبر من صفر');
    end if;$new$);

  -- (٣) السعر والكمية من المستند الأصلي مش من العميل
  d := replace(d,
$old$    v_price := coalesce((v_it->>'unit_price')::numeric, v_item.sale_price);$old$,
$new$    if v_kind = 'sale' and nullif(p->>'sale_id','') is not null then
      select si.unit_price into v_price from public.sale_items si
       where si.sale_id = (p->>'sale_id')::uuid and si.item_id = v_item.id limit 1;
      if v_price is null then
        return jsonb_build_object('ok', false, 'error', 'item_not_in_sale',
          'message', 'الصنف «' || v_item.name || '» مش في الفاتورة الأصلية');
      end if;
      if (select coalesce(sum(ri.base_qty),0) from public.return_items ri
            join public.returns rr on rr.id = ri.return_id
           where rr.sale_id = (p->>'sale_id')::uuid and ri.item_id = v_item.id) + v_base
         > (select coalesce(sum(si.base_qty),0) from public.sale_items si
             where si.sale_id = (p->>'sale_id')::uuid and si.item_id = v_item.id) + 0.0001 then
        return jsonb_build_object('ok', false, 'error', 'over_return',
          'message', 'مرتجع أكبر من المتبقي من «' || v_item.name || '» في الفاتورة');
      end if;
    elsif v_kind = 'purchase' and nullif(p->>'purchase_id','') is not null then
      select pi.unit_price into v_price from public.purchase_items pi
       where pi.purchase_id = (p->>'purchase_id')::uuid and pi.item_id = v_item.id limit 1;
      if v_price is null then
        return jsonb_build_object('ok', false, 'error', 'item_not_in_purchase',
          'message', 'الصنف «' || v_item.name || '» مش في فاتورة الشراء');
      end if;
      if (select coalesce(sum(ri.base_qty),0) from public.return_items ri
            join public.returns rr on rr.id = ri.return_id
           where rr.purchase_id = (p->>'purchase_id')::uuid and ri.item_id = v_item.id) + v_base
         > (select coalesce(sum(pi.base_qty),0) from public.purchase_items pi
             where pi.purchase_id = (p->>'purchase_id')::uuid and pi.item_id = v_item.id) + 0.0001 then
        return jsonb_build_object('ok', false, 'error', 'over_return',
          'message', 'مرتجع أكبر من المتبقي من «' || v_item.name || '» في فاتورة الشراء');
      end if;
    else
      -- مرتجع مستقل (مش مربوط بفاتورة): السعر من الصنف، وتعديله يحتاج صلاحية الأسعار
      v_price := case when public.has_perm('items.price')
                      then coalesce((v_it->>'unit_price')::numeric, v_item.sale_price)
                      else coalesce(v_item.sale_price, 0) end;
    end if;$new$);

  if d like '%over_return%' then execute d;
  else raise exception 'patch failed — pattern mismatch'; end if;
end $$;
