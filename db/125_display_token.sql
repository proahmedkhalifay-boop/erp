-- db/125_display_token.sql
-- شاشة العميل على جهاز تاني: توكن قصير بدل معرّف المحل
create table if not exists public.display_tokens (
  token       text primary key,
  store_id    uuid not null references public.stores(id) on delete cascade,
  label       text,
  created_at  timestamptz not null default now(),
  created_by  uuid,
  expires_at  timestamptz not null
);
create index if not exists display_tokens_store_idx on public.display_tokens(store_id, expires_at desc);
alter table public.display_tokens enable row level security;
-- مفيش سياسات: الوصول بس عبر الدوال (توكن = مفتاح)

create or replace function public.api_display_token_new(p_hours int default 8)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_store uuid := public.current_store(); v_token text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.can_write_sales() or public.can_manage() or public.is_super()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  -- نضف المنتهي والقديم لنفس المحل
  delete from public.display_tokens where store_id = v_store and (expires_at < now() or created_at < now() - interval '30 days');
  v_token := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.display_tokens(token, store_id, created_by, expires_at)
  values (v_token, v_store, public.current_user_id(), now() + make_interval(hours => greatest(1, least(coalesce(p_hours, 8), 72))));
  return jsonb_build_object('ok', true, 'token', v_token, 'expires_at', now() + make_interval(hours => greatest(1, least(coalesce(p_hours, 8), 72))));
end $function$;

create or replace function public.api_display_pull(p_token text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_store uuid; v_exp timestamptz; v_payload jsonb;
begin
  if coalesce(trim(p_token), '') = '' then return jsonb_build_object('ok', false, 'error', 'no_token'); end if;
  select store_id, expires_at into v_store, v_exp from public.display_tokens where token = upper(trim(p_token));
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'bad_token'); end if;
  if v_exp < now() then return jsonb_build_object('ok', false, 'error', 'expired', 'message', 'التوكن انتهى — اعمل واحد جديد من الكاشير'); end if;
  select payload into v_payload from public.display_state where store_id = v_store;
  return jsonb_build_object('ok', true, 'payload', v_payload,
    'store_name', (select name from public.stores where id = v_store));
end $function$;

grant execute on function public.api_display_pull(text) to anon, authenticated;
grant execute on function public.api_display_token_new(int) to authenticated;

-- سدّ الطريق القديم: معرّف المحل لوحده مبقاش يكفي
create or replace function public.api_display_get(p_store uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
begin
  return jsonb_build_object('ok', false, 'error', 'token_required',
    'message', 'شاشة العميل بقت محتاجة توكن من الكاشير — معرّف المحل لوحده مش كفاية');
end $function$;
