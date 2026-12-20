-- 14_money: حسابات (كاش/بنك) + نوع الحساب (نقدي/آجل) + سندات قبض وصرف
create table if not exists public.accounts(
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  kind text not null default 'cash' check (kind in ('cash','bank')),
  mode text not null default 'cash' check (mode in ('cash','credit')),
  opening_balance numeric not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.vouchers(
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  voucher_no text,
  kind text not null check (kind in ('receipt','payment')),
  account_id uuid references public.accounts(id) on delete set null,
  party_type text not null default 'other' check (party_type in ('customer','supplier','other')),
  party_id uuid,
  party_name text,
  amount numeric not null default 0,
  mode text not null default 'cash' check (mode in ('cash','credit')),
  voucher_date timestamptz not null default now(),
  note text,
  period_id uuid,
  user_id uuid,
  created_at timestamptz not null default now()
);

alter table public.cash_movements add column if not exists account_id uuid references public.accounts(id) on delete set null;

alter table public.accounts enable row level security;
alter table public.vouchers enable row level security;

drop policy if exists accounts_read on public.accounts;
create policy accounts_read on public.accounts for select using (public.is_super() or store_id = public.current_store());
drop policy if exists accounts_write on public.accounts;
create policy accounts_write on public.accounts for all
  using (public.is_super() or (store_id = public.current_store() and public.can_manage()))
  with check (public.is_super() or (store_id = public.current_store() and public.can_manage()));

drop policy if exists vouchers_read on public.vouchers;
create policy vouchers_read on public.vouchers for select using (public.is_super() or store_id = public.current_store());
drop policy if exists vouchers_write on public.vouchers;
create policy vouchers_write on public.vouchers for all
  using (public.is_super() or (store_id = public.current_store() and public.can_write_sales()))
  with check (public.is_super() or (store_id = public.current_store() and public.can_write_sales()));

-- حساب كاش افتراضي لكل محل موجود
insert into public.accounts(store_id, name, kind, mode)
select s.id, 'الخزينة الرئيسية', 'cash', 'cash' from public.stores s
where not exists (select 1 from public.accounts a where a.store_id = s.id and a.kind = 'cash');

create or replace function public.api_account_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null or not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط');
  end if;
  if coalesce(p->>'id','') <> '' then
    update public.accounts set name = coalesce(p->>'name', name),
      kind = coalesce(p->>'kind', kind), mode = coalesce(p->>'mode', mode),
      opening_balance = coalesce((p->>'opening_balance')::numeric, opening_balance),
      active = coalesce((p->>'active')::boolean, active), updated_at = now()
    where id = (p->>'id')::uuid and store_id = v_store returning id into v_id;
    if v_id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  else
    insert into public.accounts(store_id, name, kind, mode, opening_balance)
    values (v_store, p->>'name', coalesce(p->>'kind','cash'), coalesce(p->>'mode','cash'),
            coalesce((p->>'opening_balance')::numeric, 0))
    returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_post_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid; v_no text; v_kind text; v_acct uuid; v_amount numeric;
begin
  if v_store is null or not public.can_write_sales() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  v_kind := coalesce(p->>'kind','receipt');
  if v_kind not in ('receipt','payment') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  v_amount := coalesce((p->>'amount')::numeric, 0);
  if v_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'bad_amount', 'message', 'المبلغ لازم يكون أكبر من صفر'); end if;
  v_acct := nullif(p->>'account_id','')::uuid;
  if v_acct is null or not exists (select 1 from public.accounts where id = v_acct and store_id = v_store) then
    return jsonb_build_object('ok', false, 'error', 'bad_account', 'message', 'اختر حساب صحيح');
  end if;
  v_no := (case when v_kind = 'receipt' then 'RCV-' else 'PAY-' end)
          || lpad(public.next_number(v_store, v_kind)::text, 5, '0');
  insert into public.vouchers(store_id, voucher_no, kind, account_id, party_type, party_id, party_name, amount, mode, note, period_id, user_id)
  values (v_store, v_no, v_kind, v_acct, coalesce(p->>'party_type','other'),
          nullif(p->>'party_id','')::uuid, p->>'party_name', v_amount,
          coalesce(p->>'mode','cash'), p->>'note', public.open_period(v_store), public.current_user_id())
  returning id into v_id;
  insert into public.cash_movements(store_id, account, kind, amount, ref_table, ref_id, period_id, user_id, note, account_id)
  values (v_store, (select kind from public.accounts where id = v_acct),
          case when v_kind = 'receipt' then 'in' else 'out' end, v_amount, 'vouchers', v_id,
          public.open_period(v_store), public.current_user_id(), coalesce(p->>'note', v_no), v_acct);
  return jsonb_build_object('ok', true, 'voucher_id', v_id, 'voucher_no', v_no);
end $$;

create or replace function public.api_account_balances() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store();
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_store'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(row_to_json(t) order by t.kind, t.name) from (
      select a.id, a.name, a.kind, a.mode, a.opening_balance,
        a.opening_balance + coalesce((select sum(case when m.kind = 'in' then m.amount else -m.amount end)
          from public.cash_movements m where m.account_id = a.id), 0) as balance
      from public.accounts a where a.store_id = v_store and a.active
    ) t), '[]'::jsonb));
end $$;

grant execute on function public.api_account_save, public.api_post_voucher, public.api_account_balances to authenticated;
