-- 60: الأصول الثابتة والإهلاك (قسط ثابت) مع ترحيل تلقائي على القيود
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text,
  name text not null,
  category text,
  purchase_date date not null default current_date,
  cost numeric not null default 0,
  salvage_value numeric not null default 0,
  life_months int not null default 60,
  status text not null default 'active' check (status in ('active','disposed')),
  disposed_at date,
  disposal_amount numeric,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists assets_store_idx on public.assets(store_id, status);

create table if not exists public.asset_depreciations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  month date not null,
  amount numeric not null,
  journal_entry_id uuid references public.journal_entries(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (asset_id, month)
);
create index if not exists asset_dep_idx on public.asset_depreciations(store_id, month);

alter table public.assets enable row level security;
alter table public.asset_depreciations enable row level security;
drop policy if exists assets_rw on public.assets;
create policy assets_rw on public.assets for all using (store_id = public.current_store() and public.can_manage())
  with check (store_id = public.current_store() and public.can_manage());
drop policy if exists asset_dep_read on public.asset_depreciations;
create policy asset_dep_read on public.asset_depreciations for select using (store_id = public.current_store());
drop policy if exists asset_dep_write on public.asset_depreciations;
create policy asset_dep_write on public.asset_depreciations for all using (store_id = public.current_store() and public.can_manage())
  with check (store_id = public.current_store() and public.can_manage());

-- حفظ/تعديل أصل
create or replace function public.api_asset_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid := nullif(p->>'id','')::uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط'); end if;
  if v_id is null then
    insert into public.assets(store_id, code, name, category, purchase_date, cost, salvage_value, life_months, note)
    values (v_store, p->>'code', p->>'name', p->>'category', coalesce((p->>'purchase_date')::date, current_date),
            coalesce((p->>'cost')::numeric,0), coalesce((p->>'salvage_value')::numeric,0),
            coalesce((p->>'life_months')::int,60), p->>'note')
    returning id into v_id;
    -- قيد شراء الأصل
    if coalesce((p->>'cost')::numeric,0) > 0 then
      perform public.ledger_post(v_store, coalesce((p->>'purchase_date')::date, current_date), 'asset', v_id,
        'شراء أصل: ' || coalesce(p->>'name',''),
        jsonb_build_array(
          jsonb_build_object('account','fixed_assets','debit',(p->>'cost')::numeric,'memo','أصل جديد'),
          jsonb_build_object('account', case when p->>'paid_from' = 'bank' then 'bank' else 'cash' end,
            'credit',(p->>'cost')::numeric,'memo','دفع ثمن الأصل')));
    end if;
  else
    update public.assets set code = p->>'code', name = coalesce(p->>'name', name), category = p->>'category',
      purchase_date = coalesce((p->>'purchase_date')::date, purchase_date),
      cost = coalesce((p->>'cost')::numeric, cost),
      salvage_value = coalesce((p->>'salvage_value')::numeric, salvage_value),
      life_months = coalesce((p->>'life_months')::int, life_months),
      note = p->>'note', updated_at = now()
    where id = v_id and store_id = v_store;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- إهلاك شهر
create or replace function public.api_asset_depreciate(p_month date default current_date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_month date := date_trunc('month', coalesce(p_month, current_date))::date;
  a record; v_amt numeric; v_n int := 0; v_total numeric := 0; v_je uuid; v_months_elapsed int;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط'); end if;
  for a in select * from public.assets where store_id = v_store and status = 'active' and purchase_date <= v_month loop
    continue when exists (select 1 from public.asset_depreciations d where d.asset_id = a.id and d.month = v_month);
    v_amt := round((a.cost - a.salvage_value) / greatest(a.life_months,1), 2);
    continue when v_amt <= 0;
    v_months_elapsed := (select count(*) from public.asset_depreciations d where d.asset_id = a.id);
    continue when v_months_elapsed >= a.life_months;
    v_je := public.ledger_post(v_store, v_month, 'depreciation', a.id,
      'إهلاك ' || to_char(v_month,'YYYY-MM') || ' — ' || a.name,
      jsonb_build_array(
        jsonb_build_object('account','depreciation','debit',v_amt,'memo',a.name),
        jsonb_build_object('account','accum_depreciation','credit',v_amt,'memo',a.name)));
    insert into public.asset_depreciations(store_id, asset_id, month, amount, journal_entry_id)
    values (v_store, a.id, v_month, v_amt, v_je);
    v_n := v_n + 1; v_total := v_total + v_amt;
  end loop;
  return jsonb_build_object('ok', true, 'count', v_n, 'total', v_total, 'month', v_month);
end $$;

-- استبعاد/بيع أصل
create or replace function public.api_asset_dispose(p_asset_id uuid, p_amount numeric default 0, p_date date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); a public.assets; v_acc numeric; v_book numeric; v_lines jsonb := '[]'::jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  select * into a from public.assets where id = p_asset_id and store_id = v_store;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if a.status = 'disposed' then return jsonb_build_object('ok', false, 'error', 'already', 'message', 'الأصل مستبعد بالفعل'); end if;
  select coalesce(sum(amount),0) into v_acc from public.asset_depreciations where asset_id = a.id;
  v_book := round(a.cost - v_acc, 2);
  v_lines := jsonb_build_array(
    jsonb_build_object('account','accum_depreciation','debit',v_acc,'memo','إلغاء مجمع الإهلاك'),
    jsonb_build_object('account','fixed_assets','credit',a.cost,'memo','استبعاد أصل'));
  if coalesce(p_amount,0) > 0 then
    v_lines := v_lines || jsonb_build_object('account','cash','debit',p_amount,'memo','بيع أصل');
  end if;
  if round(coalesce(p_amount,0) - v_book, 2) > 0 then
    v_lines := v_lines || jsonb_build_object('account','other_income','credit',round(coalesce(p_amount,0)-v_book,2),'memo','ربح بيع أصل');
  elsif round(v_book - coalesce(p_amount,0), 2) > 0 then
    v_lines := v_lines || jsonb_build_object('account','expense_default','debit',round(v_book-coalesce(p_amount,0),2),'memo','خسارة استبعاد أصل');
  end if;
  perform public.ledger_post(v_store, coalesce(p_date,current_date), 'asset_disposal', a.id, 'استبعاد أصل: '||a.name, v_lines);
  update public.assets set status='disposed', disposed_at=coalesce(p_date,current_date), disposal_amount=coalesce(p_amount,0), updated_at=now()
   where id = a.id;
  return jsonb_build_object('ok', true, 'book_value', v_book);
end $$;

-- قائمة الأصول مع القيمة الدفترية
create or replace function public.api_assets_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) into v from (
    select jsonb_build_object(
      'id', a.id, 'code', a.code, 'name', a.name, 'category', a.category,
      'purchase_date', a.purchase_date, 'cost', a.cost, 'salvage_value', a.salvage_value,
      'life_months', a.life_months, 'status', a.status, 'disposed_at', a.disposed_at,
      'disposal_amount', a.disposal_amount,
      'monthly', round((a.cost - a.salvage_value) / greatest(a.life_months,1), 2),
      'depreciated', coalesce((select sum(d.amount) from public.asset_depreciations d where d.asset_id = a.id), 0),
      'months_done', coalesce((select count(*) from public.asset_depreciations d where d.asset_id = a.id), 0),
      'book_value', round(a.cost - coalesce((select sum(d.amount) from public.asset_depreciations d where d.asset_id = a.id), 0), 2)
    ) as x
    from public.assets a where a.store_id = v_store
  ) s;
  return jsonb_build_object('ok', true, 'rows', v);
end $$;

grant execute on function public.api_asset_save(jsonb) to authenticated;
grant execute on function public.api_asset_depreciate(date) to authenticated;
grant execute on function public.api_asset_dispose(uuid, numeric, date) to authenticated;
grant execute on function public.api_assets_list() to authenticated;
