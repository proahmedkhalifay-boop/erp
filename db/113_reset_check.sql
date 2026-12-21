-- 113: فحص تعارض/اتساق قبل التصفير — بتحذير المستخدم قبل ما يأكد
create or replace function public.api_store_reset_check(p_scopes text[], p_store uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare
  v_store uuid;
  v_warn jsonb := '[]'::jsonb;
  b_all bool; b_sales bool; b_purch bool; b_cash bool; b_rec bool; b_pay bool;
  b_acc bool; b_journal bool; b_parties bool; b_items bool; b_hr bool; b_open bool; b_wh bool;
  n_sales int; n_purch int; n_cash numeric; n_vouch int; n_cust int; n_items int; n_je int; n_open numeric;
begin
  if public.is_super() then
    v_store := p_store;
  else
    v_store := public.current_store();
    if v_store is null or not public.can_manage() then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
  end if;
  if v_store is null then return jsonb_build_object('ok', false, 'error', 'no_store'); end if;
  if p_scopes is null or array_length(p_scopes, 1) is null then
    return jsonb_build_object('ok', true, 'warnings', '[]'::jsonb);
  end if;

  b_all := 'everything' = any (p_scopes);
  b_sales := b_all or 'sales' = any (p_scopes);
  b_purch := b_all or 'purchases' = any (p_scopes);
  b_cash := b_all or 'd_cash' = any (p_scopes) or 'finance' = any (p_scopes);
  b_rec := b_all or 'd_receipts' = any (p_scopes) or 'finance' = any (p_scopes);
  b_pay := b_all or 'd_payments' = any (p_scopes) or 'finance' = any (p_scopes);
  b_acc := b_all or 'd_accounts' = any (p_scopes) or 'finance' = any (p_scopes);
  b_journal := b_all or 'd_journal' = any (p_scopes) or 'finance' = any (p_scopes);
  b_parties := b_all or 'parties' = any (p_scopes);
  b_items := b_all or 'inventory' = any (p_scopes) or 'd_items' = any (p_scopes);
  b_hr := b_all or 'hr' = any (p_scopes);
  b_open := b_all or 'd_opening' = any (p_scopes);
  b_wh := b_all or 'd_warehouses' = any (p_scopes);

  select count(*), coalesce(sum(paid),0) into n_sales, n_cash from public.sales where store_id = v_store;
  select count(*) into n_purch from public.purchases where store_id = v_store;
  select count(*) into n_vouch from public.vouchers where store_id = v_store;
  select count(*) into n_cust from public.customers where store_id = v_store;
  select count(*) into n_items from public.items where store_id = v_store;
  select count(*) into n_je from public.journal_entries where store_id = v_store;
  select coalesce(sum(opening_balance),0) into n_open from public.accounts where store_id = v_store;
  select coalesce(sum(amount),0) into n_cash from public.cash_movements where store_id = v_store;

  -- (١) تصفير الخزينة/السندات مع إبقاء الفواتير
  if (b_cash or b_rec or b_pay) and not b_sales and n_sales > 0 then
    v_warn := v_warn || jsonb_build_object('level', 'warn', 'code', 'cash_without_sales',
      'message', 'فيه ' || n_sales || ' فاتورة بيع هتفضل موجودة، لكن حركات الخزينة/السندات المرتبطة بيها هتتمسح. يعني تقرير المبيعات هيقول إن فيه مبالغ محصّلة، والخزينة هتبان أقل — الأرقام مش هتتطابق.');
  end if;
  -- (٢) تصفير المبيعات/المشتريات مع إبقاء حركات الخزينة
  if (b_sales or b_purch) and not b_cash then
    v_warn := v_warn || jsonb_build_object('level', 'warn', 'code', 'sales_without_cash',
      'message', 'حركات الخزينة المرتبطة بالفواتير هتفضل موجودة من غير فواتيرها — الخزينة هتبان فيها فلوس مش مرتبطة بمبيعات.');
  end if;
  -- (٣) تصفير القيود مع إبقاء الحركات
  if b_journal and not (b_cash or b_rec or b_pay) and n_je > 0 then
    v_warn := v_warn || jsonb_build_object('level', 'warn', 'code', 'journal_without_docs',
      'message', 'القيود المحاسبية (' || n_je || ') هتتمسح والحركات والسندات هتفضل موجودة — الميزان والقيود مش هيطابقوا الحركات.');
  end if;
  -- (٤) العملاء/الموردين مع إبقاء الفواتير (هيفشل أصلًا بالمفاتيح الأجنبية)
  if b_parties and not (b_sales and b_purch) and (n_sales > 0 or n_purch > 0) then
    v_warn := v_warn || jsonb_build_object('level', 'error', 'code', 'parties_with_docs',
      'message', 'مش هينفع تصفّر العملاء/الموردين وفيه ' || n_sales || ' فاتورة بيع و' || n_purch || ' فاتورة شراء — لازم تضيف «المبيعات» و«المشتريات» في التحديد.');
  end if;
  -- (٥) الأصناف مع إبقاء الفواتير
  if b_items and not (b_sales and b_purch) and (n_sales > 0 or n_purch > 0) then
    v_warn := v_warn || jsonb_build_object('level', 'error', 'code', 'items_with_docs',
      'message', 'مش هينفع تصفّر الأصناف وفيه فواتير بيع/شراء — لازم تضيف «المبيعات» و«المشتريات» في التحديد.');
  end if;
  -- (٦) المخازن مع إبقاء الأصناف
  if b_wh and not b_items and n_items > 0 then
    v_warn := v_warn || jsonb_build_object('level', 'error', 'code', 'warehouses_with_items',
      'message', 'مش هينفع تصفّر المخازن وفيه ' || n_items || ' صنف — لازم تضيف «المخزون» في التحديد.');
  end if;
  -- (٧) حذف الحسابات مع إبقاء السندات/الحركات
  if b_acc and not (b_cash and b_rec and b_pay) then
    v_warn := v_warn || jsonb_build_object('level', 'error', 'code', 'accounts_with_docs',
      'message', 'حذف الحسابات محتاج كمان «حركات الخزينة» و«سندات القبض» و«سندات الصرف» في نفس التحديد.');
  end if;
  -- (٨) المرتبات مع إبقاء حركات الخزينة
  if b_hr and not b_cash then
    v_warn := v_warn || jsonb_build_object('level', 'warn', 'code', 'hr_without_cash',
      'message', 'المرتبات والحضور هيتشالوا، وحركات الخزينة اللي دفعت مرتبات هتفضل موجودة.');
  end if;
  -- (٩) الأرصدة الافتتاحية مع إبقاء الحسابات (معلومة)
  if b_open and not b_acc and n_open <> 0 then
    v_warn := v_warn || jsonb_build_object('level', 'info', 'code', 'opening_only',
      'message', 'هيتم تصفير الأرصدة الافتتاحية بس (' || n_open || ') والحسابات هتفضل موجودة برصيد صفر.');
  end if;

  return jsonb_build_object('ok', true,
    'warnings', v_warn,
    'stats', jsonb_build_object('sales', n_sales, 'purchases', n_purch, 'vouchers', n_vouch,
                                'customers', n_cust, 'items', n_items, 'journal_entries', n_je,
                                'cash_total', n_cash, 'opening_total', n_open));
exception when others then
  return jsonb_build_object('ok', false, 'error', 'failed', 'message', SQLERRM);
end $fn$;

revoke execute on function public.api_store_reset_check(text[], uuid) from public;
grant execute on function public.api_store_reset_check(text[], uuid) to anon, authenticated;
