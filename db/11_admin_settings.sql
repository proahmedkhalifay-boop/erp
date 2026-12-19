-- 11_admin_settings: إعدادات لكل شاشة + منطقة خطر للأدمن الأعلى
create table if not exists public.screen_settings(
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  screen text not null,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (store_id, screen)
);

alter table public.screen_settings enable row level security;

drop policy if exists screen_settings_read on public.screen_settings;
create policy screen_settings_read on public.screen_settings for select
  using (public.is_super() or store_id = public.current_store());

drop policy if exists screen_settings_write on public.screen_settings;
create policy screen_settings_write on public.screen_settings for all
  using (public.is_super() or (store_id = public.current_store() and public.can_manage()))
  with check (public.is_super() or (store_id = public.current_store() and public.can_manage()));

create or replace function public.api_screen_settings_set(p_screen text, p_settings jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null or not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط');
  end if;
  insert into public.screen_settings(store_id, screen, settings, updated_at)
  values (v_store, p_screen, coalesce(p_settings, '{}'::jsonb), now())
  on conflict (store_id, screen) do update set settings = excluded.settings, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- تصفير بيانات محل (للأدمن الأعلى فقط)
create or replace function public.api_admin_reset_store(p_store uuid, p_mode text default 'transactions')
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للأدمن الأعلى فقط');
  end if;
  if not exists (select 1 from public.stores where id = p_store) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_mode not in ('transactions', 'items', 'everything') then
    return jsonb_build_object('ok', false, 'error', 'bad_mode');
  end if;

  delete from public.return_items where store_id = p_store;
  delete from public.returns where store_id = p_store;
  delete from public.sale_items where store_id = p_store;
  delete from public.sales where store_id = p_store;
  delete from public.purchase_items where store_id = p_store;
  delete from public.purchases where store_id = p_store;
  delete from public.stocktake_items where store_id = p_store;
  delete from public.stocktakes where store_id = p_store;
  delete from public.stock_moves where store_id = p_store;
  delete from public.cash_movements where store_id = p_store;
  delete from public.periods where store_id = p_store;
  delete from public.counters where store_id = p_store;
  perform public.open_period(p_store);

  if p_mode in ('items', 'everything') then
    update public.item_stock set qty = 0, avg_cost = 0 where store_id = p_store;
    delete from public.item_barcodes where store_id = p_store;
    delete from public.item_units where store_id = p_store;
    delete from public.item_stock where store_id = p_store;
    delete from public.items where store_id = p_store;
  else
    update public.item_stock set qty = 0 where store_id = p_store;
  end if;

  if p_mode = 'everything' then
    delete from public.customers where store_id = p_store;
    delete from public.suppliers where store_id = p_store;
  end if;

  return jsonb_build_object('ok', true, 'mode', p_mode);
end $$;

grant execute on function public.api_screen_settings_set to authenticated;
grant execute on function public.api_admin_reset_store to authenticated;
