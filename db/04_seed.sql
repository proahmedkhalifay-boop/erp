-- 04 بذرة بيانات تجريبية
-- ملاحظة أمنية: مفيش كلمات سر مكتوبة هنا. كل الحسابات بتتعمل بكلمة سر عشوائية غير معروفة،
-- ولازم تحددها بنفسك بعد التثبيت بالسطر ده (بدّل USERNAME وPASSWORD):
--   update public.app_users set password_hash = crypt(encode(gen_random_bytes(9),'hex'), gen_salt('bf',10)) where lower(username)='username';
insert into public.plans(code, name, max_users, max_warehouses, price_monthly, features) values
 ('basic','الأساسية', 3, 1, 0, '{"pos":true,"reports":"basic"}'),
 ('pro','الاحترافية', 10, 3, 0, '{"pos":true,"reports":"full","scale_barcode":true}'),
 ('multi','متعددة الفروع', 30, 10, 0, '{"pos":true,"reports":"full","scale_barcode":true,"branches":true}')
on conflict (code) do nothing;

-- الأدمن الأعلى (بدون محل)
insert into public.app_users(store_id, username, password_hash, full_name, role)
select null, 'ahmed', crypt(encode(gen_random_bytes(9),'hex'), gen_salt('bf',10)), 'أحمد — الأدمن الأعلى', 'super_admin'
where not exists (select 1 from public.app_users where store_id is null and lower(username)='ahmed');

-- محل ١
do $$
declare v_store uuid; v_plan uuid; v_wh uuid; v_wh2 uuid;
        u_piece uuid; u_carton uuid; u_kg uuid; u_ltr uuid;
        c_dairy uuid; c_drinks uuid; c_groc uuid; c_clean uuid; c_bakery uuid;
        i uuid;
begin
  if exists (select 1 from public.stores where code = 'SM001') then return; end if;
  select id into v_plan from public.plans where code = 'pro';
  insert into public.stores(code, name, owner_name, phone, address, plan_id, max_users, max_warehouses, subscription_end)
  values ('SM001','سوبر ماركت النور','صاحب السوبر ماركت','01000000000','القاهرة', v_plan, 6, 2, current_date + 365)
  returning id into v_store;

  insert into public.store_settings(store_id, scale_barcode_prefix, scale_item_digits, scale_value_digits, scale_value_type, invoice_prefix)
  values (v_store, '', 7, 5, 'weight', 'SM1');

  insert into public.warehouses(store_id, name, kind) values (v_store, 'المخزن الرئيسي', 'main') returning id into v_wh;
  insert into public.warehouses(store_id, name, kind) values (v_store, 'مخزن الفرع', 'branch') returning id into v_wh2;

  insert into public.units(store_id, name, symbol) values (v_store, 'قطعة', 'قطعة') returning id into u_piece;
  insert into public.units(store_id, name, symbol) values (v_store, 'كرتونة', 'كرتونة') returning id into u_carton;
  insert into public.units(store_id, name, symbol) values (v_store, 'كيلو', 'كجم') returning id into u_kg;
  insert into public.units(store_id, name, symbol) values (v_store, 'لتر', 'لتر') returning id into u_ltr;

  insert into public.categories(store_id, name) values (v_store, 'ألبان') returning id into c_dairy;
  insert into public.categories(store_id, name) values (v_store, 'مشروبات') returning id into c_drinks;
  insert into public.categories(store_id, name) values (v_store, 'بقالة') returning id into c_groc;
  insert into public.categories(store_id, name) values (v_store, 'منظفات') returning id into c_clean;
  insert into public.categories(store_id, name) values (v_store, 'مخبوزات') returning id into c_bakery;

  insert into public.app_users(store_id, username, password_hash, full_name, role)
  values (v_store, 'manager', crypt(encode(gen_random_bytes(9),'hex'), gen_salt('bf',10)), 'محمد — مدير المحل', 'store_manager');
  insert into public.app_users(store_id, username, password_hash, full_name, role)
  values (v_store, 'cashier', crypt(encode(gen_random_bytes(9),'hex'), gen_salt('bf',10)), 'سارة — كاشير', 'cashier');
  insert into public.app_users(store_id, username, password_hash, full_name, role)
  values (v_store, 'stock', crypt(encode(gen_random_bytes(9),'hex'), gen_salt('bf',10)), 'كريم — مخازن', 'warehouse');

  -- أصناف: (كود، اسم، قسم، وحدة، شراء، بيع، حد أدنى)
  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'1000123','لبن جهينة ١ لتر', c_dairy, v_wh, u_ltr, 22, 27, 12) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_ltr, '6221031001231', 'fixed', true), (v_store, i, u_ltr, '1000123', 'scale', false);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_ltr, 1, 27, 22, true, true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price)
  values (v_store, i, u_carton, 12, 310, 264);

  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'1000456','جبنة بيضاء كيلو', c_dairy, v_wh, u_kg, 95, 120, 5) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_kg, '1000456', 'scale', true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_kg, 1, 120, 95, true, true);

  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'2000001','كوكاكولا ١ لتر', c_drinks, v_wh, u_piece, 14, 18, 24) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_piece, '6223001234567', 'fixed', true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_piece, 1, 18, 14, true, true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price)
  values (v_store, i, u_carton, 6, 104, 84);

  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'2000002','مياه معدنية ١.٥ لتر', c_drinks, v_wh, u_piece, 4, 6, 48) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_piece, '6223007654321', 'fixed', true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_piece, 1, 6, 4, true, true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price)
  values (v_store, i, u_carton, 12, 66, 48);

  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'3000001','أرز مصري كيلو', c_groc, v_wh, u_kg, 28, 35, 20) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_kg, '3000001', 'scale', true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_kg, 1, 35, 28, true, true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price)
  values (v_store, i, u_carton, 10, 330, 280);

  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'3000002','زيت عافية ١ لتر', c_groc, v_wh, u_ltr, 62, 72, 12) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_ltr, '6221009001111', 'fixed', true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_ltr, 1, 72, 62, true, true);

  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'4000001','مسحوق غسيل ٣ كيلو', c_clean, v_wh, u_piece, 110, 135, 6) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_piece, '6221234000999', 'fixed', true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_piece, 1, 135, 110, true, true);

  insert into public.items(store_id, code, name, category_id, default_warehouse_id, base_unit_id, purchase_price, sale_price, min_qty)
  values (v_store,'5000001','عيش فينو (كيلو)', c_bakery, v_wh, u_kg, 12, 18, 10) returning id into i;
  insert into public.item_barcodes(store_id, item_id, unit_id, barcode, kind, is_primary) values
    (v_store, i, u_kg, '5000001', 'scale', true);
  insert into public.item_units(store_id, item_id, unit_id, factor, sale_price, purchase_price, is_base, is_default_sale)
  values (v_store, i, u_kg, 1, 18, 12, true, true);

  insert into public.customers(store_id, name, phone, opening_balance, credit_limit) values
   (v_store,'عميل نقدي', null, 0, 0),
   (v_store,'مصطفى علي', '01011112222', 250, 1000),
   (v_store,'شركة الأمل', '01033334444', 0, 5000);
  insert into public.suppliers(store_id, name, phone, opening_balance) values
   (v_store,'شركة جهينة', '01111110000', -1200),
   (v_store,'توزيع الأمانة', '01122223333', 0);
end $$;

-- محل ٢ (لإثبات العزل بين المحلات)
do $$
declare v_store uuid; v_plan uuid; v_wh uuid;
begin
  if exists (select 1 from public.stores where code = 'SM002') then return; end if;
  select id into v_plan from public.plans where code = 'basic';
  insert into public.stores(code, name, owner_name, phone, address, plan_id, max_users, max_warehouses, status, subscription_end)
  values ('SM002','سوبر ماركت الأمانة','عم صابر','01099998888','الجيزة', v_plan, 3, 1, 'trial', current_date + 30)
  returning id into v_store;
  insert into public.store_settings(store_id, invoice_prefix) values (v_store, 'SM2');
  insert into public.warehouses(store_id, name, kind) values (v_store, 'المخزن الرئيسي', 'main') returning id into v_wh;
  insert into public.app_users(store_id, username, password_hash, full_name, role)
  values (v_store, 'manager', crypt(encode(gen_random_bytes(9),'hex'), gen_salt('bf',10)), 'مدير الأمانة', 'store_manager');
  insert into public.categories(store_id, name) values (v_store, 'بقالة');
  insert into public.items(store_id, code, name, default_warehouse_id, purchase_price, sale_price)
  values (v_store, '9000001', 'سكر كيلو', v_wh, 25, 30);
end $$;
