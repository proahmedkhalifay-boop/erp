-- 71: وحدة الشيكات (شيكات برسم التحصيل + شيكات صادرة)
insert into coa_accounts (store_id, code, name, kind, is_group, active, system_key)
select s.id, '1105', 'شيكات برسم التحصيل', 'asset', false, true, 'cheques_collection'
from stores s
where not exists (select 1 from coa_accounts a where a.store_id = s.id and a.system_key = 'cheques_collection');

insert into coa_accounts (store_id, code, name, kind, is_group, active, system_key)
select s.id, '2104', 'شيكات صادرة مستحقة', 'liability', false, true, 'cheques_payable'
from stores s
where not exists (select 1 from coa_accounts a where a.store_id = s.id and a.system_key = 'cheques_payable');

create table if not exists cheques (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id) on delete cascade,
  direction text not null check (direction in ('in','out')),
  cheque_no text not null,
  bank text,
  party_type text,
  party_id uuid,
  party_name text,
  amount numeric not null default 0,
  due_date date not null default current_date,
  account_id uuid,
  status text not null default 'hold' check (status in ('hold','collected','returned','cancelled')),
  notes text,
  user_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists cheques_store_idx on cheques(store_id, due_date desc);
alter table cheques enable row level security;
create policy cheques_store_all on cheques for all using (store_id = public.current_store()) with check (store_id = public.current_store());

create or replace function public.api_cheques_list(p_direction text default null, p_status text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'direction', c.direction, 'cheque_no', c.cheque_no, 'bank', c.bank,
      'party_name', c.party_name, 'amount', c.amount, 'due_date', c.due_date, 'status', c.status, 'notes', c.notes,
      'days_left', (c.due_date - current_date)) order by c.due_date), '[]'::jsonb) into v
  from cheques c
  where c.store_id = v_store
    and (p_direction is null or c.direction = p_direction)
    and (p_status is null or c.status = p_status);
  return jsonb_build_object('ok', true, 'rows', v,
    'summary', jsonb_build_object(
      'in_hold', coalesce((select sum(amount) from cheques where store_id=v_store and direction='in' and status='hold'),0),
      'out_hold', coalesce((select sum(amount) from cheques where store_id=v_store and direction='out' and status='hold'),0),
      'due_soon', coalesce((select count(*) from cheques where store_id=v_store and status='hold' and due_date <= current_date + 7),0),
      'overdue', coalesce((select count(*) from cheques where store_id=v_store and status='hold' and due_date < current_date),0)));
end $$;

create or replace function public.api_cheque_save(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); v_id uuid := coalesce(nullif(p->>'id','')::uuid, gen_random_uuid());
        v_dir text := coalesce(p->>'direction','in'); v_amt numeric := round(coalesce((p->>'amount')::numeric,0),2);
        v_lines jsonb := '[]'::jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if v_amt <= 0 then return jsonb_build_object('ok', false, 'message', 'المبلغ لازم يكون أكبر من صفر'); end if;
  if coalesce(p->>'cheque_no','') = '' then return jsonb_build_object('ok', false, 'message', 'رقم الشيك مطلوب'); end if;

  insert into cheques(id, store_id, direction, cheque_no, bank, party_type, party_id, party_name, amount, due_date, account_id, notes, user_id, status)
  values (v_id, v_store, v_dir, p->>'cheque_no', p->>'bank',
          nullif(p->>'party_type',''), nullif(p->>'party_id','')::uuid, p->>'party_name', v_amt,
          coalesce(nullif(p->>'due_date','')::date, current_date), nullif(p->>'account_id','')::uuid, p->>'notes',
          public.current_user_id(), 'hold')
  on conflict (id) do update set cheque_no = excluded.cheque_no, bank = excluded.bank, party_type = excluded.party_type,
    party_id = excluded.party_id, party_name = excluded.party_name, amount = excluded.amount,
    due_date = excluded.due_date, account_id = excluded.account_id, notes = excluded.notes, updated_at = now()
  where cheques.status = 'hold';

  -- قيد الاستلام/الإصدار (لو لسه مفيش قيد للشيك)
  if not exists (select 1 from journal_entries where store_id = v_store and source_id = v_id) then
    if v_dir = 'in' then
      v_lines := jsonb_build_array(
        jsonb_build_object('account','cheques_collection','debit',v_amt,'memo','شيك برسم التحصيل ' || coalesce(p->>'cheque_no','')),
        jsonb_build_object('account','ar','credit',v_amt,'memo','تحصيل بشيك من عميل'));
    else
      v_lines := jsonb_build_array(
        jsonb_build_object('account','ap','debit',v_amt,'memo','سداد بشيك لمورد ' || coalesce(p->>'cheque_no','')),
        jsonb_build_object('account','cheques_payable','credit',v_amt,'memo','شيك صادر'));
    end if;
    perform public.ledger_post(v_store, current_date, 'cheque', v_id, 'شيك ' || coalesce(p->>'cheque_no',''), v_lines);
  end if;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.api_cheque_status(p_id uuid, p_status text, p_account uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := public.current_store(); c record; v_lines jsonb := '[]'::jsonb; v_acc text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into c from cheques where id = p_id and store_id = v_store;
  if c.id is null then return jsonb_build_object('ok', false, 'message', 'الشيك مش موجود'); end if;
  if c.status <> 'hold' then return jsonb_build_object('ok', false, 'message', 'الشيك مش في حالة معلّقة'); end if;
  if p_status not in ('collected','returned','cancelled') then return jsonb_build_object('ok', false, 'message', 'حالة غير معروفة'); end if;

  select coalesce((select case when a.kind = 'bank' then 'bank' else 'cash' end from accounts a where a.id = coalesce(p_account, c.account_id)), 'cash') into v_acc;

  if c.direction = 'in' then
    if p_status = 'collected' then
      v_lines := jsonb_build_array(
        jsonb_build_object('account', v_acc, 'debit', c.amount, 'memo','تحصيل شيك'),
        jsonb_build_object('account','cheques_collection','credit', c.amount, 'memo','تحصيل شيك'));
    elsif p_status = 'returned' then
      v_lines := jsonb_build_array(
        jsonb_build_object('account','ar','debit', c.amount, 'memo','شيك مرتجع'),
        jsonb_build_object('account','cheques_collection','credit', c.amount, 'memo','شيك مرتجع'));
    else
      v_lines := jsonb_build_array(
        jsonb_build_object('account','ar','debit', c.amount, 'memo','إلغاء شيك'),
        jsonb_build_object('account','cheques_collection','credit', c.amount, 'memo','إلغاء شيك'));
    end if;
  else
    if p_status = 'collected' then
      v_lines := jsonb_build_array(
        jsonb_build_object('account','cheques_payable','debit', c.amount, 'memo','صرف شيك'),
        jsonb_build_object('account', v_acc, 'credit', c.amount, 'memo','صرف شيك'));
    else
      v_lines := jsonb_build_array(
        jsonb_build_object('account','cheques_payable','debit', c.amount, 'memo','إلغاء/إرجاع شيك صادر'),
        jsonb_build_object('account','ap','credit', c.amount, 'memo','إلغاء/إرجاع شيك صادر'));
    end if;
  end if;

  update cheques set status = p_status, settled_at = now(), updated_at = now(),
    account_id = coalesce(p_account, account_id) where id = p_id;
  perform public.ledger_post(v_store, current_date, 'cheque', p_id, 'شيك ' || coalesce(c.cheque_no,'') || ' — ' || p_status, v_lines);
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.api_cheques_list(text, text) to authenticated, anon;
grant execute on function public.api_cheque_save(jsonb) to authenticated, anon;
grant execute on function public.api_cheque_status(uuid, text, uuid) to authenticated, anon;
