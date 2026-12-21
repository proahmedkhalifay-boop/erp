-- 110: بكِت الصور العامة (لوجو المحل وأي صورة في الإعدادات) — قراءة عامة، كتابة للمالك الأعلى فقط
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 3145728, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728,
  allowed_mime_types = array['image/png','image/jpeg','image/webp'];

drop policy if exists branding_insert on storage.objects;
create policy branding_insert on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'branding' and public.is_super());

drop policy if exists branding_update on storage.objects;
create policy branding_update on storage.objects for update to anon, authenticated
  using (bucket_id = 'branding' and public.is_super());

drop policy if exists branding_delete on storage.objects;
create policy branding_delete on storage.objects for delete to anon, authenticated
  using (bucket_id = 'branding' and public.is_super());

drop policy if exists branding_select on storage.objects;
create policy branding_select on storage.objects for select to anon, authenticated
  using (bucket_id = 'branding');
