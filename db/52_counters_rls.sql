-- 52: تأمين جدول العدادات (counters) — كان RLS مقفول ومتاح للـanon
alter table public.counters enable row level security;
drop policy if exists counters_rw on public.counters;
create policy counters_rw on public.counters for all
  using (store_id = public.current_store())
  with check (store_id = public.current_store());
revoke all on public.counters from anon;
