-- 42: عروض أسعار وأوامر بيع + حجز الكميات (موجود / محجوز / متاح)
create table if not exists public.sales_docs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null default 'quote',
  doc_no text,
  customer_id uuid references public.customers(id),
  warehouse_id uuid references public.warehouses(id),
  doc_date date not null default current_date,
  valid_until date,
  status text not null default 'draft',   -- draft | confirmed | invoiced | cancelled
  subtotal numeric not null default 0,
  discount numeric not null default 0,
  tax numeric not null default 0,
  total numeric not null default 0,
  notes text,
  sale_id uuid references public.sales(id),
  source_id uuid,
  user_id uuid references public.app_users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists sales_docs_no_uq on public.sales_docs(store_id, doc_no);

create table if not exists public.sales_doc_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  doc_id uuid not null references public.sales_docs(id) on delete cascade,
  item_id uuid not null references public.items(id),
  unit_id uuid references public.units(id),
  qty numeric not null default 0,
  factor numeric not null default 1,
  unit_price numeric not null default 0,
  discount numeric not null default 0,
  tax numeric not null default 0,
  total numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists sales_doc_items_doc on public.sales_doc_items(doc_id);
create index if not exists sales_doc_items_item on public.sales_doc_items(item_id);

alter table public.sales_docs enable row level security;
alter table public.sales_doc_items enable row level security;

drop policy if exists sd_read on public.sales_docs;
create policy sd_read on public.sales_docs for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists sd_write on public.sales_docs;
create policy sd_write on public.sales_docs for all using (
  public.is_super() or (store_id = public.current_store() and (public.has_perm('pos.sell') or public.can_manage())));

drop policy if exists sdi_read on public.sales_doc_items;
create policy sdi_read on public.sales_doc_items for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists sdi_write on public.sales_doc_items;
create policy sdi_write on public.sales_doc_items for all using (
  public.is_super() or (store_id = public.current_store() and (public.has_perm('pos.sell') or public.can_manage())));

-- ---------- حفظ / تعديل عرض سعر أو أمر بيع ----------
create or replace function public.api_sales_doc_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store uuid := public.current_store();
  v_id uuid := coalesce(nullif(p->>'id','')::uuid, gen_random_uuid());
  v_kind text := coalesce(p->>'kind','quote');
  v_items jsonb := coalesce(p->'items','[]'::jsonb);
  v_it jsonb; v_sub numeric := 0; v_disc numeric := 0; v_tax numeric := 0; v_total numeric := 0;
  v_no text; v_status text; v_line numeric;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.has_perm('pos.sell') or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if v_kind not in ('quote','order') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  if jsonb_array_length(v_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty', 'message', 'مفيش أصناف');
  end if;

  select status into v_status from public.sales_docs where id = v_id and store_id = v_store;
  if found and v_status <> 'draft' then
    return jsonb_build_object('ok', false, 'error', 'locked', 'message', 'المستند مش مسودة — ارجعه مسودة الأول');
  end if;

  if found then
    delete from public.sales_doc_items where doc_id = v_id;
    update public.sales_docs set kind = v_kind,
      customer_id = nullif(p->>'customer_id','')::uuid,
      warehouse_id = nullif(p->>'warehouse_id','')::uuid,
      doc_date = coalesce(nullif(p->>'doc_date','')::date, doc_date),
      valid_until = nullif(p->>'valid_until','')::date,
      notes = p->>'notes', updated_at = now()
     where id = v_id;
  else
    v_no := case when v_kind = 'quote' then 'QUO-' else 'SO-' end
            || lpad(public.next_number(v_store, case when v_kind='quote' then 'quote' else 'order' end)::text, 5, '0');
    insert into public.sales_docs(id, store_id, kind, doc_no, customer_id, warehouse_id, doc_date, valid_until, notes, user_id)
    values (v_id, v_store, v_kind, v_no, nullif(p->>'customer_id','')::uuid, nullif(p->>'warehouse_id','')::uuid,
            coalesce(nullif(p->>'doc_date','')::date, current_date), nullif(p->>'valid_until','')::date,
            p->>'notes', public.current_user_id());
  end if;

  for v_it in select value from jsonb_array_elements(v_items) loop
    v_line := round(coalesce((v_it->>'qty')::numeric,0) * coalesce((v_it->>'unit_price')::numeric,0), 2);
    insert into public.sales_doc_items(store_id, doc_id, item_id, unit_id, qty, factor, unit_price, discount, tax, total)
    values (v_store, v_id, (v_it->>'item_id')::uuid, nullif(v_it->>'unit_id','')::uuid,
            coalesce((v_it->>'qty')::numeric,0), coalesce((v_it->>'factor')::numeric,1),
            coalesce((v_it->>'unit_price')::numeric,0), coalesce((v_it->>'discount')::numeric,0),
            coalesce((v_it->>'tax')::numeric,0), v_line);
    v_sub := v_sub + v_line;
    v_disc := v_disc + coalesce((v_it->>'discount')::numeric,0);
    v_tax := v_tax + coalesce((v_it->>'tax')::numeric,0);
  end loop;
  v_total := round(v_sub - v_disc + v_tax, 2);
  update public.sales_docs set subtotal = round(v_sub,2), discount = round(v_disc,2), tax = round(v_tax,2), total = v_total
   where id = v_id;
  select doc_no into v_no from public.sales_docs where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'doc_no', v_no, 'total', v_total);
end $$;
grant execute on function public.api_sales_doc_save(jsonb) to authenticated;

-- ---------- تغيير الحالة (تأكيد / إلغاء) ----------
create or replace function public.api_sales_doc_status(p_id uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_doc public.sales_docs;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.has_perm('pos.sell') or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if p_status not in ('draft','confirmed','cancelled') then
    return jsonb_build_object('ok', false, 'error', 'bad_status', 'message', 'حالة غير معروفة');
  end if;
  select * into v_doc from public.sales_docs where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_doc.status = 'invoiced' then
    return jsonb_build_object('ok', false, 'error', 'invoiced', 'message', 'المستند اتحول لفاتورة — مينفعش يتغير');
  end if;
  update public.sales_docs set status = p_status, updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;
grant execute on function public.api_sales_doc_status(uuid, text) to authenticated;

-- ---------- تحويل عرض سعر إلى أمر بيع ----------
create or replace function public.api_sales_doc_convert(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := public.current_store(); v_doc public.sales_docs; v_new uuid := gen_random_uuid(); v_no text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.has_perm('pos.sell') or public.can_manage()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select * into v_doc from public.sales_docs where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_doc.kind <> 'quote' then return jsonb_build_object('ok', false, 'error', 'bad_kind', 'message', 'ده مش عرض سعر'); end if;
  if v_doc.status = 'invoiced' then return jsonb_build_object('ok', false, 'error', 'invoiced', 'message', 'اتحول قبل كده'); end if;
  v_no := 'SO-' || lpad(public.next_number(v_store, 'order')::text, 5, '0');
  insert into public.sales_docs(id, store_id, kind, doc_no, customer_id, warehouse_id, doc_date, valid_until, status, subtotal, discount, tax, total, notes, source_id, user_id)
  values (v_new, v_store, 'order', v_no, v_doc.customer_id, v_doc.warehouse_id, current_date, v_doc.valid_until, 'draft',
          v_doc.subtotal, v_doc.discount, v_doc.tax, v_doc.total, v_doc.notes, v_doc.id, public.current_user_id());
  insert into public.sales_doc_items(store_id, doc_id, item_id, unit_id, qty, factor, unit_price, discount, tax, total)
  select v_store, v_new, item_id, unit_id, qty, factor, unit_price, discount, tax, total
    from public.sales_doc_items where doc_id = v_doc.id;
  update public.sales_docs set status = 'confirmed', updated_at = now() where id = v_doc.id;
  return jsonb_build_object('ok', true, 'id', v_new, 'doc_no', v_no);
end $$;
grant execute on function public.api_sales_doc_convert(uuid) to authenticated;

-- ---------- ربط المستند بفاتورة مرحّلة (يتحرر الحجز) ----------
create or replace function public.api_sales_doc_invoiced(p_id uuid, p_sale_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  update public.sales_docs set status = 'invoiced', sale_id = p_sale_id, updated_at = now()
   where id = p_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.api_sales_doc_invoiced(uuid, uuid) to authenticated;

-- ---------- المتاح = الموجود − المحجوز (من أوامر البيع المؤكدة) ----------
create or replace function public.api_item_availability(p_warehouse uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_rows jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'item_id', t.item_id, 'warehouse_id', t.warehouse_id,
      'on_hand', t.on_hand, 'reserved', t.reserved, 'available', t.on_hand - t.reserved) order by t.item_id), '[]'::jsonb)
    into v_rows
  from (
    select st.item_id, st.warehouse_id,
      sum(st.qty) as on_hand,
      coalesce((select sum(i2.qty)
                  from public.sales_doc_items i2 join public.sales_docs d2 on d2.id = i2.doc_id
                 where d2.store_id = v_store and d2.kind = 'order' and d2.status = 'confirmed'
                   and i2.item_id = st.item_id and i2.store_id = v_store
                   and (p_warehouse is null or d2.warehouse_id = p_warehouse)), 0) as reserved
      from public.item_stock st
     where st.store_id = v_store and (p_warehouse is null or st.warehouse_id = p_warehouse)
     group by st.item_id, st.warehouse_id
  ) t;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end $$;
grant execute on function public.api_item_availability(uuid) to authenticated;
