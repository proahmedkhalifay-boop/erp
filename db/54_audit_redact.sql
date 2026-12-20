CREATE OR REPLACE FUNCTION public.audit_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_store uuid; v_row text; v_before jsonb; v_after jsonb; v_user uuid;
        v_secret text[] := array['password_hash','pin_hash','twofa_secret','code'];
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
  -- مايتخزنش أي سر في السجل: نشيل مفاتيح الباسورد والأسرار وأكواد الاستعادة
  if v_before is not null then v_before := v_before - v_secret; end if;
  if v_after  is not null then v_after  := v_after  - v_secret; end if;
  v_row := coalesce(v_after->>'id', v_before->>'id');
  begin
    insert into public.audit_log(store_id, user_id, action, table_name, row_id, before, after)
    values (v_store, v_user, tg_op, tg_table_name, v_row, v_before, v_after);
  exception when others then null;
  end;
  return coalesce(new, old);
end $function$;
