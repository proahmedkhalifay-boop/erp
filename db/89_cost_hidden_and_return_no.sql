-- 89: (١) إخفاء سعر الشراء عن الكاشير  (٢) ترقيم تلقائي للمرتجعات
-- (١) من يرى التكلفة: المالك، مدير المحل، المخازن، الحسابات، أو أي مستخدم عنده صلاحية items.price
create or replace function public.can_see_cost()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when u.role in ('super_admin','store_manager','warehouse','accountant') then true
      else coalesce((u.permissions->>'items.price')::boolean, false)
    end
    from public.app_users u where u.id = public.current_user_id()), false)
$$;

-- view للقراءة: نفس أعمدة items لكن purchase_price بيرجع null لغير المصرح لهم.
-- security_invoker = true عشان RLS بتاعة items تفضل شغالة على المتصل (من غيرها الـview بيتخطى RLS)
drop view if exists public.items_view;
create view public.items_view with (security_invoker = true) as
  select i.id, i.store_id, i.code, i.name, i.category_id, i.default_warehouse_id, i.base_unit_id,
         case when public.can_see_cost() then i.purchase_price else null end as purchase_price,
         i.sale_price, i.min_qty, i.tax_rate, i.image_url, i.notes, i.active, i.created_at, i.updated_at,
         i.track_expiry, i.substitute_ids, i.parent_item_id, i.variant_attrs, i.variant_label,
         i.track_serials, i.warranty_months, i.no_price_change
    from public.items i;
grant select on public.items_view to anon, authenticated;

-- (٢) رقم مستند للمرتجعات: RET-00001 لمرتجع البيع و PRET-00001 لمرتجع الشراء
alter table public.returns add column if not exists return_no text;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'api_post_return' limit 1;
  if d is null then raise notice 'api_post_return not found'; return; end if;
  if d like '%return_no%' then return; end if;
  d := replace(d,
    'select total into v_total from public.returns where id = (r->>''return_id'')::uuid;',
    'update public.returns set return_no = coalesce(return_no,
        (case when coalesce(p->>''kind'',''sale'') = ''sale'' then ''RET-'' else ''PRET-'' end) ||
        lpad(public.next_number(v_store, case when coalesce(p->>''kind'',''sale'') = ''sale'' then ''return_sale'' else ''return_purchase'' end)::text, 5, ''0''))
      where id = (r->>''return_id'')::uuid and return_no is null;' || chr(10) ||
    '  select total into v_total from public.returns where id = (r->>''return_id'')::uuid;');
  d := replace(d, '''total'', v_total, ''discount'', v_disc, ''addition'', v_add',
    '''total'', v_total, ''discount'', v_disc, ''addition'', v_add, ''return_no'', (select return_no from public.returns where id = (r->>''return_id'')::uuid)');
  execute d;
end $$;

-- ترقيم المرتجعات القديمة اللي ملهاش رقم (بالترتيب الزمني)
do $$
declare r record; n int := 0; m int := 0;
begin
  for r in select id, kind from public.returns where return_no is null order by created_at loop
    if r.kind = 'sale' then n := n + 1;
      update public.returns set return_no = 'RET-' || lpad(n::text, 5, '0') where id = r.id;
    else m := m + 1;
      update public.returns set return_no = 'PRET-' || lpad(m::text, 5, '0') where id = r.id;
    end if;
  end loop;
end $$;
