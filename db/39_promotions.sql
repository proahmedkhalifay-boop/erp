-- 39: عروض — اشتري X وخد Y، وخصم نسبة على صنف
create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  kind text not null default 'bxgy',        -- bxgy | percent
  item_id uuid references public.items(id),
  category_id uuid references public.categories(id),
  buy_qty numeric default 0,
  free_qty numeric default 0,
  percent numeric default 0,
  active boolean default true,
  from_date date,
  to_date date,
  created_at timestamptz not null default now()
);
alter table public.promotions enable row level security;
drop policy if exists promo_read on public.promotions;
create policy promo_read on public.promotions for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists promo_write on public.promotions;
create policy promo_write on public.promotions for all using (
  public.is_super() or (store_id = public.current_store() and (public.has_perm('items.price') or public.can_manage())));

create or replace function public.promo_discount_for(p_item uuid, p_category uuid, p_qty numeric, p_price numeric)
returns numeric language sql stable security definer set search_path = public, extensions as $$
  select coalesce(sum(
    case p.kind
      when 'bxgy' then floor(p_qty / nullif(p.buy_qty + p.free_qty, 0)) * p.free_qty * p_price
      when 'percent' then round(p_qty * p_price * p.percent / 100, 2)
      else 0
    end), 0)
  from public.promotions p
  where p.store_id = public.current_store() and coalesce(p.active, true)
    and (p.from_date is null or p.from_date <= (now() at time zone 'Africa/Cairo')::date)
    and (p.to_date is null or p.to_date >= (now() at time zone 'Africa/Cairo')::date)
    and ((p.item_id is not null and p.item_id = p_item) or (p.item_id is null and p.category_id is not null and p.category_id = p_category));
$$;

grant execute on function public.promo_discount_for to authenticated;
