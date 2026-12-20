-- 40: حالة شاشة العميل (تشتغل على جهاز تاني عبر السحابة)
create table if not exists public.display_state (
  store_id uuid primary key references public.stores(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.display_state enable row level security;
drop policy if exists disp_read on public.display_state;
create policy disp_read on public.display_state for select using (true);
drop policy if exists disp_write on public.display_state;
create policy disp_write on public.display_state for all using (true) with check (true);
