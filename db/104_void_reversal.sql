-- 104: إلغاء المستند كان بيمسح الحركة من المخزن والخزينة بس بيسيب القيد المحاسبي
--  النتيجة: الفاتورة الملغية تختفي من تقارير المبيعات وتفضل موجودة في ميزان المراجعة/الأرباح،
--  ورصيد العميل من التقارير يختلف عن رصيده من القيود. وكمان كان ينفع تلغي مستند داخل فترة مقفولة.
create or replace function public.api_doc_void(p_type text, p_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare v_store uuid := public.current_store(); v_status text; v_date date; v_src text[]; v_sale uuid;
begin
  if not public.has_perm('docs.edit') then return jsonb_build_object('ok', false, 'error', 'forbidden', 'message', 'غير مسموح بتعديل أو إلغاء المستندات'); end if;
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_type in ('sales','returns','vouchers') then
    if not public.can_write_sales() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  elsif p_type = 'purchases' then
    if not public.can_write_stock() then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  else
    return jsonb_build_object('ok', false, 'error', 'bad_type');
  end if;

  execute format('select status from public.%I where id = $1 and store_id = $2', p_type)
    into v_status using p_id, v_store;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_status = 'void' then return jsonb_build_object('ok', true, 'already', true); end if;

  -- تاريخ المستند: ممنوع إلغاء مستند جوه فترة مقفولة (أرقامها اتقفلت خلاص)
  if p_type = 'sales' then
    select sale_date::date into v_date from public.sales where id = p_id and store_id = v_store;
    v_src := array['sale'];
  elsif p_type = 'purchases' then
    select purchase_date::date into v_date from public.purchases where id = p_id and store_id = v_store;
    v_src := array['purchase'];
  elsif p_type = 'returns' then
    select return_date::date into v_date from public.returns where id = p_id and store_id = v_store;
    v_src := array['return_sale','return_purchase'];
  else
    select voucher_date into v_date from public.vouchers where id = p_id and store_id = v_store;
    v_src := array['voucher'];
  end if;
  if v_date is not null and public.date_in_closed_period(v_store, v_date) then
    return jsonb_build_object('ok', false, 'error', 'period_closed',
      'message', 'المستند ده جوه فترة مقفولة — مينفعش يتلغي. افتح الفترة الأول');
  end if;

  -- فاتورة بيع عليها مرتجع: لازم يتلغي المرتجع الأول (وإلا يفضل مربوط بفاتورة ملغية)
  if p_type = 'sales' then
    if exists (select 1 from public.returns r where r.store_id = v_store and r.sale_id = p_id and r.status <> 'void') then
      return jsonb_build_object('ok', false, 'error', 'has_returns',
        'message', 'الفاتورة دي عليها مرتجع — الغي المرتجع الأول وبعدين الغي الفاتورة');
    end if;
    delete from public.sale_payments where store_id = v_store and sale_id = p_id;
  end if;

  -- القيد المحاسبي: يتشال مع الحركة (كان بيفضل موجود ويلخبط التقارير)
  delete from public.journal_lines where store_id = v_store and entry_id in (
    select id from public.journal_entries
     where store_id = v_store and source = any(v_src) and source_id = p_id);
  delete from public.journal_entries
   where store_id = v_store and source = any(v_src) and source_id = p_id;

  delete from public.stock_moves where store_id = v_store and ref_table = p_type and ref_id = p_id;
  delete from public.cash_movements where store_id = v_store and ref_table = p_type and ref_id = p_id;
  perform public.recalc_item_stock(v_store);
  execute format('update public.%I set status = ''void'', void_reason = $1, voided_at = now() where id = $2 and store_id = $3', p_type)
    using coalesce(nullif(trim(p_reason), ''), 'إلغاء'), p_id, v_store;
  return jsonb_build_object('ok', true);
end $fn$;
