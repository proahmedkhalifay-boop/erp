-- 94: items_view لازم تشتغل من غير صلاحية على الجدول (الجدول نفسه اتقفل عن anon)
-- فبقت view بتملكها postgres وبتفلتر المحل بنفسها من الجلسة (current_store) وتموّه التكلفة
drop view if exists public.items_view;
create view public.items_view as
  select i.id, i.store_id, i.code, i.name, i.category_id, i.default_warehouse_id, i.base_unit_id,
         case when public.can_see_cost() then i.purchase_price else null end as purchase_price,
         i.sale_price, i.min_qty, i.tax_rate, i.image_url, i.notes, i.active, i.created_at, i.updated_at,
         i.track_expiry, i.substitute_ids, i.parent_item_id, i.variant_attrs, i.variant_label,
         i.track_serials, i.warranty_months, i.no_price_change
    from public.items i
   where i.store_id = public.current_store();
grant select on public.items_view to anon, authenticated;
