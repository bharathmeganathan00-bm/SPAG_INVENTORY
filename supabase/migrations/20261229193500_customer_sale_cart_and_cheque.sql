alter table public.customer_sale_payment_transactions
  drop constraint if exists customer_sale_payment_transactions_payment_method_check;

alter table public.customer_sale_payment_transactions
  add constraint customer_sale_payment_transactions_payment_method_check
  check (payment_method in ('cash', 'bank_transfer', 'upi', 'cheque'));

create or replace function public.record_customer_sale_payment(
  p_sale_id uuid,
  p_schedule_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_payment_date date,
  p_reference text,
  p_notes text,
  p_idempotency_key uuid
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
  v_sale public.sales%rowtype;
  v_schedule public.customer_sale_payment_schedules%rowtype;
  v_existing public.customer_sale_payment_transactions%rowtype;
  v_total_paid numeric(12,2);
  v_transaction_id uuid;
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to record customer payments' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'Payment request key is required' using errcode = '22023';
  end if;

  select * into v_existing from public.customer_sale_payment_transactions
  where tenant_id = v_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.sale_id <> p_sale_id or v_existing.schedule_id <> p_schedule_id
      or v_existing.transaction_type <> 'payment'
      or v_existing.amount is distinct from p_amount
      or v_existing.payment_method is distinct from p_payment_method
      or v_existing.payment_date is distinct from p_payment_date
      or v_existing.reference is distinct from coalesce(p_reference, '')
      or v_existing.notes is distinct from coalesce(p_notes, '') then
      raise exception 'Payment request key was already used' using errcode = '23505';
    end if;
    return v_existing.id;
  end if;

  select * into v_sale from public.sales
  where id = p_sale_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Sale was not found' using errcode = 'P0002'; end if;
  if v_sale.status <> 'completed' or v_sale.payment_plan <> 'emi' then
    raise exception 'Only active EMI sales can receive installment payments' using errcode = '22023';
  end if;
  select * into v_schedule from public.customer_sale_payment_schedules
  where id = p_schedule_id and sale_id = v_sale.id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Installment schedule was not found' using errcode = 'P0002'; end if;
  if v_schedule.installment_number = 0 or v_schedule.payment_status = 'cancelled' then
    raise exception 'This schedule cannot receive an installment payment' using errcode = '22023';
  end if;
  if p_amount is null or p_amount = 'NaN'::numeric or p_amount <= 0
    or p_amount <> round(p_amount, 2)
    or p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi', 'cheque')
    or p_payment_date is null then
    raise exception 'Payment amount, method, or date is invalid' using errcode = '22023';
  end if;

  select coalesce(sum(case when transaction_type = 'refund' then -amount else amount end), 0)
  into v_total_paid
  from public.customer_sale_payment_transactions
  where sale_id = v_sale.id and tenant_id = v_tenant_id;
  if p_amount > v_schedule.amount - v_schedule.paid_amount
    or p_amount > v_sale.total_amount - v_total_paid then
    raise exception 'Payment exceeds the remaining amount due' using errcode = '22023';
  end if;

  insert into public.customer_sale_payment_transactions
    (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
     payment_date, reference, notes, idempotency_key, created_by)
  values
    (v_tenant_id, v_sale.id, v_schedule.id, 'payment', p_amount, p_payment_method,
     p_payment_date, coalesce(p_reference, ''), coalesce(p_notes, ''),
     p_idempotency_key, v_user_id)
  returning id into v_transaction_id;

  update public.customer_sale_payment_schedules
  set paid_amount = paid_amount + p_amount,
      payment_status = case when paid_amount + p_amount >= amount then 'paid' else 'partial' end
  where id = v_schedule.id and tenant_id = v_tenant_id;

  select coalesce(sum(case when transaction_type = 'refund' then -amount else amount end), 0)
  into v_total_paid
  from public.customer_sale_payment_transactions
  where sale_id = v_sale.id and tenant_id = v_tenant_id;
  update public.sales
  set payment_status = case when v_total_paid >= total_amount then 'paid' else 'partial' end
  where id = v_sale.id and tenant_id = v_tenant_id;
  return v_transaction_id;
end;
$$;

create or replace function public.complete_vendor_sale_cart(
  p_customer_name text,
  p_customer_mobile text,
  p_items jsonb,
  p_business_type text,
  p_payment_plan text,
  p_initial_payment numeric,
  p_payment_method text,
  p_payment_date date,
  p_installment_count integer,
  p_first_due_date date,
  p_payment_frequency text,
  p_custom_interval_days integer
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
  v_customer_id uuid;
  v_sale_id uuid;
  v_item jsonb;
  v_product public.vendor_products%rowtype;
  v_quantity integer;
  v_price numeric(12,2);
  v_item_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_initial numeric(12,2);
  v_remaining numeric(12,2);
  v_installment_amount numeric(12,2);
  v_amount numeric(12,2);
  v_schedule_id uuid;
  v_due_date date;
  v_index integer;
  v_customer_name text := nullif(btrim(p_customer_name), '');
  v_customer_mobile text := nullif(btrim(p_customer_mobile), '');
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to complete sales' using errcode = '42501';
  end if;
  if v_customer_name is null or v_customer_mobile is null
    or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0
    or p_business_type <> 'b2c'
    or p_payment_plan not in ('full', 'emi') then
    raise exception 'Customer, product, or payment details are invalid' using errcode = '22023';
  end if;

  select id into v_customer_id from public.customers
  where tenant_id = v_tenant_id and business_type = 'b2c' and mobile = v_customer_mobile
  order by created_at asc limit 1;
  if v_customer_id is null then
    insert into public.customers (tenant_id, name, mobile, business_type, branch, source, type)
    values (v_tenant_id, v_customer_name, v_customer_mobile, 'b2c', 'head_office', 'offline', 'sale')
    returning id into v_customer_id;
  end if;

  insert into public.sales
    (tenant_id, customer_id, customer_name, customer_mobile, business_type, total_amount, created_by)
  values
    (v_tenant_id, v_customer_id, v_customer_name, v_customer_mobile, 'b2c', 0, v_user_id)
  returning id into v_sale_id;

  for v_index in 0..jsonb_array_length(p_items)-1
  loop
    v_item := p_items->v_index;
    v_quantity := nullif(v_item->>'quantity', '')::integer;
    v_price := nullif(v_item->>'selling_price', '')::numeric;
    select * into v_product from public.vendor_products
    where id = (v_item->>'product_id')::uuid
      and tenant_id = v_tenant_id and is_active
    for update;
    if not found then raise exception 'A selected product was not found or is inactive' using errcode = 'P0002'; end if;
    if v_quantity is null or v_quantity < 1 or v_product.stock_quantity < v_quantity then
      raise exception 'Insufficient stock for %', v_product.name using errcode = '22023';
    end if;
    if v_price is null or v_price < v_product.min_selling_price then
      raise exception 'Sale price is below the minimum for %', v_product.name using errcode = '22023';
    end if;

    v_item_total := round(v_price * v_quantity, 2);
    v_total := v_total + v_item_total;

    update public.vendor_products
    set stock_quantity = stock_quantity - v_quantity, updated_at = clock_timestamp()
    where id = v_product.id and tenant_id = v_tenant_id;

    insert into public.sale_items
      (tenant_id, sale_id, product_id, vendor_id, product_name, vendor_name,
       quantity, purchase_price, selling_price, total_amount)
    values
      (v_tenant_id, v_sale_id, v_product.id, v_product.vendor_id, v_product.name,
       (select name from public.vendors where id = v_product.vendor_id and tenant_id = v_tenant_id),
       v_quantity, v_product.purchase_price, v_price, v_item_total);

    insert into public.vendor_stock_movements
      (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
       stock_before, stock_after, unit_purchase_price, related_sale_id, note, created_by)
    values
      (v_tenant_id, v_product.id, v_product.vendor_id, v_product.name, 'sale',
       -v_quantity, v_product.stock_quantity, v_product.stock_quantity - v_quantity,
       v_product.purchase_price, v_sale_id, 'Sale completed', v_user_id);
  end loop;

  v_total := round(v_total, 2);
  update public.sales set total_amount = v_total where id = v_sale_id and tenant_id = v_tenant_id;

  v_initial := coalesce(p_initial_payment, 0);
  if v_initial is null or v_initial = 'NaN'::numeric or v_initial <> round(v_initial, 2) then
    raise exception 'Initial payment must be valid' using errcode = '22023';
  end if;

  if p_payment_plan = 'full' then
    if v_initial is distinct from v_total
      or p_payment_method not in ('cash', 'bank_transfer', 'upi', 'cheque')
      or p_payment_date is null then
      raise exception 'Full payment requires the total amount, method, and date' using errcode = '22023';
    end if;
    update public.sales
    set payment_plan = 'full', payment_status = 'paid', initial_payment_amount = v_initial,
        installment_count = null, payment_frequency = null, custom_interval_days = null,
        first_due_date = null
    where id = v_sale_id and tenant_id = v_tenant_id;
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values (v_tenant_id, v_sale_id, 0, v_total, v_total, p_payment_date, 'paid')
    returning id into v_schedule_id;
    insert into public.customer_sale_payment_transactions
      (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
       payment_date, idempotency_key, created_by)
    values
      (v_tenant_id, v_sale_id, v_schedule_id, 'payment', v_total,
       p_payment_method, p_payment_date, gen_random_uuid(), v_user_id);
    return v_sale_id;
  end if;

  if v_initial < 0 or v_initial >= v_total
    or p_installment_count is null or p_installment_count < 1 or p_installment_count > 120
    or p_payment_frequency not in ('monthly', 'weekly', 'custom')
    or (v_initial > 0 and (
      p_payment_method not in ('cash', 'bank_transfer', 'upi', 'cheque') or p_payment_date is null
    ))
    or (p_payment_frequency = 'custom' and (p_custom_interval_days is null or p_custom_interval_days < 1))
    or (p_payment_frequency <> 'custom' and p_custom_interval_days is not null) then
    raise exception 'Advance payment or EMI terms are invalid' using errcode = '22023';
  end if;

  v_remaining := v_total - v_initial;
  v_due_date := coalesce(p_first_due_date, p_payment_date, current_date);
  update public.sales
  set payment_plan = 'emi',
      payment_status = case when v_initial > 0 then 'partial' else 'pending' end,
      initial_payment_amount = v_initial,
      installment_count = p_installment_count,
      payment_frequency = p_payment_frequency,
      custom_interval_days = p_custom_interval_days,
      first_due_date = v_due_date
  where id = v_sale_id and tenant_id = v_tenant_id;

  if v_initial > 0 then
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values (v_tenant_id, v_sale_id, 0, v_initial, v_initial, p_payment_date, 'paid')
    returning id into v_schedule_id;
    insert into public.customer_sale_payment_transactions
      (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
       payment_date, notes, idempotency_key, created_by)
    values
      (v_tenant_id, v_sale_id, v_schedule_id, 'payment', v_initial, p_payment_method,
       p_payment_date, 'Customer EMI advance', gen_random_uuid(), v_user_id);
  end if;

  v_installment_amount := round(v_remaining / p_installment_count, 2);
  for v_index in 1..p_installment_count loop
    v_amount := case
      when v_index = p_installment_count
        then v_remaining - (v_installment_amount * (p_installment_count - 1))
      else v_installment_amount
    end;
    v_due_date := case
      when p_payment_frequency = 'weekly' then coalesce(p_first_due_date, p_payment_date, current_date) + ((v_index - 1) * 7)
      when p_payment_frequency = 'custom' then coalesce(p_first_due_date, p_payment_date, current_date) + ((v_index - 1) * p_custom_interval_days)
      else (coalesce(p_first_due_date, p_payment_date, current_date) + ((v_index - 1) * interval '1 month'))::date
    end;
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values (v_tenant_id, v_sale_id, v_index, v_amount, 0, v_due_date, 'pending');
  end loop;
  return v_sale_id;
end;
$$;

revoke all on function public.complete_vendor_sale_cart(text, text, jsonb, text, text, numeric, text, date, integer, date, text, integer) from public, anon, authenticated;
grant execute on function public.complete_vendor_sale_cart(text, text, jsonb, text, text, numeric, text, date, integer, date, text, integer) to authenticated;
