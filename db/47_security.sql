-- 47: أمان — حد لمحاولات الدخول، إدارة الجلسات، تحقق بخطوتين (TOTP)
create table if not exists public.login_attempts (
  id bigserial primary key,
  store_id uuid,
  username text,
  ok boolean not null default false,
  device text,
  at timestamptz not null default now()
);
create index if not exists login_attempts_idx on public.login_attempts(store_id, lower(username), at desc);
alter table public.login_attempts enable row level security;
drop policy if exists la_read on public.login_attempts;
create policy la_read on public.login_attempts for select using (
  public.is_super() or store_id = public.current_store());

alter table public.app_users add column if not exists twofa_secret text;
alter table public.app_users add column if not exists twofa_enabled boolean not null default false;

-- ---------- أدوات TOTP ----------
create or replace function public.base32_decode(p text) returns bytea
language plpgsql immutable as $$
declare
  v_alpha text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  v_clean text := upper(regexp_replace(coalesce(p,''), '[^A-Za-z2-7]', '', 'g'));
  v_bits text := ''; v_ch bytea := ''::bytea; v_i int; v_pos int; v_byte int; v_out bytea := ''::bytea;
begin
  for v_i in 1..length(v_clean) loop
    v_pos := position(substr(v_clean, v_i, 1) in v_alpha) - 1;
    if v_pos < 0 then continue; end if;
    v_bits := v_bits || lpad(v_pos::bit(5)::text, 5, '0');
  end loop;
  for v_i in 1..(length(v_bits) / 8) loop
    v_byte := ('x' || lpad(to_hex(('B' || substr(v_bits, (v_i-1)*8 + 1, 8))::bit(8)::int), 2, '0'))::bit(8)::int;
    v_out := v_out || set_byte('\x00'::bytea, 0, v_byte);
  end loop;
  return v_out;
end $$;

create or replace function public.totp_at(p_secret text, p_step bigint) returns text
language plpgsql set search_path = public, extensions as $$
declare
  v_key bytea := public.base32_decode(p_secret);
  v_msg bytea := set_byte(set_byte(set_byte(set_byte(set_byte(set_byte(set_byte(set_byte('\x0000000000000000'::bytea,
      0, ((p_step >> 56) & 255)::int), 1, ((p_step >> 48) & 255)::int), 2, ((p_step >> 40) & 255)::int),
      3, ((p_step >> 32) & 255)::int), 4, ((p_step >> 24) & 255)::int), 5, ((p_step >> 16) & 255)::int),
      6, ((p_step >> 8) & 255)::int), 7, (p_step & 255)::int);
  v_hash bytea := hmac(v_msg, v_key, 'sha1');
  v_off int := get_byte(v_hash, 19) & 15;
  v_bin bigint;
begin
  v_bin := ((get_byte(v_hash, v_off) & 127)::bigint << 24) | (get_byte(v_hash, v_off+1)::bigint << 16)
         | (get_byte(v_hash, v_off+2)::bigint << 8) | get_byte(v_hash, v_off+3)::bigint;
  return lpad((v_bin % 1000000)::text, 6, '0');
end $$;

create or replace function public.totp_verify(p_secret text, p_code text) returns boolean
language plpgsql set search_path = public, extensions as $$
declare v_step bigint := floor(extract(epoch from now()) / 30)::bigint;
begin
  if p_secret is null or coalesce(trim(p_code),'') = '' then return false; end if;
  return trim(p_code) in (public.totp_at(p_secret, v_step - 1), public.totp_at(p_secret, v_step), public.totp_at(p_secret, v_step + 1));
end $$;

-- ---------- الدخول مع حد المحاولات + 2FA ----------
create or replace function public.api_login(
  p_store_code text, p_username text, p_password text, p_device text default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_store public.stores; v_user public.app_users; v_token uuid; v_wh jsonb;
  v_fails int; v_max int := 5;
begin
  select * into v_store from public.stores
   where lower(code) = lower(trim(p_store_code)) and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'store_not_found', 'message', 'كود المحل غير صحيح');
  end if;
  if v_store.status = 'suspended' then
    return jsonb_build_object('ok', false, 'error', 'store_suspended', 'message', 'المحل موقوف — تواصل مع الإدارة');
  end if;

  select count(*) into v_fails from public.login_attempts
   where store_id = v_store.id and lower(username) = lower(trim(p_username))
     and ok = false and at > now() - interval '15 minutes';
  if v_fails >= v_max then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts',
      'message', 'محاولات دخول كتير غلط — استنى ١٥ دقيقة أو كلّم مدير المحل');
  end if;

  select * into v_user from public.app_users
   where store_id = v_store.id and lower(username) = lower(trim(p_username)) and deleted_at is null;
  if not found or v_user.password_hash <> crypt(p_password, v_user.password_hash) then
    insert into public.login_attempts(store_id, username, ok, device) values (v_store.id, trim(p_username), false, p_device);
    return jsonb_build_object('ok', false, 'error', 'bad_credentials', 'message', 'اسم المستخدم أو كلمة السر غير صحيحة');
  end if;
  if not v_user.active then
    return jsonb_build_object('ok', false, 'error', 'user_inactive', 'message', 'المستخدم موقوف');
  end if;

  if v_user.twofa_enabled then
    if coalesce(trim(p_code),'') = '' then
      return jsonb_build_object('ok', false, 'error', 'need_2fa', 'message', 'اكتب كود التحقق من تطبيق المصادقة');
    end if;
    if not public.totp_verify(v_user.twofa_secret, p_code) then
      insert into public.login_attempts(store_id, username, ok, device) values (v_store.id, trim(p_username), false, p_device);
      return jsonb_build_object('ok', false, 'error', 'bad_2fa', 'message', 'كود التحقق غلط');
    end if;
  end if;

  insert into public.login_attempts(store_id, username, ok, device) values (v_store.id, trim(p_username), true, p_device);
  delete from public.login_attempts where at < now() - interval '30 days';

  insert into public.sessions(user_id, store_id, device)
  values (v_user.id, v_store.id, p_device) returning token into v_token;
  update public.app_users set last_login_at = now() where id = v_user.id;

  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'kind', w.kind) order by w.created_at), '[]'::jsonb)
    into v_wh from public.warehouses w
   where w.store_id = v_store.id and w.deleted_at is null and w.active;

  return jsonb_build_object('ok', true, 'token', v_token,
    'user', jsonb_build_object('id', v_user.id, 'username', v_user.username, 'full_name', v_user.full_name,
                               'role', v_user.role, 'permissions', v_user.permissions,
                               'twofa_enabled', v_user.twofa_enabled),
    'store', jsonb_build_object('id', v_store.id, 'code', v_store.code, 'name', v_store.name,
                                'status', v_store.status, 'max_users', v_store.max_users,
                                'max_warehouses', v_store.max_warehouses),
    'warehouses', v_wh);
end $$;

-- ---------- الجلسات ----------
create or replace function public.api_sessions_list()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_user uuid := public.current_user_id(); v_store uuid := public.current_store(); v_rows jsonb;
begin
  if v_user is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('token', s.token, 'device', s.device, 'created_at', s.created_at,
      'expires_at', s.expires_at, 'username', u.username, 'full_name', u.full_name,
      'current', s.token = public.current_token()) order by s.created_at desc), '[]'::jsonb)
    into v_rows
    from public.sessions s join public.app_users u on u.id = s.user_id
   where s.store_id = v_store and s.expires_at > now()
     and (public.can_manage() or s.user_id = v_user);
  return jsonb_build_object('ok', true, 'rows', v_rows);
end $$;
grant execute on function public.api_sessions_list() to authenticated;

create or replace function public.api_session_revoke(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_uid uuid;
begin
  select user_id into v_uid from public.sessions where token = p_token and store_id = v_store;
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_uid <> public.current_user_id() and not public.can_manage() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'مش مسموح');
  end if;
  delete from public.sessions where token = p_token;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.api_session_revoke(uuid) to authenticated;

create or replace function public.api_session_revoke_others()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_store uuid := public.current_store(); v_n int;
begin
  delete from public.sessions where store_id = v_store and user_id = public.current_user_id()
     and token <> public.current_token();
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'revoked', v_n);
end $$;
grant execute on function public.api_session_revoke_others() to authenticated;

-- ---------- التحقق بخطوتين ----------
create or replace function public.api_2fa_setup()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := public.current_user_id(); v_secret text; v_user public.app_users;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select * into v_user from public.app_users where id = v_uid;
  v_secret := upper(encode(gen_random_bytes(10), 'base64'));
  v_secret := regexp_replace(v_secret, '[^A-Z2-7]', '', 'g');
  v_secret := rpad(substr(v_secret, 1, 16), 16, 'A');
  update public.app_users set twofa_secret = v_secret where id = v_uid;
  return jsonb_build_object('ok', true, 'secret', v_secret,
    'otpauth', 'otpauth://totp/' || coalesce((select code from public.stores where id = v_user.store_id),'ERP') || ':' || v_user.username
      || '?secret=' || v_secret || '&issuer=ERP');
end $$;
grant execute on function public.api_2fa_setup() to authenticated;

create or replace function public.api_2fa_enable(p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := public.current_user_id(); v_secret text;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select twofa_secret into v_secret from public.app_users where id = v_uid;
  if v_secret is null then return jsonb_build_object('ok', false, 'error', 'no_secret', 'message', 'ابدأ الإعداد الأول'); end if;
  if not public.totp_verify(v_secret, p_code) then
    return jsonb_build_object('ok', false, 'error', 'bad_code', 'message', 'الكود غلط — جرّب الكود اللي في التطبيق دلوقتي');
  end if;
  update public.app_users set twofa_enabled = true where id = v_uid;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.api_2fa_enable(text) to authenticated;

create or replace function public.api_2fa_disable(p_password text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := public.current_user_id(); v_user public.app_users;
begin
  select * into v_user from public.app_users where id = v_uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if v_user.password_hash <> crypt(p_password, v_user.password_hash) then
    return jsonb_build_object('ok', false, 'error', 'bad_password', 'message', 'كلمة السر غلط');
  end if;
  update public.app_users set twofa_enabled = false, twofa_secret = null where id = v_uid;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.api_2fa_disable(text) to authenticated;
