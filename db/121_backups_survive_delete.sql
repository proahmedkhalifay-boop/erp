-- db/121_backups_survive_delete.sql
-- النسخ الاحتياطية تفضل موجودة بعد حذف المحل (أرشيف على مستوى المالك)
-- السبب: backups.store_id كان FK ON DELETE CASCADE، ودالة حذف المحل كانت بتمسح كل جدول فيه store_id — فالنسخ كانت تروح مع المحل.

-- ١) العمود يبقى nullable + الحذف يعمل set null بدل cascade
alter table public.backups alter column store_id drop not null;
alter table public.backups drop constraint if exists backups_store_id_fkey;
alter table public.backups add constraint backups_store_id_fkey
  foreign key (store_id) references public.stores(id) on delete set null;

-- حذف مستخدم ما يمسحش نسخه
alter table public.backups drop constraint if exists backups_user_id_fkey;
alter table public.backups add constraint backups_user_id_fkey
  foreign key (user_id) references public.app_users(id) on delete set null;

-- ٢) حقول تعريف المحل جوّه النسخة نفسها (تفضل بعد الحذف)
alter table public.backups add column if not exists store_code text;
alter table public.backups add column if not exists store_name text;
alter table public.backups add column if not exists orphaned_at timestamptz;
create index if not exists backups_orphan_idx on public.backups (orphaned_at desc) where store_id is null;

update public.backups b
   set store_code = coalesce(b.store_code, s.code),
       store_name = coalesce(b.store_name, s.name)
  from public.stores s
 where s.id = b.store_id and (b.store_code is null or b.store_name is null);

-- ٣) تريجر أرشفة: يشتغل حتى لو حد حذف المحل بـ delete مباشر (زي اللي حصل قبل كده)
create or replace function public._backup_archive_on_store_delete() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  update public.backups
     set store_code  = coalesce(store_code, old.code),
         store_name  = coalesce(store_name, old.name),
         orphaned_at = coalesce(orphaned_at, now())
   where store_id = old.id;
  return old;
end $$;

drop trigger if exists trg_backup_archive_on_store_delete on public.stores;
create trigger trg_backup_archive_on_store_delete
  before delete on public.stores
  for each row execute function public._backup_archive_on_store_delete();

-- ٤) دالة حذف المحل: تستثني جدول النسخ من المسح
create or replace function public.api_admin_store_delete(p_store uuid, p_code text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v public.stores; t record; v_pass int; n int; v_left jsonb := '{}'::jsonb; v_rows bigint := 0; x bigint;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  select * into v from public.stores where id = p_store and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'المحل مش موجود'); end if;
  if lower(trim(coalesce(p_code,''))) <> lower(trim(v.code)) then
    return jsonb_build_object('ok', false, 'error', 'code_mismatch', 'message', 'كود المحل اللي كتبته مش مطابق');
  end if;

  -- أرشفة نسخ المحل قبل أي حذف (تفضل موجودة باسمه وكوده)
  update public.backups
     set store_code = coalesce(store_code, v.code),
         store_name = coalesce(store_name, v.name),
         orphaned_at = coalesce(orphaned_at, now())
   where store_id = p_store;

  -- ٣ دورات: الأولاد قبل الآباء، وأي قيد علاقات بيتحل في الدورة اللي بعدها
  for v_pass in 1..3 loop
    for t in select c.table_name from information_schema.columns c
              where c.table_schema = 'public' and c.column_name = 'store_id'
                and c.table_name not in ('stores', 'backups')
              order by c.table_name loop
      begin
        execute format('delete from public.%I where store_id = $1', t.table_name) using p_store;
        get diagnostics x = row_count; v_rows := v_rows + x;
      exception when others then null;
      end;
    end loop;
  end loop;

  delete from public.stores where id = p_store;

  -- فحص الصفوف اليتيمة (النسخ مستثناة لأنها بتبقى أرشيف)
  for t in select c.table_name from information_schema.columns c
            where c.table_schema = 'public' and c.column_name = 'store_id'
              and c.table_name not in ('stores', 'backups')
            order by c.table_name loop
    execute format('select count(*) from public.%I where store_id = $1', t.table_name) into n using p_store;
    if n > 0 then v_left := v_left || jsonb_build_object(t.table_name, n); end if;
  end loop;

  insert into public.platform_events(action, store_ref, store_name, by_user, detail)
  values ('store_delete', v.code, v.name, public.current_user_id(),
          jsonb_build_object('rows_deleted', v_rows, 'leftovers', v_left,
                             'backups_archived', (select count(*) from public.backups where store_id is null and store_code = v.code),
                             'users', (select count(*) from public.app_users where store_id = p_store)));
  return jsonb_build_object('ok', true, 'deleted', v.code, 'rows_deleted', v_rows, 'leftovers', v_left,
                            'backups_archived', (select count(*) from public.backups where store_id is null and store_code = v.code));
end $function$;

-- ٥) النسخة التلقائية تسجّل كود واسم المحل معاها
create or replace function public.api_backup_daily(p_force boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_store uuid := public.current_store();
  v_cfg jsonb := coalesce((select settings from public.screen_settings where store_id = v_store and screen = 'backup'), '{}'::jsonb);
  v_keep int := greatest(1, coalesce((v_cfg->>'keep')::int, 30));
  v_on boolean := coalesce((v_cfg->>'auto')::boolean, true);
  v_bk jsonb; v_id uuid; v_last timestamptz; v_code text; v_name text;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if not (public.can_manage() or public.is_super()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمدير فقط');
  end if;
  select code, name into v_code, v_name from public.stores where id = v_store;

  select max(created_at) into v_last from public.backups
   where store_id = v_store and kind in ('auto', 'auto_daily');
  if not p_force then
    if not v_on then return jsonb_build_object('ok', true, 'skipped', 'off'); end if;
    if v_last is not null and v_last > now() - interval '24 hours' then
      return jsonb_build_object('ok', true, 'skipped', 'fresh', 'last', v_last);
    end if;
  end if;

  v_bk := public.api_backup_store(v_store);
  if v_bk is null or not coalesce((v_bk->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'backup_failed', 'message', 'تعذر إنشاء النسخة');
  end if;

  insert into public.backups(store_id, kind, size_bytes, payload, user_id, store_code, store_name)
  values (v_store, case when p_force then 'manual' else 'auto_daily' end, length(v_bk::text), v_bk,
          public.current_user_id(), v_code, v_name)
  returning id into v_id;

  -- الاحتفاظ بآخر ٣٠ نسخة تلقائية للمحل
  delete from public.backups b
   where b.store_id = v_store and b.kind in ('auto', 'auto_daily')
     and b.id not in (
       select id from public.backups
        where store_id = v_store and kind in ('auto', 'auto_daily')
        order by created_at desc limit v_keep);

  return jsonb_build_object('ok', true, 'id', v_id, 'created', true,
                            'kind', case when p_force then 'manual' else 'auto_daily' end, 'keep', v_keep);
end $function$;

-- ٦) قائمة النسخ: ترجّع كمان أرشيف نسخ المحلات المحذوفة (للمالك)
create or replace function public.api_backup_list()
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_store uuid := public.current_store(); v_rows jsonb; v_arch jsonb := '[]'::jsonb;
        v_last timestamptz; v_count int;
begin
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes) order by created_at desc), '[]'::jsonb)
    into v_rows from public.backups where store_id = v_store;
  select max(created_at) into v_last from public.backups where store_id = v_store and kind in ('auto','auto_daily');
  select count(*) into v_count from public.backups where store_id = v_store and kind in ('auto','auto_daily');

  if public.is_super() then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_arch from (
      select jsonb_build_object('id', id, 'kind', kind, 'created_at', created_at, 'size_bytes', size_bytes,
                                'store_code', store_code, 'store_name', store_name, 'orphaned_at', orphaned_at) as x
        from public.backups where store_id is null
       order by created_at desc limit 100) s;
  end if;

  return jsonb_build_object('ok', true, 'rows', v_rows, 'last_auto', v_last, 'auto_count', v_count, 'archived', v_arch);
end $function$;

-- ٧) تنزيل نسخة: المالك يقدر ينزّل نسخة محل محذوف
create or replace function public.api_backup_get(p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_store uuid := public.current_store(); v_payload jsonb;
begin
  if not (public.can_manage() or public.is_super()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح');
  end if;
  if v_store is null and not public.is_super() then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select payload into v_payload from public.backups
   where id = p_id
     and (store_id = v_store or (store_id is null and public.is_super()));
  if v_payload is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return v_payload;
end $function$;

-- ٨) استعادة نسخة بالمعرّف (بتشتغل على نسخ المحلات المحذوفة كمان)
create or replace function public.api_backup_restore_id(p_id uuid, p_code text, p_name text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_payload jsonb;
begin
  if not public.is_super() then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط'); end if;
  select payload into v_payload from public.backups where id = p_id;
  if v_payload is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return public.api_restore_store(v_payload, p_code, p_name);
end $function$;
