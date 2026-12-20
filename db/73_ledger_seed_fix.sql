-- 73: إصلاح شجرة الحسابات — إضافة حساب سلف الموظفين (كان ناقص فبيكسر ترحيل الرواتب)
create or replace function public.ledger_seed_chart(p_store uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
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
    ('3103','رصيد افتتاحي','opening_equity')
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
end $$;

-- إصلاح المحلات الموجودة اللي ناقصها أي حساب نظامي (سلف الموظفين مثلًا)
do $$
declare s record;
begin
  for s in select id from public.stores loop
    perform public.ledger_seed_chart(s.id);
    -- حسابات الشيكات لو مش موجودة
    insert into public.coa_accounts(store_id, code, name, kind, is_group, active, system_key)
    values (s.id,'1105','شيكات برسم التحصيل','asset',false,true,'cheques_collection'),
           (s.id,'2104','شيكات صادرة مستحقة','liability',false,true,'cheques_payable')
    on conflict (store_id, code) do nothing;
    -- لو فيه حساب سلف باسم تاني بس مش مربوط بـ system_key، اربطه
    update public.coa_accounts set system_key='employee_advances'
      where store_id=s.id and system_key is null and code='1104';
  end loop;
end $$;
