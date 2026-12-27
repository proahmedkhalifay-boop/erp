-- db/129_seed_cashier_float.sql
-- إصلاح عاجل: أي محل جديد كان بيفشل في فتح الوردية
-- ledger: account not found for "cashier_float" — لأن db/114 ضاف الحساب للمحلات القديمة بس (backfill)
-- الحل: الحساب بقى جوّه ledger_seed_chart، + backfill لأي محل اتعمل بعد db/114

-- ١) الحساب لكل محل موجود ناقصه
insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
select s.id, '3104', 'عهدة الكاشير (أمانة)', 'equity',
       (select id from public.coa_accounts where store_id = s.id and code = '3'), 'cashier_float'
  from public.stores s
 where not exists (select 1 from public.coa_accounts a where a.store_id = s.id and (a.code = '3104' or a.system_key = 'cashier_float'));

-- ٢) الحساب يتزرع لأي محل جديد من أول لحظة
CREATE OR REPLACE FUNCTION public.ledger_seed_chart(p_store uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_parent uuid;
begin
  if p_store is null then return; end if;

  insert into public.coa_accounts(store_id, code, name, kind, is_group) values
    (p_store,'1','الأصول','asset',true),
    (p_store,'2','الالتزامات','liability',true),
    (p_store,'3','حقوق الملكية','equity',true),
    (p_store,'4','الإيرادات','revenue',true),
    (p_store,'5','المصروفات','expense',true)
  on conflict (store_id, code) do nothing;

  -- أصول
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'asset', (select id from public.coa_accounts where store_id=p_store and code='1'), v.k
  from (values
    ('1101','النقدية بالخزينة','cash'),
    ('1102','النقدية بالبنك','bank'),
    ('1103','عملاء (مدينون)','ar'),
    ('1104','سلف الموظفين','employee_advances'),
    ('1201','المخزون','inventory'),
    ('1301','أصول ثابتة','fixed_assets'),
    ('1302','مجمع الإهلاك','accum_depreciation')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- التزامات
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'liability', (select id from public.coa_accounts where store_id=p_store and code='2'), v.k
  from (values
    ('2101','موردين (دائنون)','ap'),
    ('2102','ضريبة قيمة مضافة مستحقة','vat'),
    ('2103','مرتبات مستحقة','salaries_payable')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- حقوق ملكية
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'equity', (select id from public.coa_accounts where store_id=p_store and code='3'), v.k
  from (values
    ('3101','رأس المال','capital'),
    ('3102','أرباح محتجزة','retained'),
    ('3103','رصيد افتتاحي','opening_equity'),
    ('3104','عهدة الكاشير (أمانة)','cashier_float')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- إيرادات
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'revenue', (select id from public.coa_accounts where store_id=p_store and code='4'), v.k
  from (values
    ('4101','المبيعات','sales'),
    ('4102','خصم مسموح به','sales_discount'),
    ('4103','مرتجع مبيعات','sales_returns'),
    ('4104','إيرادات أخرى','other_income')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;

  -- مصروفات
  insert into public.coa_accounts(store_id, code, name, kind, parent_id, system_key)
  select p_store, v.code, v.name, 'expense', (select id from public.coa_accounts where store_id=p_store and code='5'), v.k
  from (values
    ('5101','تكلفة المبيعات','cogs'),
    ('5102','مرتجع مشتريات','purchase_returns'),
    ('5103','مرتبات وأجور','salaries'),
    ('5104','إيجارات','rent'),
    ('5105','كهرباء ومياه','utilities'),
    ('5106','مصروف إهلاك','depreciation'),
    ('5199','مصروفات عمومية','expense_default')
  ) as v(code,name,k)
  on conflict (store_id, code) do nothing;
end $function$


