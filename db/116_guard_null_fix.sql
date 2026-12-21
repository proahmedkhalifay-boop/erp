-- 116: (أ) current_store مايفشلش لو الهيدر مش موجود  (ب) حارس is_super/or same store بمقارنة آمنة ضد NULL
create or replace function public.current_store()
returns uuid language sql stable security definer set search_path to 'public' as $$
  select s.store_id from public.sessions s
  where s.token = nullif(
          (case when coalesce(current_setting('request.headers', true), '') = '' then null
                else (current_setting('request.headers', true))::json end) ->> 'x-store-token', ''
        )::uuid
    and s.expires_at > now()
$$;

create or replace function public.api_ledger_missing(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_store uuid := coalesce(p_store, public.current_store()); v jsonb;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.is_super() or (public.current_store() is not null and v_store = public.current_store())) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select jsonb_build_object(
    'sales', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'no', s.invoice_no, 'date', s.sale_date::date, 'total', s.total) order by s.sale_date)
        from sales s where s.store_id = v_store and s.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = s.id)), '[]'::jsonb),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'no', p.invoice_no, 'date', p.purchase_date::date, 'total', p.total) order by p.purchase_date)
        from purchases p where p.store_id = v_store and p.status = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = p.id)), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'date', r.return_date::date, 'total', r.total) order by r.return_date)
        from returns r where r.store_id = v_store and coalesce(r.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = r.id)), '[]'::jsonb),
    'vouchers', coalesce((select jsonb_agg(jsonb_build_object('id', vc.id, 'no', vc.voucher_no, 'kind', vc.kind, 'date', vc.voucher_date::date, 'total', vc.amount) order by vc.voucher_date)
        from vouchers vc where vc.store_id = v_store and coalesce(vc.status,'posted') = 'posted'
          and not exists(select 1 from journal_entries j where j.store_id = v_store and j.source_id = vc.id)), '[]'::jsonb)
  ) into v;
  return jsonb_build_object('ok', true, 'missing', v);
end $$;
revoke all on function public.api_ledger_missing(uuid) from anon;
grant execute on function public.api_ledger_missing(uuid) to authenticated;

-- نفس ثغرة NULL في api_display_get (المرجع اللي اتاخد منه الحارس)
create or replace function public.api_display_get(p_store uuid)
returns jsonb language plpgsql security definer set search_path = 'public' as $$
begin
  if p_store is null then return jsonb_build_object('ok', false); end if;
  if not (public.is_super() or (public.current_store() is not null and p_store = public.current_store())) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  return coalesce(
    (select jsonb_build_object('ok', true, 'payload', d.payload, 'updated_at', d.updated_at)
       from public.display_state d where d.store_id = p_store limit 1),
    jsonb_build_object('ok', false));
end $$;
