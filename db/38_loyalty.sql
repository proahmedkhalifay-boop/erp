-- 38: نقاط الولاء
alter table public.customers add column if not exists loyalty_points numeric default 0;
alter table public.store_settings add column if not exists points_per_egp numeric default 0;
alter table public.store_settings add column if not exists point_value numeric default 0;

create or replace function public.api_customer_points(p_customer uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); c public.customers; cfg public.store_settings;
begin
  select * into c from public.customers where id = p_customer and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into cfg from public.store_settings where store_id = v_store;
  return jsonb_build_object('ok', true, 'points', coalesce(c.loyalty_points,0),
    'value', round(coalesce(c.loyalty_points,0) * coalesce(cfg.point_value,0), 2));
end $$;

grant execute on function public.api_customer_points to authenticated;
