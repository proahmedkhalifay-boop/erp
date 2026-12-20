-- 29: قوائم الأسعار + الضريبة لكل صنف + تخصيص الإيصال
create table if not exists public.price_lists (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  kind text not null default 'retail',      -- retail | wholesale
  is_default boolean default false,
  active boolean default true,
  created_at timestamptz not null default now()
);
create table if not exists public.item_prices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  price_list_id uuid not null references public.price_lists(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  unit_id uuid references public.units(id),
  price numeric not null default 0,
  created_at timestamptz not null default now(),
  unique (price_list_id, item_id, unit_id)
);

alter table public.customers add column if not exists price_list_id uuid references public.price_lists(id);
alter table public.store_settings add column if not exists tax_inclusive boolean default true;
alter table public.store_settings add column if not exists receipt_header text;
alter table public.store_settings add column if not exists receipt_footer text default 'شكرًا لزيارتكم — الاسترجاع خلال ١٤ يوم بالفاتورة';
alter table public.store_settings add column if not exists receipt_phone text;
alter table public.store_settings add column if not exists receipt_address text;
alter table public.store_settings add column if not exists paper_width int default 80;

alter table public.price_lists enable row level security;
alter table public.item_prices enable row level security;

drop policy if exists price_lists_read on public.price_lists;
create policy price_lists_read on public.price_lists for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists price_lists_write on public.price_lists;
create policy price_lists_write on public.price_lists for all using (
  public.is_super() or (store_id = public.current_store() and (public.has_perm('items.price') or public.can_manage())));

drop policy if exists item_prices_read on public.item_prices;
create policy item_prices_read on public.item_prices for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists item_prices_write on public.item_prices;
create policy item_prices_write on public.item_prices for all using (
  public.is_super() or (store_id = public.current_store() and (public.has_perm('items.price') or public.can_manage())));

-- سعر الصنف حسب قائمة الأسعار (أو سعر البيع الأساسي)
create or replace function public.item_price_for(p_item_id uuid, p_unit_id uuid, p_list uuid)
returns numeric language sql stable security definer set search_path = public, extensions as $$
  select coalesce(
    (select ip.price from public.item_prices ip
      where ip.item_id = p_item_id and ip.price_list_id = p_list
        and (ip.unit_id = p_unit_id or (ip.unit_id is null and p_unit_id is null))
      limit 1),
    (select ip.price from public.item_prices ip
      where ip.item_id = p_item_id and ip.price_list_id = p_list and ip.unit_id is null
      limit 1),
    (select sale_price from public.items where id = p_item_id));
$$;

-- تقرير الضريبة
create or replace function public.api_report_tax(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.has_perm('reports.view') and not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بعرض التقارير');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(row_to_json(x) order by x.day)
    from (
      select s.sale_date::date as day,
             count(*) as invoices,
             round(sum(s.total), 2) as total,
             round(sum(s.tax), 2) as tax
        from public.sales s
       where s.store_id = v_store and s.status = 'posted'
         and s.sale_date >= p_from and s.sale_date <= p_to
       group by 1
    ) x), '[]'::jsonb),
    'summary', (select jsonb_build_object(
        'total', round(coalesce(sum(total),0),2), 'tax', round(coalesce(sum(tax),0),2))
      from public.sales where store_id = v_store and status='posted' and sale_date between p_from and p_to));
end $$;

grant execute on function public.item_price_for, public.api_report_tax to authenticated;
