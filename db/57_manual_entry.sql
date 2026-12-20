-- 57: قيد يدوي (للمدير فقط) — يستخدم نفس محرّك الترحيل
create or replace function public.api_manual_entry(p_date date, p_memo text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_id uuid;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not public.can_manage() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط'); end if;
  begin
    v_id := public.ledger_post(v_store, coalesce(p_date, current_date), 'manual', null, p_memo, p_lines);
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'ledger', 'message', SQLERRM);
  end;
  return jsonb_build_object('ok', true, 'entry_id', v_id);
end $$;
grant execute on function public.api_manual_entry(date, text, jsonb) to authenticated;
