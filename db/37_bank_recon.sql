-- 37: تسوية بنكية — تعليم حركات البنك كمتطابقة مع كشف البنك
alter table public.cash_movements add column if not exists reconciled_at timestamptz;
alter table public.cash_movements add column if not exists reconciled_by uuid references public.app_users(id);

create or replace function public.api_bank_reconcile(p_ids uuid[], p_statement_total numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_count int;
begin
  if v_store is null or not (public.can_manage() or public.has_perm('cash.vouchers')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  update public.cash_movements set reconciled_at = now(), reconciled_by = public.current_user_id(),
    note = coalesce(note, '') || case when p_note is null then '' else ' | ' || p_note end
   where store_id = v_store and id = any(p_ids) and account = 'bank' and reconciled_at is null;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'matched', v_count);
end $$;

grant execute on function public.api_bank_reconcile to authenticated;
