-- 35: تقريب الفكة + أصناف بديلة + اعتماد أوامر الشراء + مرفقات المستندات
alter table public.store_settings add column if not exists cash_round_to numeric default 0;
alter table public.items add column if not exists substitute_ids uuid[];

create or replace function public.api_po_approve(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid := public.current_store(); v_status text;
begin
  if v_store is null or not (public.can_manage() or public.has_perm('purchases.create')) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select status into v_status from public.purchase_orders where id = p_id and store_id = v_store;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_status not in ('draft','pending') then
    return jsonb_build_object('ok', false, 'error', 'bad_status', 'message', 'الأمر مش في انتظار الاعتماد');
  end if;
  update public.purchase_orders set status = 'confirmed', updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'status', 'confirmed');
end $$;

-- مرفقات المستندات (صورة/PDF صغيرة كـ data URL)
create table if not exists public.doc_attachments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  doc_table text not null,
  doc_id uuid not null,
  filename text,
  mime_type text,
  byte_size int,
  data_url text,
  note text,
  user_id uuid references public.app_users(id),
  created_at timestamptz not null default now()
);
create index if not exists doc_attachments_idx on public.doc_attachments(store_id, doc_table, doc_id);

alter table public.doc_attachments enable row level security;
drop policy if exists doc_att_read on public.doc_attachments;
create policy doc_att_read on public.doc_attachments for select using (
  public.is_super() or store_id = public.current_store());
drop policy if exists doc_att_write on public.doc_attachments;
create policy doc_att_write on public.doc_attachments for all using (
  public.is_super() or (store_id = public.current_store() and (public.can_write_stock() or public.can_write_sales())));

grant execute on function public.api_po_approve to authenticated;
