create or replace function public.complete_vendor_sale_with_terms(
  p_customer_name text,
  p_customer_mobile text,
  p_product_id uuid,
  p_quantity integer,
  p_selling_price numeric,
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
  v_sale_id uuid;
  v_sale public.sales%rowtype;
  v_initial numeric(12,2);
  v_remaining numeric(12,2);
  v_installment_amount numeric(12,2);
  v_amount numeric(12,2);
  v_schedule_id uuid;
  v_due_date date;
  v_anchor_date date;
  v_future_count integer;
  v_start_index integer;
  v_future_index integer;
  v_index integer;
begin
  if p_payment_plan is null or p_payment_plan not in ('full', 'emi') then
    raise exception 'Select full payment or EMI' using errcode = '22023';
  end if;

  v_sale_id := public.complete_vendor_sale(
    p_customer_name, p_customer_mobile, p_product_id, p_quantity, p_selling_price, p_business_type
  );
  select * into v_sale from public.sales
  where id = v_sale_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Completed sale could not be loaded' using errcode = 'P0002'; end if;

  if p_initial_payment is null or p_initial_payment = 'NaN'::numeric
    or p_initial_payment <> round(p_initial_payment, 2) then
    raise exception 'Initial payment must be a valid amount to two decimal places' using errcode = '22023';
  end if;
  v_initial := p_initial_payment;

  if p_payment_plan = 'full' then
    if v_initial is distinct from v_sale.total_amount
      or p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi')
      or p_payment_date is null then
      raise exception 'Full payment requires the total amount, payment method, and date' using errcode = '22023';
    end if;
    update public.sales
    set payment_plan = 'full', payment_status = 'paid', initial_payment_amount = v_initial,
        installment_count = null, payment_frequency = null, custom_interval_days = null,
        first_due_date = null
    where id = v_sale.id and tenant_id = v_tenant_id;

    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values
      (v_tenant_id, v_sale.id, 0, v_sale.total_amount, v_sale.total_amount, p_payment_date, 'paid')
    returning id into v_schedule_id;

    insert into public.customer_sale_payment_transactions
      (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
       payment_date, idempotency_key, created_by)
    values
      (v_tenant_id, v_sale.id, v_schedule_id, 'payment', v_sale.total_amount,
       p_payment_method, p_payment_date, gen_random_uuid(), v_user_id);
    return v_sale.id;
  end if;

  if v_sale.total_amount <= 0 or v_initial < 0 or v_initial >= v_sale.total_amount
    or p_installment_count is distinct from 4
    or p_payment_frequency is distinct from 'monthly'
    or p_custom_interval_days is not null
    or (v_initial > 0 and (
      p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi')
      or p_payment_date is null
    )) then
    raise exception 'EMI requires four monthly installments and a valid advance payment' using errcode = '22023';
  end if;

  v_anchor_date := coalesce(p_payment_date, current_date);
  v_future_count := 4 - case when v_initial > 0 then 1 else 0 end;
  v_start_index := case when v_initial > 0 then 2 else 1 end;
  v_remaining := v_sale.total_amount - v_initial;
  v_installment_amount := round(v_remaining / v_future_count, 2);
  if v_installment_amount <= 0
    or v_remaining - (v_installment_amount * (v_future_count - 1)) <= 0 then
    raise exception 'Remaining sale balance is too small for four installments' using errcode = '22023';
  end if;

  update public.sales
  set payment_plan = 'emi',
      payment_status = case when v_initial > 0 then 'partial' else 'pending' end,
      initial_payment_amount = v_initial,
      installment_count = 4,
      payment_frequency = 'monthly',
      custom_interval_days = null,
      first_due_date = (v_anchor_date + interval '1 month')::date
  where id = v_sale.id and tenant_id = v_tenant_id;

  if v_initial > 0 then
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values
      (v_tenant_id, v_sale.id, 1, v_initial, v_initial, p_payment_date, 'paid')
    returning id into v_schedule_id;

    insert into public.customer_sale_payment_transactions
      (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
       payment_date, notes, idempotency_key, created_by)
    values
      (v_tenant_id, v_sale.id, v_schedule_id, 'payment', v_initial, p_payment_method,
       p_payment_date, 'Customer EMI installment 1 (advance)', gen_random_uuid(), v_user_id);
  end if;

  for v_index in v_start_index..4 loop
    v_future_index := v_index - v_start_index + 1;
    v_amount := case
      when v_future_index = v_future_count
        then v_remaining - (v_installment_amount * (v_future_count - 1))
      else v_installment_amount
    end;
    v_due_date := (
      v_anchor_date
      + (v_index - case when v_initial > 0 then 1 else 0 end) * interval '1 month'
    )::date;
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values
      (v_tenant_id, v_sale.id, v_index, v_amount, 0, v_due_date, 'pending');
  end loop;

  return v_sale.id;
end;
$$;
