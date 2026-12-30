create or replace function public.complete_vendor_sale_with_payments(
  p_customer_name text,
  p_customer_mobile text,
  p_items jsonb,
  p_business_type text,
  p_payments jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_customer_name text := nullif(btrim(p_customer_name), '');
  v_customer_mobile text := nullif(btrim(p_customer_mobile), '');
  v_customer_id uuid;
  v_sale_id uuid;
  v_item record;
  v_product public.vendor_products%rowtype;
  v_item_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_payment record;
  v_paid numeric := 0;
  v_payment_date date;
  v_balance numeric(12,2);
  v_balance_paise bigint;
  v_schedule_id uuid;
  v_advance_installments integer;
  v_future_installments integer;
  v_installment_paise bigint;
  v_installment integer;
  v_anchor_date date;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_tenant_id is null or v_role is null or v_role not in ('admin', 'manager') then
    raise exception 'You are not authorized to complete sales' using errcode = '42501';
  end if;

  if v_customer_name is null or v_customer_mobile is null
    or p_business_type is null or p_business_type not in ('b2c', 'b2b')
    or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_typeof(p_payments) is distinct from 'array' then
    raise exception 'Customer, products, or payments are invalid' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) = 0 or jsonb_array_length(p_payments) > 2 then
    raise exception 'Select at least one product and enter up to two payments' using errcode = '22023';
  end if;

  for v_payment in
    select * from jsonb_to_recordset(p_payments) as payment(amount numeric, payment_method text, payment_date date)
  loop
    if v_payment.amount is null or v_payment.amount <= 0 or v_payment.amount = 'NaN'::numeric
      or v_payment.amount <> round(v_payment.amount, 2)
      or v_payment.payment_method is null or v_payment.payment_method not in ('cash', 'bank_transfer', 'upi', 'cheque')
      or v_payment.payment_date is null then
      raise exception 'Each payment requires a positive amount, a method, and a date' using errcode = '22023';
    end if;
    v_paid := v_paid + v_payment.amount;
    v_payment_date := greatest(v_payment_date, v_payment.payment_date);
  end loop;

  select id into v_customer_id
  from public.customers
  where tenant_id = v_tenant_id and business_type = p_business_type and mobile = v_customer_mobile
  order by created_at, id
  limit 1;
  if v_customer_id is null then
    insert into public.customers (tenant_id, name, mobile, business_type, branch, source, type)
    values (v_tenant_id, v_customer_name, v_customer_mobile, p_business_type, 'head_office', 'offline', 'sale')
    returning id into v_customer_id;
  end if;

  insert into public.sales
    (tenant_id, customer_id, customer_name, customer_mobile, business_type, created_by)
  values
    (v_tenant_id, v_customer_id, v_customer_name, v_customer_mobile, p_business_type, v_user_id)
  returning id into v_sale_id;

  -- Lock products in the same order when sales compete for the same stock.
  for v_item in
    select *
    from jsonb_to_recordset(p_items) as item(product_id uuid, quantity integer, selling_price numeric)
    order by product_id
  loop
    select * into v_product
    from public.vendor_products
    where id = v_item.product_id and tenant_id = v_tenant_id and is_active
    for update;
    if not found then
      raise exception 'A selected product is no longer available' using errcode = 'P0002';
    end if;
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > v_product.stock_quantity then
      raise exception 'Insufficient stock for %', v_product.name using errcode = '22023';
    end if;
    if v_item.selling_price is null or v_item.selling_price = 'NaN'::numeric
      or v_item.selling_price <> round(v_item.selling_price, 2)
      or v_item.selling_price < v_product.min_selling_price then
      raise exception 'Invalid selling price for %', v_product.name using errcode = '22023';
    end if;

    v_item_total := v_item.quantity * v_item.selling_price;
    v_total := v_total + v_item_total;

    update public.vendor_products
    set stock_quantity = stock_quantity - v_item.quantity, updated_at = clock_timestamp()
    where id = v_product.id and tenant_id = v_tenant_id;

    insert into public.sale_items
      (tenant_id, sale_id, product_id, vendor_id, product_name, vendor_name,
       quantity, purchase_price, selling_price, total_amount)
    select v_tenant_id, v_sale_id, v_product.id, v_product.vendor_id, v_product.name, vendor.name,
           v_item.quantity, v_product.purchase_price, v_item.selling_price, v_item_total
    from public.vendors as vendor
    where vendor.id = v_product.vendor_id and vendor.tenant_id = v_tenant_id;

    insert into public.vendor_stock_movements
      (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
       stock_before, stock_after, unit_purchase_price, related_sale_id, note, created_by)
    values
      (v_tenant_id, v_product.id, v_product.vendor_id, v_product.name, 'sale',
       -v_item.quantity, v_product.stock_quantity, v_product.stock_quantity - v_item.quantity,
       v_product.purchase_price, v_sale_id, 'Sale completed', v_user_id);
  end loop;

  if v_paid > v_total then
    raise exception 'The combined payments cannot exceed the sale total' using errcode = '22023';
  end if;

  v_balance := v_total - v_paid;
  v_balance_paise := v_balance * 100;
  v_advance_installments := case when v_paid > 0 then 1 else 0 end;
  v_future_installments := least(4 - v_advance_installments, v_balance_paise);
  v_anchor_date := coalesce(v_payment_date, (now() at time zone 'Asia/Kolkata')::date);

  update public.sales
  set total_amount = v_total,
      payment_plan = case when v_balance = 0 then 'full' else 'emi' end,
      payment_status = case when v_balance = 0 then 'paid' when v_paid = 0 then 'pending' else 'partial' end,
      initial_payment_amount = v_paid,
      installment_count = case when v_balance > 0 then v_advance_installments + v_future_installments end,
      payment_frequency = case when v_balance > 0 then 'monthly' end,
      first_due_date = case when v_balance > 0 then (v_anchor_date + interval '1 month')::date end
  where id = v_sale_id and tenant_id = v_tenant_id;

  if v_paid > 0 then
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values (v_tenant_id, v_sale_id, case when v_balance > 0 then 1 else 0 end, v_paid, v_paid, v_payment_date, 'paid')
    returning id into v_schedule_id;

    insert into public.customer_sale_payment_transactions
      (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
       payment_date, idempotency_key, created_by)
    select v_tenant_id, v_sale_id, v_schedule_id, 'payment', payment.amount, payment.payment_method,
           payment.payment_date, gen_random_uuid(), v_user_id
    from jsonb_to_recordset(p_payments) as payment(amount numeric, payment_method text, payment_date date);
  end if;

  if v_future_installments > 0 then
    for v_installment in 1..v_future_installments loop
      v_installment_paise := (v_balance_paise * v_installment / v_future_installments)
        - (v_balance_paise * (v_installment - 1) / v_future_installments);
      insert into public.customer_sale_payment_schedules
        (tenant_id, sale_id, installment_number, amount, due_date)
      values (v_tenant_id, v_sale_id, v_advance_installments + v_installment,
              v_installment_paise / 100.0, (v_anchor_date + v_installment * interval '1 month')::date);
    end loop;
  end if;

  return v_sale_id;
end;
$$;

revoke all on function public.complete_vendor_sale_with_payments(text, text, jsonb, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.complete_vendor_sale_with_payments(text, text, jsonb, text, jsonb)
  to authenticated;
