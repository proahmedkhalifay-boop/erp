-- 56: ربط الحركات بالقيود المزدوجة (ترحيل تلقائي جوه نفس المعاملة)
-- كل دالة أصلية اتحولت لـ *_base، والغلاف الجديد بيناديها ويرحّل القيد على نفس المعاملة.

do $$ begin
  if exists (select 1 from pg_proc where proname='api_post_sale' and pronamespace='public'::regnamespace) then
    execute 'alter function public.api_post_sale(jsonb) rename to api_post_sale_base';
  end if;
  if exists (select 1 from pg_proc where proname='api_post_purchase' and pronamespace='public'::regnamespace) then
    execute 'alter function public.api_post_purchase(jsonb) rename to api_post_purchase_base';
  end if;
  if exists (select 1 from pg_proc where proname='api_post_voucher' and pronamespace='public'::regnamespace) then
    execute 'alter function public.api_post_voucher(jsonb) rename to api_post_voucher_base';
  end if;
  if exists (select 1 from pg_proc where proname='api_post_return' and pronamespace='public'::regnamespace) then
    execute 'alter function public.api_post_return(jsonb) rename to api_post_return_base';
  end if;
end $$;

-- ============ بيع ============
create or replace function public.api_post_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store();
  v_lines jsonb := '[]'::jsonb;
  v_paid numeric; v_due numeric; v_disc numeric; v_sub numeric; v_cost numeric; v_total numeric;
  v_method text := coalesce(p->>'payment_method','cash');
begin
  r := public.api_post_sale_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or coalesce((r->>'duplicate')::boolean,false) then
    return r;
  end if;
  v_paid := coalesce((r->>'paid')::numeric,0);
  v_due := coalesce((r->>'due')::numeric,0);
  v_disc := coalesce((r->>'discount')::numeric,0);
  v_sub := coalesce((r->>'subtotal')::numeric,0);
  v_total := coalesce((r->>'total')::numeric,0);
  select coalesce(sum(cost_price*base_qty),0) into v_cost from public.sale_items where sale_id = (r->>'sale_id')::uuid;

  if v_paid > 0 then
    v_lines := v_lines || jsonb_build_object('account', case when v_method='card' then 'bank' else 'cash' end,
      'debit', v_paid, 'memo', 'تحصيل فاتورة');
  end if;
  if v_due > 0 then
    v_lines := v_lines || jsonb_build_object('account','ar','debit',v_due,'memo','آجل فاتورة');
  end if;
  if v_disc > 0 then
    v_lines := v_lines || jsonb_build_object('account','sales_discount','debit',v_disc,'memo','خصم مسموح به');
  end if;
  if v_cost > 0 then
    v_lines := v_lines || jsonb_build_object('account','cogs','debit',v_cost,'memo','تكلفة المبيعات');
    v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_cost,'memo','صرف مخزون');
  end if;
  if v_sub > 0 then
    v_lines := v_lines || jsonb_build_object('account','sales','credit',v_sub,'memo','مبيعات');
  end if;

  perform public.ledger_post(v_store, current_date, 'sale', (r->>'sale_id')::uuid,
    'فاتورة بيع ' || coalesce(r->>'invoice_no',''), v_lines);
  return r;
end $$;

-- ============ شراء ============
create or replace function public.api_post_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store(); v_lines jsonb := '[]'::jsonb;
  v_paid numeric; v_due numeric; v_total numeric; v_method text := coalesce(p->>'payment_method','cash');
begin
  r := public.api_post_purchase_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or coalesce((r->>'duplicate')::boolean,false) then
    return r;
  end if;
  v_paid := coalesce((r->>'paid')::numeric,0);
  v_due := coalesce((r->>'due')::numeric,0);
  v_total := coalesce((r->>'total')::numeric,0);
  if v_total > 0 then
    v_lines := v_lines || jsonb_build_object('account','inventory','debit',v_total,'memo','مخزون مشتريات');
  end if;
  if v_paid > 0 then
    v_lines := v_lines || jsonb_build_object('account', case when v_method='card' then 'bank' else 'cash' end,
      'credit', v_paid, 'memo', 'دفع مشتريات');
  end if;
  if v_due > 0 then
    v_lines := v_lines || jsonb_build_object('account','ap','credit',v_due,'memo','آجل مشتريات');
  end if;
  perform public.ledger_post(v_store, current_date, 'purchase', (r->>'purchase_id')::uuid,
    'فاتورة شراء ' || coalesce(r->>'invoice_no',''), v_lines);
  return r;
end $$;

-- ============ سند قبض / صرف ============
create or replace function public.api_post_voucher(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store(); v_lines jsonb := '[]'::jsonb;
  v_kind text := coalesce(p->>'kind','receipt'); v_amount numeric := coalesce((p->>'amount')::numeric,0);
  v_party text := coalesce(p->>'party_type','other');
  v_cash text := case when coalesce(p->>'mode','cash') in ('bank','card','visa') then 'bank' else 'cash' end;
begin
  r := public.api_post_voucher_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true or v_amount <= 0 then return r; end if;
  if v_kind = 'receipt' then
    v_lines := v_lines || jsonb_build_object('account', v_cash, 'debit', v_amount, 'memo','قبض');
    v_lines := v_lines || jsonb_build_object('account',
      case when v_party = 'customer' then 'ar' when v_party = 'supplier' then 'ap' else 'other_income' end,
      'credit', v_amount, 'memo', 'سند قبض');
  else
    v_lines := v_lines || jsonb_build_object('account',
      case when v_party = 'supplier' then 'ap' when v_party = 'customer' then 'ar' else 'expense_default' end,
      'debit', v_amount, 'memo', 'سند صرف');
    v_lines := v_lines || jsonb_build_object('account', v_cash, 'credit', v_amount, 'memo','صرف');
  end if;
  perform public.ledger_post(v_store, current_date, 'voucher', (r->>'voucher_id')::uuid,
    'سند ' || coalesce(r->>'voucher_no',''), v_lines);
  return r;
end $$;

-- ============ مرتجع ============
create or replace function public.api_post_return(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_store uuid := public.current_store(); v_lines jsonb := '[]'::jsonb;
  v_kind text := coalesce(p->>'kind','sale'); v_total numeric;
begin
  r := public.api_post_return_base(p);
  if coalesce((r->>'ok')::boolean,false) is not true then return r; end if;
  select total into v_total from public.returns where id = (r->>'return_id')::uuid;
  v_total := coalesce(v_total, 0);
  if v_total <= 0 then return r; end if;
  if v_kind = 'sale' then
    v_lines := v_lines || jsonb_build_object('account','sales_returns','debit',v_total,'memo','مرتجع مبيعات');
    v_lines := v_lines || jsonb_build_object('account','cash','credit',v_total,'memo','رد نقدي');
  else
    v_lines := v_lines || jsonb_build_object('account','cash','debit',v_total,'memo','استرداد من مورد');
    v_lines := v_lines || jsonb_build_object('account','inventory','credit',v_total,'memo','خروج مخزون مرتجع');
  end if;
  perform public.ledger_post(v_store, current_date, 'return_'||v_kind, (r->>'return_id')::uuid,
    'مرتجع ' || v_kind, v_lines);
  return r;
end $$;

grant execute on function public.api_post_sale(jsonb) to authenticated;
grant execute on function public.api_post_purchase(jsonb) to authenticated;
grant execute on function public.api_post_voucher(jsonb) to authenticated;
grant execute on function public.api_post_return(jsonb) to authenticated;
