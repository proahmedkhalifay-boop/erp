-- 15_documents: سجل مستندات موحّد + إلغاء/شطب بعكس الأثر
alter table public.sales    add column if not exists void_reason text;
alter table public.sales    add column if not exists voided_at timestamptz;
alter table public.purchases add column if not exists void_reason text;
alter table public.purchases add column if not exists voided_at timestamptz;
alter table public.returns  add column if not exists status text not null default 'posted';
alter table public.returns  add column if not exists void_reason text;
alter table public.returns  add column if not exists voided_at timestamptz;
alter table public.vouchers add column if not exists status text not null default 'posted';
alter table public.vouchers add column if not exists void_reason text;
alter table public.vouchers add column if not exists voided_at timestamptz;

create or replace function public.recalc_item_stock(p_store uuid) returns void
language sql security definer set search_path = public as $$
  update public.item_stock s set qty = coalesce((
    select sum(m.qty) from public.stock_moves m
    where m.store_id = p_store and m.warehouse_id = s.warehouse_id and m.item_id = s.item_id), 0)
  where s.store_id = p_store;
$$;

create or replace function public.api_doc_void(p_type text, p_id uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_status text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_type in ('sales','returns','vouchers') then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  elsif p_type = 'purchases' then
    if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  else
    return jsonb_build_object('ok', false, 'error', 'bad_type');
  end if;

  execute format('select status from public.%I where id = $1 and store_id = $2', p_type)
    into v_status using p_id, v_store;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_status = 'void' then return jsonb_build_object('ok', true, 'already', true); end if;

  delete from public.stock_moves where store_id = v_store and ref_table = p_type and ref_id = p_id;
  delete from public.cash_movements where store_id = v_store and ref_table = p_type and ref_id = p_id;
  perform public.recalc_item_stock(v_store);
  execute format('update public.%I set status = ''void'', void_reason = $1, voided_at = now() where id = $2 and store_id = $3', p_type)
    using coalesce(nullif(trim(p_reason), ''), 'إلغاء'), p_id, v_store;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.api_docs_list(p_from date, p_to date, p_type text default null, p_q text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_out jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select jsonb_agg(x order by x.doc_date desc, x.doc_no desc) into v_out from (
    select 'sales' as doc_type, 'فاتورة بيع' as type_label, s.id, s.invoice_no as doc_no, s.sale_date as doc_date,
           coalesce(c.name, 'عميل نقدي') as party, s.total, s.status, s.void_reason
    from public.sales s left join public.customers c on c.id = s.customer_id
    where s.store_id = v_store and s.sale_date::date between p_from and p_to
    union all
    select 'purchases', 'فاتورة شراء', p.id, p.invoice_no, p.purchase_date,
           coalesce(sp.name, '—'), p.total, p.status, p.void_reason
    from public.purchases p left join public.suppliers sp on sp.id = p.supplier_id
    where p.store_id = v_store and p.purchase_date::date between p_from and p_to
    union all
    select 'returns', case when r.kind = 'sale' then 'مرتجع بيع' else 'مرتجع شراء' end, r.id,
           'RET-' || upper(substr(r.id::text, 1, 6)), r.return_date,
           coalesce(case when r.kind = 'sale' then (select c2.name from public.customers c2 where c2.id = r.party_id)
                         else (select sp2.name from public.suppliers sp2 where sp2.id = r.party_id) end, '—'),
           r.total, r.status, r.void_reason
    from public.returns r
    where r.store_id = v_store and r.return_date::date between p_from and p_to
    union all
    select 'vouchers', case when v.kind = 'receipt' then 'سند قبض' else 'سند صرف' end, v.id, v.voucher_no, v.voucher_date,
           coalesce(v.party_name, '—'), v.amount, v.status, v.void_reason
    from public.vouchers v
    where v.store_id = v_store and v.voucher_date::date between p_from and p_to
  ) x
  where (p_type is null or p_type = '' or x.doc_type = p_type)
    and (p_q is null or p_q = '' or x.doc_no ilike '%' || p_q || '%' or x.party ilike '%' || p_q || '%');
  return jsonb_build_object('ok', true, 'rows', coalesce(v_out, '[]'::jsonb));
end $$;

grant execute on function public.api_doc_void, public.api_docs_list, public.recalc_item_stock to authenticated;
