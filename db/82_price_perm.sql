-- 82: صلاحية تعديل سعر البيع + سجل تغييرات الأسعار + منع التعديل على صنف
alter table public.items add column if not exists no_price_change boolean not null default false;

create table if not exists public.price_changes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  item_id uuid not null,
  sale_id uuid,
  user_id uuid,
  unit_id uuid,
  qty numeric,
  old_price numeric,
  new_price numeric,
  source text default 'sale',
  at timestamptz not null default now()
);
alter table public.price_changes enable row level security;

create or replace function public.sale_item_price_guard()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_item public.items; v_saved numeric; v_iu numeric; v_perm boolean;
begin
  select * into v_item from public.items where id = new.item_id;
  if not found then return new; end if;

  select sale_price into v_iu from public.item_units
   where item_id = new.item_id and unit_id = new.unit_id limit 1;
  v_saved := coalesce(v_iu, coalesce(v_item.sale_price,0) * coalesce(new.factor,1));

  if abs(coalesce(new.unit_price,0) - coalesce(v_saved,0)) > 0.009 then
    v_perm := public.has_perm('items.price');
    if coalesce(v_item.no_price_change,false) then
      raise exception 'الصنف «%» ممنوع تغيير سعره — السعر المعتمد %', v_item.name, v_saved;
    end if;
    if not v_perm then
      raise exception 'تعديل سعر البيع مش مسموح للمستخدم ده (سعر الصنف %)', v_saved;
    end if;
    insert into public.price_changes(store_id, item_id, sale_id, user_id, unit_id, qty, old_price, new_price, source)
    values (new.store_id, new.item_id, new.sale_id, public.current_user_id(), new.unit_id, new.qty, v_saved, new.unit_price, 'sale');
  end if;
  return new;
end $$;

drop trigger if exists trg_sale_item_price on public.sale_items;
create trigger trg_sale_item_price before insert on public.sale_items
for each row execute function public.sale_item_price_guard();

create or replace function public.api_price_changes(p_from date default current_date - 30, p_to date default current_date)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_rows jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('at', c.at, 'item', i.name, 'unit', u.name,
      'old_price', c.old_price, 'new_price', c.new_price, 'qty', c.qty,
      'user', coalesce(au.full_name, au.username), 'invoice', s.invoice_no) order by c.at desc), '[]'::jsonb)
    into v_rows
    from public.price_changes c
    left join public.items i on i.id = c.item_id
    left join public.units u on u.id = c.unit_id
    left join public.app_users au on au.id = c.user_id
    left join public.sales s on s.id = c.sale_id
   where c.store_id = v_store and c.at::date between p_from and p_to;
  return jsonb_build_object('ok', true, 'rows', v_rows, 'count', jsonb_array_length(v_rows));
end $$;
grant execute on function public.api_price_changes(date, date) to authenticated, anon;
