-- 38c: current_user_id آمن لو مفيش هيدر (ميجيش على الاستعلامات الداخلية)
create or replace function public.current_user_id()
returns uuid language sql stable security definer set search_path = public, extensions as $$
  select s.user_id from public.sessions s
  where s.token = nullif(
          case when coalesce(current_setting('request.headers', true), '') = '' then null
               else (current_setting('request.headers', true)::json->>'x-store-token') end, '')::uuid
    and s.expires_at > now()
$$;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_store uuid; v_row text; v_before jsonb; v_after jsonb; v_user uuid;
begin
  begin
    v_user := public.current_user_id();
  exception when others then v_user := null;
  end;
  begin
    v_store := coalesce(
      case when tg_op <> 'DELETE' then (to_jsonb(new)->>'store_id')::uuid else null end,
      case when tg_op <> 'INSERT' then (to_jsonb(old)->>'store_id')::uuid else null end);
  exception when others then v_store := null;
  end;
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;
  v_row := coalesce(v_after->>'id', v_before->>'id');
  begin
    insert into public.audit_log(store_id, user_id, action, table_name, row_id, before, after)
    values (v_store, v_user, tg_op, tg_table_name, v_row, v_before, v_after);
  exception when others then null;  -- السجل مايوقفش العملية أبدًا
  end;
  return coalesce(new, old);
end $$;
