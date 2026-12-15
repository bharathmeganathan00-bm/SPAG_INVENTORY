-- Add customer-side payment schedules and an auditable payment ledger for sales.

alter table public.sales
  add column if not exists payment_plan text not null default 'untracked',
  add column if not exists payment_status text not null default 'untracked',
  add column if not exists initial_payment_amount numeric(12,2) not null default 0,
  add column if not exists installment_count integer,
  add column if not exists payment_frequency text,
  add column if not exists custom_interval_days integer,
  add column if not exists first_due_date date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_payment_plan_check'
  ) then
    alter table public.sales
      add constraint sales_payment_plan_check
      check (payment_plan in ('untracked', 'full', 'emi'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_payment_status_check'
  ) then
    alter table public.sales
      add constraint sales_payment_status_check
      check (payment_status in ('untracked', 'pending', 'partial', 'paid', 'refunded', 'cancelled'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_initial_payment_amount_check'
  ) then
    alter table public.sales
      add constraint sales_initial_payment_amount_check
      check (
        initial_payment_amount >= 0
        and initial_payment_amount <= total_amount
        and initial_payment_amount <> 'NaN'::numeric
      );
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_payment_frequency_check'
  ) then
    alter table public.sales
      add constraint sales_payment_frequency_check
      check (payment_frequency is null or payment_frequency in ('monthly', 'weekly', 'custom'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_installment_count_check'
  ) then
    alter table public.sales
      add constraint sales_installment_count_check
      check (installment_count is null or installment_count between 1 and 120);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_custom_interval_check'
  ) then
    alter table public.sales
      add constraint sales_custom_interval_check
      check (custom_interval_days is null or custom_interval_days between 1 and 3650);
  end if;
end;
$$;

create table if not exists public.customer_sale_payment_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  sale_id uuid not null,
  installment_number integer not null check (installment_number >= 0),
  amount numeric(12,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  paid_amount numeric(12,2) not null default 0
    check (paid_amount >= 0 and paid_amount <= amount and paid_amount <> 'NaN'::numeric),
  due_date date not null,
  payment_status text not null default 'pending'
    check (payment_status in ('pending', 'partial', 'paid', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (tenant_id, sale_id, installment_number),
  unique (tenant_id, id),
  constraint customer_sale_payment_schedules_sale_tenant_fkey
    foreign key (tenant_id, sale_id) references public.sales(tenant_id, id) on delete restrict,
  check (
    (payment_status = 'pending' and paid_amount = 0)
    or (payment_status = 'partial' and paid_amount > 0 and paid_amount < amount)
    or (payment_status = 'paid' and paid_amount = amount)
    or payment_status = 'cancelled'
  )
);

create table if not exists public.customer_sale_payment_transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  sale_id uuid not null,
  schedule_id uuid not null,
  transaction_type text not null check (transaction_type in ('payment', 'refund')),
  amount numeric(12,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  payment_method text not null check (payment_method in ('cash', 'bank_transfer', 'upi')),
  payment_date date not null,
  reference text not null default '',
  notes text not null default '',
  idempotency_key uuid not null,
  related_transaction_id uuid references public.customer_sale_payment_transactions(id) on delete restrict,
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  constraint customer_sale_payment_transactions_sale_tenant_fkey
    foreign key (tenant_id, sale_id) references public.sales(tenant_id, id) on delete restrict,
  constraint customer_sale_payment_transactions_schedule_tenant_fkey
    foreign key (tenant_id, schedule_id) references public.customer_sale_payment_schedules(tenant_id, id) on delete restrict,
  check (
    (transaction_type = 'payment' and related_transaction_id is null)
    or (transaction_type = 'refund' and related_transaction_id is not null)
  )
);

create unique index if not exists customer_sale_payment_refund_once_idx
  on public.customer_sale_payment_transactions (tenant_id, related_transaction_id)
  where transaction_type = 'refund';
create index if not exists customer_sale_payment_schedules_due_idx
  on public.customer_sale_payment_schedules (tenant_id, payment_status, due_date);
create index if not exists customer_sale_payment_transactions_sale_idx
  on public.customer_sale_payment_transactions (tenant_id, sale_id, payment_date desc);
create index if not exists customer_sale_payment_transactions_schedule_idx
  on public.customer_sale_payment_transactions (tenant_id, schedule_id, payment_date desc);

alter table public.customer_sale_payment_schedules enable row level security;
alter table public.customer_sale_payment_transactions enable row level security;
revoke all on public.customer_sale_payment_schedules, public.customer_sale_payment_transactions from anon, authenticated;
grant select on public.customer_sale_payment_schedules, public.customer_sale_payment_transactions to authenticated;

drop policy if exists customer_sale_payment_schedules_manager_read on public.customer_sale_payment_schedules;
create policy customer_sale_payment_schedules_manager_read
  on public.customer_sale_payment_schedules for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

drop policy if exists customer_sale_payment_transactions_manager_read on public.customer_sale_payment_transactions;
create policy customer_sale_payment_transactions_manager_read
  on public.customer_sale_payment_transactions for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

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
    or p_installment_count is null or p_installment_count < 1 or p_installment_count > 120
    or p_first_due_date is null
    or p_payment_frequency is null or p_payment_frequency not in ('monthly', 'weekly', 'custom')
    or (p_payment_frequency = 'custom' and (p_custom_interval_days is null or p_custom_interval_days not between 1 and 3650))
    or (p_payment_frequency <> 'custom' and p_custom_interval_days is not null)
    or (v_initial > 0 and (
      p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi')
      or p_payment_date is null
    )) then
    raise exception 'EMI advance, count, due date, or frequency is invalid' using errcode = '22023';
  end if;

  update public.sales
  set payment_plan = 'emi',
      payment_status = case when v_initial > 0 then 'partial' else 'pending' end,
      initial_payment_amount = v_initial,
      installment_count = p_installment_count,
      payment_frequency = p_payment_frequency,
      custom_interval_days = p_custom_interval_days,
      first_due_date = p_first_due_date
  where id = v_sale.id and tenant_id = v_tenant_id;

  if v_initial > 0 then
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values
      (v_tenant_id, v_sale.id, 0, v_initial, v_initial, coalesce(p_payment_date, current_date), 'paid')
    returning id into v_schedule_id;

    insert into public.customer_sale_payment_transactions
      (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
       payment_date, notes, idempotency_key, created_by)
    values
      (v_tenant_id, v_sale.id, v_schedule_id, 'payment', v_initial, p_payment_method,
       p_payment_date, 'Customer EMI advance', gen_random_uuid(), v_user_id);
  end if;

  v_remaining := v_sale.total_amount - v_initial;
  v_installment_amount := round(v_remaining / p_installment_count, 2);
  if v_installment_amount <= 0 then
    raise exception 'Remaining sale balance is too small for this installment count' using errcode = '22023';
  end if;

  for v_index in 1..p_installment_count loop
    v_amount := case
      when v_index = p_installment_count
        then v_remaining - (v_installment_amount * (p_installment_count - 1))
      else v_installment_amount
    end;
    v_due_date := case
      when p_payment_frequency = 'weekly' then p_first_due_date + ((v_index - 1) * 7)
      when p_payment_frequency = 'custom' then p_first_due_date + ((v_index - 1) * p_custom_interval_days)
      else (p_first_due_date + ((v_index - 1) * interval '1 month'))::date
    end;
    insert into public.customer_sale_payment_schedules
      (tenant_id, sale_id, installment_number, amount, paid_amount, due_date, payment_status)
    values
      (v_tenant_id, v_sale.id, v_index, v_amount, 0, v_due_date, 'pending');
  end loop;
  return v_sale.id;
end;
$$;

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
    or p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi')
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

create or replace function public.cancel_vendor_sale(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_sale public.sales%rowtype;
  v_item record;
  v_schedule public.customer_sale_payment_schedules%rowtype;
  v_payment public.customer_sale_payment_transactions%rowtype;
  v_stock_before integer;
  v_total_paid numeric(12,2);
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to cancel sales' using errcode = '42501';
  end if;

  select * into v_sale from public.sales
  where id = p_sale_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Sale was not found' using errcode = 'P0002'; end if;
  if v_sale.status = 'cancelled' then raise exception 'Sale has already been cancelled' using errcode = '22023'; end if;

  select coalesce(sum(case when transaction_type = 'payment' then amount else 0 end), 0)
  into v_total_paid
  from public.customer_sale_payment_transactions
  where sale_id = v_sale.id and tenant_id = v_tenant_id;

  for v_schedule in
    select * from public.customer_sale_payment_schedules
    where sale_id = v_sale.id and tenant_id = v_tenant_id
    for update
  loop
    if v_schedule.paid_amount > 0 then
      for v_payment in
        select payment_row.* from public.customer_sale_payment_transactions payment_row
        where payment_row.sale_id = v_sale.id and payment_row.schedule_id = v_schedule.id
          and payment_row.tenant_id = v_tenant_id and payment_row.transaction_type = 'payment'
          and not exists (
            select 1 from public.customer_sale_payment_transactions refund
            where refund.related_transaction_id = payment_row.id
              and refund.tenant_id = v_tenant_id
          )
        order by payment_row.created_at
        for update of payment_row
      loop
        insert into public.customer_sale_payment_transactions
          (tenant_id, sale_id, schedule_id, transaction_type, amount, payment_method,
           payment_date, reference, notes, idempotency_key, related_transaction_id, created_by)
        values
          (v_tenant_id, v_sale.id, v_schedule.id, 'refund', v_payment.amount,
           v_payment.payment_method, current_date, v_payment.reference,
           'Refund recorded when sale was cancelled', gen_random_uuid(), v_payment.id, v_user_id);
      end loop;
      update public.customer_sale_payment_schedules
      set paid_amount = 0, payment_status = 'cancelled'
      where id = v_schedule.id and tenant_id = v_tenant_id;
    else
      update public.customer_sale_payment_schedules
      set payment_status = 'cancelled'
      where id = v_schedule.id and tenant_id = v_tenant_id;
    end if;
  end loop;

  for v_item in
    select * from public.sale_items
    where sale_id = v_sale.id and tenant_id = v_tenant_id
  loop
    update public.vendor_products
    set stock_quantity = stock_quantity + v_item.quantity, updated_at = clock_timestamp()
    where id = v_item.product_id and tenant_id = v_tenant_id
    returning stock_quantity - v_item.quantity into v_stock_before;
    if not found then
      raise exception 'Product % no longer exists; sale cannot be safely reversed', v_item.product_name using errcode = '23503';
    end if;
    insert into public.vendor_stock_movements
      (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
       stock_before, stock_after, unit_purchase_price, related_sale_id, note, created_by)
    values
      (v_tenant_id, v_item.product_id, v_item.vendor_id, v_item.product_name, 'cancellation',
       v_item.quantity, v_stock_before, v_stock_before + v_item.quantity,
       v_item.purchase_price, v_sale.id, 'Sale cancelled; stock restored', v_user_id);
  end loop;

  update public.sales
  set status = 'cancelled',
      payment_status = case when v_total_paid > 0 then 'refunded' else 'cancelled' end,
      cancelled_at = clock_timestamp(), cancelled_by = v_user_id
  where id = v_sale.id and tenant_id = v_tenant_id;
end;
$$;

revoke all on function public.complete_vendor_sale_with_terms(text, text, uuid, integer, numeric, text, text, numeric, text, date, integer, date, text, integer) from public, anon, authenticated;
revoke all on function public.record_customer_sale_payment(uuid, uuid, numeric, text, date, text, text, uuid) from public, anon, authenticated;
revoke all on function public.cancel_vendor_sale(uuid) from public, anon, authenticated;
grant execute on function public.complete_vendor_sale_with_terms(text, text, uuid, integer, numeric, text, text, numeric, text, date, integer, date, text, integer) to authenticated;
grant execute on function public.record_customer_sale_payment(uuid, uuid, numeric, text, date, text, text, uuid) to authenticated;
grant execute on function public.cancel_vendor_sale(uuid) to authenticated;
