-- 106: الأدمن الأعلى يقدر يختار «المحل الحالي» — السياق بيتحفظ على الجلسة نفسها
-- (كل الدوال وRLS بتقرا current_store() من sessions.store_id، فالتغيير لازم يكون على الجلسة مش في المتصفح بس)
create or replace function public.api_admin_switch_store(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare v_store jsonb; v_whs jsonb;
begin
  if not public.is_super() then
    return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'للمالك فقط');
  end if;
  update public.sessions
     set store_id = p_store, warehouse_id = null
   where token = public.current_token();
  if p_store is null then
    return jsonb_build_object('ok', true, 'store', null, 'warehouses', '[]'::jsonb);
  end if;
  select jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name)
    into v_store
    from public.stores s where s.id = p_store and s.deleted_at is null;
  if v_store is null then
    return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'المحل مش موجود');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by (w.kind <> 'main'), w.name), '[]'::jsonb)
    into v_whs from public.warehouses w where w.store_id = p_store;
  return jsonb_build_object('ok', true, 'store', v_store, 'warehouses', v_whs);
end $fn$;
