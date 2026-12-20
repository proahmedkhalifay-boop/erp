-- 50: دالة التوكن الحالي (لإدارة الجلسات)
create or replace function public.current_token() returns uuid
language sql stable security definer set search_path = public as $$
  select nullif(coalesce(current_setting('request.headers', true)::json->>'x-store-token',''), '')::uuid;
$$;
grant execute on function public.current_token() to authenticated, anon;
