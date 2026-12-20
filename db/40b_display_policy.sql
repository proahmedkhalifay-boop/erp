drop policy if exists disp_write on public.display_state;
create policy disp_write on public.display_state for all using (
  store_id = public.current_store()) with check (store_id = public.current_store());
