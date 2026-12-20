-- 25: NULL warehouse/account rows are not covered by a scoped user's grants
create or replace function public.in_scope_acc(p_acc uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce((
    select case
      when u.role in ('super_admin','store_manager') then true
      when u.account_ids is null or array_length(u.account_ids,1) is null then true
      else p_acc is not null and p_acc = any(u.account_ids)
    end
    from public.app_users u where u.id = public.current_user_id()), false)
$$;

create or replace function public.in_scope_wh(p_wh uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce((
    select case
      when u.role in ('super_admin','store_manager') then true
      when u.warehouse_ids is null or array_length(u.warehouse_ids,1) is null then true
      else p_wh is not null and p_wh = any(u.warehouse_ids)
    end
    from public.app_users u where u.id = public.current_user_id()), false)
$$;
