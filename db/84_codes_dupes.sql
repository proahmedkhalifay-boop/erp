-- 84: أكواد تلقائية للعميل والمورد + منع تكرار الأسماء داخل نفس النوع
alter table public.customers add column if not exists code text;
alter table public.suppliers add column if not exists code text;

create or replace function public.next_party_code(p_store uuid, p_kind text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare v_max int;
begin
  if p_kind = 'customer' then
    select coalesce(max(nullif(regexp_replace(code,'[^0-9]','','g'),'')::int),0) into v_max
      from public.customers where store_id = p_store and code ~* '^CUST[0-9]+$';
    return 'CUST' || lpad((v_max+1)::text, 3, '0');
  else
    select coalesce(max(nullif(regexp_replace(code,'[^0-9]','','g'),'')::int),0) into v_max
      from public.suppliers where store_id = p_store and code ~* '^SUP[0-9]+$';
    return 'SUP' || lpad((v_max+1)::text, 3, '0');
  end if;
end $$;

create or replace function public.party_code_fill()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.code is null or trim(new.code) = '' then
    new.code := public.next_party_code(new.store_id, case when tg_table_name = 'customers' then 'customer' else 'supplier' end);
  else
    new.code := upper(trim(new.code));
    if new.code !~ '^[A-Z0-9_-]{2,20}$' then
      raise exception 'الكود لازم يكون حروف إنجليزي وأرقام (٢ إلى ٢٠ حرف)';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_customer_code on public.customers;
create trigger trg_customer_code before insert or update on public.customers
for each row execute function public.party_code_fill();

drop trigger if exists trg_supplier_code on public.suppliers;
create trigger trg_supplier_code before insert or update on public.suppliers
for each row execute function public.party_code_fill();

-- تعبئة الأكواد الناقصة
update public.customers c set code = public.next_party_code(c.store_id, 'customer') where c.code is null;
update public.suppliers s set code = public.next_party_code(s.store_id, 'supplier') where s.code is null;

-- منع تكرار الاسم داخل نفس النوع/المحل
create unique index if not exists ux_customers_name on public.customers (store_id, lower(trim(name))) where deleted_at is null;
create unique index if not exists ux_suppliers_name on public.suppliers (store_id, lower(trim(name)));
create unique index if not exists ux_units_name on public.units (store_id, lower(trim(name))) where deleted_at is null;
create unique index if not exists ux_categories_name on public.categories (store_id, lower(trim(name))) where deleted_at is null;
create unique index if not exists ux_warehouses_name on public.warehouses (store_id, lower(trim(name))) where deleted_at is null;
