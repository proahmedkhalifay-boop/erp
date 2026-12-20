-- 58: ترحيل فرق الجرد على القيود (زيادة مخزون = إيراد آخر، عجز = مصروف)
do $$ begin
  if exists (select 1 from pg_proc where proname='api_stocktake_approve' and pronamespace='public'::regnamespace) then
    execute 'alter function public.api_stocktake_approve(uuid) rename to api_stocktake_approve_base';
  end if;
end $$;

create or replace function public.api_stocktake_approve(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; v_store uuid := public.current_store(); v_diff numeric; v_lines jsonb := '[]'::jsonb;
begin
  r := public.api_stocktake_approve_base(p_id);
  if coalesce((r->>'ok')::boolean,false) is not true then return r; end if;
  select coalesce(sum(diff_value),0) into v_diff from public.stocktake_items where stocktake_id = p_id;
  v_diff := round(coalesce(v_diff,0),2);
  if v_diff = 0 then return r; end if;
  if v_diff > 0 then
    v_lines := v_lines || jsonb_build_object('account','inventory','debit',v_diff,'memo','زيادة جرد');
    v_lines := v_lines || jsonb_build_object('account','other_income','credit',v_diff,'memo','فرق جرد بالزيادة');
  else
    v_lines := v_lines || jsonb_build_object('account','expense_default','debit',abs(v_diff),'memo','عجز جرد');
    v_lines := v_lines || jsonb_build_object('account','inventory','credit',abs(v_diff),'memo','نقص جرد');
  end if;
  perform public.ledger_post(v_store, current_date, 'stocktake', p_id, 'تسوية جرد', v_lines);
  return r;
end $$;
grant execute on function public.api_stocktake_approve(uuid) to authenticated;
