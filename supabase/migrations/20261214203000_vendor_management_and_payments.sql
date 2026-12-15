-- Expand purchase payment tracking and add safe vendor archival.

alter table public.vendors
  add column if not exists status text not null default 'active',
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references public.app_users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendors'::regclass
      and conname = 'vendors_status_check'
  ) then
    alter table public.vendors
      add constraint vendors_status_check check (status in ('active', 'archived'));
  end if;
end;
$$;

alter table public.vendor_stock_movements
  add column if not exists purchase_reference text,
  add column if not exists payment_frequency text,
  add column if not exists custom_interval_days integer;

update public.vendor_stock_movements
set purchase_reference = 'PUR-' || upper(substr(replace(id::text, '-', ''), 1, 10))
where movement_type = 'purchase' and purchase_reference is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendor_stock_movements'::regclass
      and conname = 'vendor_stock_movements_payment_frequency_check'
  ) then
    alter table public.vendor_stock_movements
      add constraint vendor_stock_movements_payment_frequency_check
      check (payment_frequency is null or payment_frequency in ('monthly', 'weekly', 'custom'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendor_stock_movements'::regclass
      and conname = 'vendor_stock_movements_custom_interval_check'
  ) then
    alter table public.vendor_stock_movements
      add constraint vendor_stock_movements_custom_interval_check
      check (custom_interval_days is null or custom_interval_days between 1 and 3650);
  end if;
end;
$$;

create unique index if not exists vendor_stock_movements_purchase_reference_unique
  on public.vendor_stock_movements (tenant_id, purchase_reference)
  where purchase_reference is not null;
create index if not exists vendors_tenant_status_name_idx
  on public.vendors (tenant_id, status, name);

alter table public.vendor_purchase_payments
  add column if not exists paid_amount numeric(12,2) not null default 0,
  add column if not exists payment_frequency text,
  add column if not exists custom_interval_days integer;

update public.vendor_purchase_payments
set paid_amount = amount
where payment_status = 'paid' and paid_amount = 0;

update public.vendor_purchase_payments
set payment_method = 'cash'
where payment_status = 'paid' and payment_method is null;

update public.vendor_purchase_payments payment
set payment_frequency = 'monthly'
from public.vendor_stock_movements movement
where payment.purchase_movement_id = movement.id
  and movement.payment_plan = 'emi'
  and payment.installment_number > 0
  and payment.payment_frequency is null;

alter table public.vendor_purchase_payments
  drop constraint if exists vendor_purchase_payments_payment_status_check;
alter table public.vendor_purchase_payments
  add constraint vendor_purchase_payments_payment_status_check
  check (payment_status in ('pending', 'partial', 'paid'));

do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.vendor_purchase_payments'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) like '%paid_at%'
        or pg_get_constraintdef(oid) like '%payment_method%'
      )
  loop
    execute format('alter table public.vendor_purchase_payments drop constraint %I', v_constraint.conname);
  end loop;

  alter table public.vendor_purchase_payments
    add constraint vendor_purchase_payments_paid_state_check
    check (
      (payment_status = 'pending' and paid_amount = 0 and paid_at is null)
      or (payment_status = 'partial' and paid_amount > 0 and paid_amount < amount and paid_at is null)
      or (payment_status = 'paid' and paid_amount = amount and paid_at is not null)
    );
  alter table public.vendor_purchase_payments
    add constraint vendor_purchase_payments_payment_method_check
    check (payment_method is null or payment_method in ('cash', 'bank_transfer', 'upi', 'cheque'));
  alter table public.vendor_purchase_payments
    add constraint vendor_purchase_payments_paid_method_check
    check (payment_status <> 'paid' or payment_method is not null);
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendor_purchase_payments'::regclass
      and conname = 'vendor_purchase_payments_paid_amount_check'
  ) then
    alter table public.vendor_purchase_payments
      add constraint vendor_purchase_payments_paid_amount_check
      check (paid_amount >= 0 and paid_amount <= amount and paid_amount <> 'NaN'::numeric);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendor_purchase_payments'::regclass
      and conname = 'vendor_purchase_payments_frequency_check'
  ) then
    alter table public.vendor_purchase_payments
      add constraint vendor_purchase_payments_frequency_check
      check (payment_frequency is null or payment_frequency in ('monthly', 'weekly', 'custom'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendor_purchase_payments'::regclass
      and conname = 'vendor_purchase_payments_custom_interval_check'
  ) then
    alter table public.vendor_purchase_payments
      add constraint vendor_purchase_payments_custom_interval_check
      check (custom_interval_days is null or custom_interval_days between 1 and 3650);
  end if;
end;
$$;

create table if not exists public.vendor_cheques (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  purchase_movement_id uuid not null references public.vendor_stock_movements(id) on delete restrict,
  payment_schedule_id uuid not null references public.vendor_purchase_payments(id) on delete restrict,
  legacy_payment_schedule_id uuid unique,
  cheque_number text not null,
  bank_name text not null,
  cheque_date date not null,
  cheque_amount numeric(12,2) not null check (cheque_amount > 0 and cheque_amount <> 'NaN'::numeric),
  status text not null default 'pending' check (status in ('pending', 'cleared', 'bounced', 'cancelled')),
  status_at timestamptz not null default now(),
  status_by uuid references public.app_users(id) on delete set null,
  notes text not null default '',
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.vendor_cheques
  add column if not exists legacy_payment_schedule_id uuid;
create unique index if not exists vendor_cheques_legacy_schedule_unique
  on public.vendor_cheques (legacy_payment_schedule_id)
  where legacy_payment_schedule_id is not null;

create table if not exists public.vendor_cheque_status_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  cheque_id uuid not null references public.vendor_cheques(id) on delete restrict,
  previous_status text,
  new_status text not null check (new_status in ('pending', 'cleared', 'bounced', 'cancelled')),
  note text not null default '',
  request_key uuid not null,
  changed_by uuid references public.app_users(id) on delete set null,
  changed_at timestamptz not null default now(),
  unique (tenant_id, request_key)
);

create index if not exists vendor_cheques_purchase_idx
  on public.vendor_cheques (tenant_id, purchase_movement_id, status);
create index if not exists vendor_cheque_history_cheque_idx
  on public.vendor_cheque_status_history (tenant_id, cheque_id, changed_at desc);

insert into public.vendor_cheques
  (tenant_id, purchase_movement_id, payment_schedule_id, legacy_payment_schedule_id,
   cheque_number, bank_name, cheque_date, cheque_amount, status, status_at, status_by,
   notes, created_by, created_at)
select
  payment.tenant_id, payment.purchase_movement_id, payment.id, payment.id,
  payment.cheque_number, payment.bank_name, coalesce(payment.due_date, payment.created_at::date),
  payment.amount,
  case when payment.payment_status = 'paid' then 'cleared' else 'pending' end,
  coalesce(payment.paid_at, payment.created_at),
  payment.paid_by,
  payment.notes, payment.created_by, payment.created_at
from public.vendor_purchase_payments payment
where payment.payment_method = 'cheque'
  and payment.cheque_number is not null
  and payment.bank_name is not null
  and payment.amount > 0
  and not exists (
    select 1 from public.vendor_cheques cheque
    where cheque.legacy_payment_schedule_id = payment.id
  );

insert into public.vendor_cheque_status_history
  (tenant_id, cheque_id, previous_status, new_status, note, request_key, changed_by, changed_at)
select cheque.tenant_id, cheque.id, null, cheque.status, 'Imported from existing purchase payment',
       gen_random_uuid(), cheque.status_by, cheque.status_at
from public.vendor_cheques cheque
where cheque.legacy_payment_schedule_id is not null
  and not exists (
    select 1 from public.vendor_cheque_status_history history
    where history.cheque_id = cheque.id
  );

create table if not exists public.vendor_purchase_payment_transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  purchase_movement_id uuid not null references public.vendor_stock_movements(id) on delete restrict,
  payment_schedule_id uuid not null references public.vendor_purchase_payments(id) on delete restrict,
  cheque_id uuid references public.vendor_cheques(id) on delete restrict,
  transaction_type text not null check (transaction_type in ('payment', 'reversal')),
  amount numeric(12,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  payment_method text not null check (payment_method in ('cash', 'bank_transfer', 'upi', 'cheque')),
  payment_date date not null,
  reference text not null default '',
  notes text not null default '',
  idempotency_key uuid not null,
  related_transaction_id uuid references public.vendor_purchase_payment_transactions(id) on delete restrict,
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  check (
    (transaction_type = 'payment' and related_transaction_id is null)
    or (transaction_type = 'reversal' and related_transaction_id is not null)
  ),
  check ((payment_method = 'cheque' and cheque_id is not null) or (payment_method <> 'cheque' and cheque_id is null))
);

create index if not exists vendor_payment_transactions_purchase_idx
  on public.vendor_purchase_payment_transactions (tenant_id, purchase_movement_id, payment_date desc);
create index if not exists vendor_payment_transactions_schedule_idx
  on public.vendor_purchase_payment_transactions (tenant_id, payment_schedule_id, payment_date desc);

insert into public.vendor_purchase_payment_transactions
  (tenant_id, purchase_movement_id, payment_schedule_id, cheque_id, transaction_type,
   amount, payment_method, payment_date, reference, notes, idempotency_key, created_by, created_at)
select
  payment.tenant_id, payment.purchase_movement_id, payment.id, cheque.id, 'payment',
  payment.paid_amount,
  case
    when payment.payment_method = 'cheque' and cheque.id is null then 'cash'
    else coalesce(payment.payment_method, 'cash')
  end,
  coalesce(payment.paid_at::date, payment.created_at::date), payment.reference,
  payment.notes, gen_random_uuid(), payment.paid_by, coalesce(payment.paid_at, payment.created_at)
from public.vendor_purchase_payments payment
left join public.vendor_cheques cheque
  on cheque.legacy_payment_schedule_id = payment.id
where payment.payment_status = 'paid'
  and payment.paid_amount > 0
  and not exists (
    select 1 from public.vendor_purchase_payment_transactions transaction_row
    where transaction_row.payment_schedule_id = payment.id
      and transaction_row.transaction_type = 'payment'
  );

alter table public.vendor_purchase_payment_transactions enable row level security;
alter table public.vendor_cheques enable row level security;
alter table public.vendor_cheque_status_history enable row level security;

revoke all on public.vendor_purchase_payments, public.vendor_purchase_payment_transactions,
  public.vendor_cheques, public.vendor_cheque_status_history from anon, authenticated;
grant select on public.vendor_purchase_payments, public.vendor_purchase_payment_transactions,
  public.vendor_cheques, public.vendor_cheque_status_history to authenticated;

drop policy if exists vendor_purchase_payments_manager_read on public.vendor_purchase_payments;
drop policy if exists vendor_payment_transactions_manager_read on public.vendor_purchase_payment_transactions;
drop policy if exists vendor_cheques_manager_read on public.vendor_cheques;
drop policy if exists vendor_cheque_history_manager_read on public.vendor_cheque_status_history;
create policy vendor_purchase_payments_manager_read on public.vendor_purchase_payments for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());
create policy vendor_payment_transactions_manager_read on public.vendor_purchase_payment_transactions for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());
create policy vendor_cheques_manager_read on public.vendor_cheques for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());
create policy vendor_cheque_history_manager_read on public.vendor_cheque_status_history for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

revoke all on public.vendors from authenticated;
grant select on public.vendors to authenticated;
grant insert (name, contact_number, address, notes) on public.vendors to authenticated;
grant update (name, contact_number, address, notes, updated_at) on public.vendors to authenticated;

drop policy if exists vendor_products_active_vendor_check on public.vendor_products;
create policy vendor_products_active_vendor_check on public.vendor_products as restrictive for all to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id())
  with check (
    public.is_manager_or_admin()
    and tenant_id = public.current_tenant_id()
    and exists (
      select 1 from public.vendors vendor
      where vendor.id = vendor_products.vendor_id
        and vendor.tenant_id = vendor_products.tenant_id
        and vendor.status = 'active'
    )
  );

create or replace function public.record_vendor_purchase_payment(
  p_purchase_movement_id uuid,
  p_payment_schedule_id uuid,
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
  v_movement public.vendor_stock_movements%rowtype;
  v_schedule public.vendor_purchase_payments%rowtype;
  v_existing public.vendor_purchase_payment_transactions%rowtype;
  v_total_paid numeric(12,2);
  v_pending_cheques numeric(12,2);
  v_transaction_id uuid;
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to record vendor payments' using errcode = '42501';
  end if;
  if p_idempotency_key is null then raise exception 'Payment request key is required' using errcode = '22023'; end if;

  select * into v_movement from public.vendor_stock_movements
  where id = p_purchase_movement_id and tenant_id = v_tenant_id and movement_type = 'purchase'
  for update;
  if not found then raise exception 'Vendor purchase was not found' using errcode = 'P0002'; end if;

  select * into v_existing from public.vendor_purchase_payment_transactions
  where tenant_id = v_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.purchase_movement_id <> p_purchase_movement_id
      or v_existing.payment_schedule_id <> p_payment_schedule_id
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

  select * into v_schedule from public.vendor_purchase_payments
  where id = p_payment_schedule_id and purchase_movement_id = p_purchase_movement_id
    and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Payment schedule was not found' using errcode = 'P0002'; end if;
  select * into v_existing from public.vendor_purchase_payment_transactions
  where tenant_id = v_tenant_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.purchase_movement_id <> p_purchase_movement_id
      or v_existing.payment_schedule_id <> p_payment_schedule_id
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

  if p_amount is null or p_amount = 'NaN'::numeric or p_amount <= 0
    or p_amount <> round(p_amount, 2)
    or p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi')
    or p_payment_date is null then
    raise exception 'Payment amount, method, and date must be valid' using errcode = '22023';
  end if;

  select coalesce(sum(paid_amount), 0) into v_total_paid
  from public.vendor_purchase_payments
  where purchase_movement_id = v_movement.id and tenant_id = v_tenant_id;
  select coalesce(sum(cheque_amount), 0) into v_pending_cheques
  from public.vendor_cheques
  where purchase_movement_id = v_movement.id and tenant_id = v_tenant_id and status = 'pending';
  if p_amount > v_schedule.amount - v_schedule.paid_amount
    or p_amount > v_movement.purchase_total - v_total_paid - v_pending_cheques then
    raise exception 'Payment exceeds the remaining amount due' using errcode = '22023';
  end if;

  insert into public.vendor_purchase_payment_transactions
    (tenant_id, purchase_movement_id, payment_schedule_id, transaction_type, amount,
     payment_method, payment_date, reference, notes, idempotency_key, created_by)
  values
    (v_tenant_id, v_movement.id, v_schedule.id, 'payment', p_amount,
     p_payment_method, p_payment_date, coalesce(p_reference, ''), coalesce(p_notes, ''),
     p_idempotency_key, v_user_id)
  returning id into v_transaction_id;

  update public.vendor_purchase_payments
  set paid_amount = paid_amount + p_amount,
      payment_status = case when paid_amount + p_amount >= amount then 'paid' else 'partial' end,
      paid_at = case
        when paid_amount + p_amount >= amount
          then p_payment_date::timestamp at time zone 'Asia/Kolkata'
        else null
      end,
      payment_method = case when paid_amount + p_amount >= amount then p_payment_method else null end,
      reference = case when paid_amount + p_amount >= amount then coalesce(p_reference, '') else reference end
  where id = v_schedule.id and tenant_id = v_tenant_id;
  return v_transaction_id;
end;
$$;

create or replace function public.receive_vendor_stock_with_terms(
  p_product_id uuid,
  p_quantity integer,
  p_unit_purchase_price numeric,
  p_note text,
  p_payment_plan text,
  p_initial_payment numeric,
  p_payment_method text,
  p_payment_date date,
  p_payment_reference text,
  p_payment_notes text,
  p_installment_count integer,
  p_first_due_date date,
  p_payment_frequency text,
  p_custom_interval_days integer,
  p_cheque_number text,
  p_bank_name text,
  p_cheque_date date,
  p_cheque_amount numeric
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
  v_vendor_id uuid;
  v_vendor_status text;
  v_product public.vendor_products%rowtype;
  v_movement_id uuid;
  v_purchase_reference text;
  v_schedule_id uuid;
  v_cheque_id uuid;
  v_total numeric(12,2);
  v_remaining numeric(12,2);
  v_installment_amount numeric(12,2);
  v_amount numeric(12,2);
  v_due_date date;
  v_index integer;
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to receive vendor stock' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 1
    or p_unit_purchase_price is null or p_unit_purchase_price < 0
    or p_unit_purchase_price = 'NaN'::numeric
    or p_unit_purchase_price <> round(p_unit_purchase_price, 2)
    or p_payment_plan is null or p_payment_plan not in ('full_paid', 'emi', 'cheque') then
    raise exception 'Quantity, purchase price, or payment option is invalid' using errcode = '22023';
  end if;

  select product.vendor_id into v_vendor_id
  from public.vendor_products product
  where product.id = p_product_id and product.tenant_id = v_tenant_id;
  if not found then raise exception 'Vendor product was not found' using errcode = 'P0002'; end if;
  select status into v_vendor_status from public.vendors
  where id = v_vendor_id and tenant_id = v_tenant_id
  for update;
  if v_vendor_status is distinct from 'active' then
    raise exception 'Archived vendors cannot receive new purchases' using errcode = '22023';
  end if;
  select * into v_product from public.vendor_products
  where id = p_product_id and tenant_id = v_tenant_id and vendor_id = v_vendor_id and is_active
  for update;
  if not found then raise exception 'Vendor product is inactive' using errcode = 'P0002'; end if;

  v_total := p_quantity * round(p_unit_purchase_price, 2);
  if p_payment_plan = 'full_paid' then
    if p_initial_payment is null or p_initial_payment = 'NaN'::numeric
      or p_initial_payment < 0 or p_initial_payment > v_total
      or p_initial_payment <> round(p_initial_payment, 2)
      or (p_initial_payment > 0 and (
        p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi')
        or p_payment_date is null
      )) then
      raise exception 'Enter a valid payment amount, method, and date' using errcode = '22023';
    end if;
  elsif p_payment_plan = 'emi' then
    if p_initial_payment is null or p_initial_payment = 'NaN'::numeric
      or p_initial_payment < 0 or p_initial_payment >= v_total
      or p_initial_payment <> round(p_initial_payment, 2)
      or p_installment_count is null or p_installment_count < 1 or p_installment_count > 120
      or p_first_due_date is null
      or p_payment_frequency is null or p_payment_frequency not in ('monthly', 'weekly', 'custom')
      or (p_payment_frequency = 'custom' and (p_custom_interval_days is null or p_custom_interval_days not between 1 and 3650))
      or (p_payment_frequency <> 'custom' and p_custom_interval_days is not null)
      or (p_initial_payment > 0 and (
        p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi')
        or p_payment_date is null
      )) then
      raise exception 'EMI terms, advance, due date, or frequency are invalid' using errcode = '22023';
    end if;
  elsif p_initial_payment is distinct from 0
    or p_cheque_amount is null or p_cheque_amount = 'NaN'::numeric
    or p_cheque_amount <= 0 or p_cheque_amount > v_total
    or p_cheque_amount <> round(p_cheque_amount, 2)
    or nullif(btrim(p_cheque_number), '') is null
    or nullif(btrim(p_bank_name), '') is null
    or p_cheque_date is null then
    raise exception 'Cheque details and an amount within the purchase total are required' using errcode = '22023';
  end if;

  update public.vendor_products
  set stock_quantity = stock_quantity + p_quantity,
      purchase_price = p_unit_purchase_price,
      updated_at = clock_timestamp()
  where id = v_product.id and tenant_id = v_tenant_id
  returning * into v_product;

  v_purchase_reference := 'PUR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.vendor_stock_movements
    (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
     stock_before, stock_after, unit_purchase_price, note, created_by, purchase_total,
     payment_plan, purchase_reference, payment_frequency, custom_interval_days)
  values
    (v_tenant_id, v_product.id, v_product.vendor_id, v_product.name, 'purchase',
     p_quantity, v_product.stock_quantity - p_quantity, v_product.stock_quantity,
     p_unit_purchase_price, coalesce(p_note, ''), v_user_id, v_total, p_payment_plan,
     v_purchase_reference,
     case when p_payment_plan = 'emi' then p_payment_frequency end,
     case when p_payment_plan = 'emi' then p_custom_interval_days end)
  returning id into v_movement_id;

  if p_payment_plan = 'full_paid' then
    insert into public.vendor_purchase_payments
      (tenant_id, purchase_movement_id, installment_number, amount, paid_amount,
       payment_status, due_date, notes, created_by)
    values
      (v_tenant_id, v_movement_id, 0, v_total, 0, 'pending',
       coalesce(p_payment_date, current_date), coalesce(p_note, ''), v_user_id)
    returning id into v_schedule_id;
    if p_initial_payment > 0 then
      perform public.record_vendor_purchase_payment(
        v_movement_id, v_schedule_id, p_initial_payment, p_payment_method,
        p_payment_date, p_payment_reference, p_payment_notes, gen_random_uuid()
      );
    end if;
  elsif p_payment_plan = 'emi' then
    v_remaining := v_total - p_initial_payment;
    v_installment_amount := round(v_remaining / p_installment_count, 2);
    if v_installment_amount <= 0 then
      raise exception 'Remaining balance is too small for the selected instalment count' using errcode = '22023';
    end if;
    if p_initial_payment > 0 then
      insert into public.vendor_purchase_payments
        (tenant_id, purchase_movement_id, installment_number, amount, paid_amount,
         payment_status, notes, created_by)
      values
        (v_tenant_id, v_movement_id, 0, p_initial_payment, 0, 'pending', 'Advance payment', v_user_id)
      returning id into v_schedule_id;
      perform public.record_vendor_purchase_payment(
        v_movement_id, v_schedule_id, p_initial_payment, p_payment_method,
        p_payment_date, p_payment_reference, p_payment_notes, gen_random_uuid()
      );
    end if;
    for v_index in 1..p_installment_count loop
      v_amount := case
        when v_index = p_installment_count
          then v_remaining - (v_installment_amount * (p_installment_count - 1))
        else v_installment_amount
      end;
      v_due_date := case
        when p_payment_frequency = 'weekly'
          then p_first_due_date + ((v_index - 1) * 7)
        when p_payment_frequency = 'custom'
          then p_first_due_date + ((v_index - 1) * p_custom_interval_days)
        else (p_first_due_date + ((v_index - 1) * interval '1 month'))::date
      end;
      insert into public.vendor_purchase_payments
        (tenant_id, purchase_movement_id, installment_number, amount, paid_amount,
         due_date, payment_status, payment_frequency, custom_interval_days, notes, created_by)
      values
        (v_tenant_id, v_movement_id, v_index, v_amount, 0, v_due_date, 'pending',
         p_payment_frequency, p_custom_interval_days, 'EMI instalment', v_user_id);
    end loop;
  else
    insert into public.vendor_purchase_payments
      (tenant_id, purchase_movement_id, installment_number, amount, paid_amount,
       due_date, payment_status, notes, created_by)
    values
      (v_tenant_id, v_movement_id, 0, v_total, 0, p_cheque_date, 'pending', coalesce(p_note, ''), v_user_id)
    returning id into v_schedule_id;
    insert into public.vendor_cheques
      (tenant_id, purchase_movement_id, payment_schedule_id, cheque_number, bank_name,
       cheque_date, cheque_amount, status, status_by, notes, created_by)
    values
      (v_tenant_id, v_movement_id, v_schedule_id, btrim(p_cheque_number), btrim(p_bank_name),
       p_cheque_date, p_cheque_amount, 'pending', v_user_id, coalesce(p_payment_notes, ''), v_user_id)
    returning id into v_cheque_id;
    insert into public.vendor_cheque_status_history
      (tenant_id, cheque_id, previous_status, new_status, note, request_key, changed_by)
    values
      (v_tenant_id, v_cheque_id, null, 'pending', 'Cheque recorded', gen_random_uuid(), v_user_id);
  end if;
  return v_movement_id;
end;
$$;

create or replace function public.update_vendor_cheque_status(
  p_cheque_id uuid,
  p_new_status text,
  p_status_date date,
  p_note text,
  p_request_key uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_movement_id uuid;
  v_movement public.vendor_stock_movements%rowtype;
  v_schedule public.vendor_purchase_payments%rowtype;
  v_cheque public.vendor_cheques%rowtype;
  v_existing_status text;
  v_existing_request_status text;
  v_existing_request_cheque uuid;
  v_paid numeric(12,2);
  v_pending_other numeric(12,2);
  v_original public.vendor_purchase_payment_transactions%rowtype;
  v_transaction_id uuid;
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to update vendor cheques' using errcode = '42501';
  end if;
  if p_request_key is null or p_new_status not in ('pending', 'cleared', 'bounced', 'cancelled') then
    raise exception 'Cheque status or request key is invalid' using errcode = '22023';
  end if;
  select cheque_id, new_status
  into v_existing_request_cheque, v_existing_request_status
  from public.vendor_cheque_status_history
  where tenant_id = v_tenant_id and request_key = p_request_key;
  if found then
    if v_existing_request_cheque <> p_cheque_id or v_existing_request_status <> p_new_status then
      raise exception 'Cheque request key was already used' using errcode = '23505';
    end if;
    return;
  end if;

  select purchase_movement_id into v_movement_id
  from public.vendor_cheques where id = p_cheque_id and tenant_id = v_tenant_id;
  if not found then raise exception 'Cheque was not found' using errcode = 'P0002'; end if;
  select * into v_movement from public.vendor_stock_movements
  where id = v_movement_id and tenant_id = v_tenant_id
  for update;
  select * into v_schedule from public.vendor_purchase_payments
  where id = (select payment_schedule_id from public.vendor_cheques where id = p_cheque_id)
    and tenant_id = v_tenant_id
  for update;
  select * into v_cheque from public.vendor_cheques
  where id = p_cheque_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Cheque was not found' using errcode = 'P0002'; end if;
  v_existing_status := v_cheque.status;
  if v_existing_status = p_new_status then return; end if;

  if p_new_status = 'cleared' then
    if v_existing_status <> 'pending' then
      raise exception 'Only a pending cheque can be cleared' using errcode = '22023';
    end if;
    select coalesce(sum(paid_amount), 0) into v_paid
    from public.vendor_purchase_payments
    where purchase_movement_id = v_movement.id and tenant_id = v_tenant_id;
    select coalesce(sum(cheque_amount), 0) into v_pending_other
    from public.vendor_cheques
    where purchase_movement_id = v_movement.id and tenant_id = v_tenant_id
      and status = 'pending' and id <> v_cheque.id;
    if v_cheque.cheque_amount > v_schedule.amount - v_schedule.paid_amount
      or v_cheque.cheque_amount > v_movement.purchase_total - v_paid - v_pending_other then
      raise exception 'The cheque amount is greater than the outstanding balance' using errcode = '22023';
    end if;
    insert into public.vendor_purchase_payment_transactions
      (tenant_id, purchase_movement_id, payment_schedule_id, cheque_id, transaction_type,
       amount, payment_method, payment_date, reference, notes, idempotency_key, created_by)
    values
      (v_tenant_id, v_movement.id, v_schedule.id, v_cheque.id, 'payment',
       v_cheque.cheque_amount, 'cheque', coalesce(p_status_date, current_date),
       v_cheque.cheque_number, coalesce(p_note, 'Cheque cleared'), p_request_key, v_user_id)
    returning id into v_transaction_id;
    update public.vendor_purchase_payments
    set paid_amount = paid_amount + v_cheque.cheque_amount,
        payment_status = case when paid_amount + v_cheque.cheque_amount >= amount then 'paid' else 'partial' end,
        paid_at = case
          when paid_amount + v_cheque.cheque_amount >= amount
            then coalesce(p_status_date, current_date)::timestamp at time zone 'Asia/Kolkata'
          else null
        end,
        payment_method = case when paid_amount + v_cheque.cheque_amount >= amount then 'cheque' else null end
    where id = v_schedule.id and tenant_id = v_tenant_id;
  elsif p_new_status = 'bounced' and v_existing_status = 'pending' then
    null;
  elsif p_new_status = 'bounced' and v_existing_status = 'cleared' then
    select transaction_row.* into v_original
    from public.vendor_purchase_payment_transactions transaction_row
    where transaction_row.cheque_id = v_cheque.id
      and transaction_row.transaction_type = 'payment'
      and not exists (
        select 1 from public.vendor_purchase_payment_transactions reversal
        where reversal.related_transaction_id = transaction_row.id
      )
    order by transaction_row.created_at desc
    limit 1
    for update;
    if not found then raise exception 'Cleared cheque payment could not be located for reversal' using errcode = 'P0002'; end if;
    insert into public.vendor_purchase_payment_transactions
      (tenant_id, purchase_movement_id, payment_schedule_id, cheque_id, transaction_type,
       amount, payment_method, payment_date, reference, notes, idempotency_key,
       related_transaction_id, created_by)
    values
      (v_tenant_id, v_movement.id, v_schedule.id, v_cheque.id, 'reversal',
       v_original.amount, 'cheque', coalesce(p_status_date, current_date),
       v_cheque.cheque_number, coalesce(p_note, 'Bounced cheque reversal'),
       p_request_key, v_original.id, v_user_id);
    update public.vendor_purchase_payments
    set paid_amount = paid_amount - v_original.amount,
        payment_status = case
          when paid_amount - v_original.amount <= 0 then 'pending'
          when paid_amount - v_original.amount >= amount then 'paid'
          else 'partial'
        end,
        paid_at = case when paid_amount - v_original.amount >= amount then paid_at else null end,
        payment_method = case when paid_amount - v_original.amount >= amount then payment_method else null end
    where id = v_schedule.id and tenant_id = v_tenant_id;
  elsif p_new_status = 'pending' and v_existing_status = 'bounced' then
    null;
  elsif p_new_status = 'cancelled' and v_existing_status in ('pending', 'bounced') then
    null;
  else
    raise exception 'Unsupported cheque status transition: % to %', v_existing_status, p_new_status using errcode = '22023';
  end if;

  update public.vendor_cheques
  set status = p_new_status, status_at = clock_timestamp(), status_by = v_user_id,
      notes = case when coalesce(p_note, '') = '' then notes else p_note end
  where id = v_cheque.id and tenant_id = v_tenant_id;
  insert into public.vendor_cheque_status_history
    (tenant_id, cheque_id, previous_status, new_status, note, request_key, changed_by)
  values
    (v_tenant_id, v_cheque.id, v_existing_status, p_new_status, coalesce(p_note, ''),
     p_request_key, v_user_id);
end;
$$;

create or replace function public.archive_or_delete_vendor(p_vendor_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_vendor public.vendors%rowtype;
  v_has_history boolean;
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to delete or archive vendors' using errcode = '42501';
  end if;

  select * into v_vendor from public.vendors
  where id = p_vendor_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Vendor was not found' using errcode = 'P0002'; end if;

  select exists (select 1 from public.vendor_products where vendor_id = v_vendor.id and tenant_id = v_tenant_id)
    or exists (select 1 from public.vendor_stock_movements where vendor_id = v_vendor.id and tenant_id = v_tenant_id)
    or exists (select 1 from public.sale_items where vendor_id = v_vendor.id and tenant_id = v_tenant_id)
    or exists (
      select 1 from public.vendor_purchase_payments payment
      join public.vendor_stock_movements movement on movement.id = payment.purchase_movement_id
      where movement.vendor_id = v_vendor.id and movement.tenant_id = v_tenant_id
    )
    or exists (select 1 from public.vendor_cheques where purchase_movement_id in (
      select id from public.vendor_stock_movements where vendor_id = v_vendor.id and tenant_id = v_tenant_id
    ))
    into v_has_history;

  if v_has_history or v_vendor.status = 'archived' then
    update public.vendors
    set status = 'archived', archived_at = coalesce(archived_at, clock_timestamp()),
        archived_by = coalesce(archived_by, v_user_id), updated_at = clock_timestamp()
    where id = v_vendor.id and tenant_id = v_tenant_id;
    update public.vendor_products
    set is_active = false, updated_at = clock_timestamp()
    where vendor_id = v_vendor.id and tenant_id = v_tenant_id;
    return 'archived';
  end if;

  delete from public.vendors where id = v_vendor.id and tenant_id = v_tenant_id;
  return 'deleted';
end;
$$;

create or replace function public.create_vendor_product_with_purchase(
  p_vendor_id uuid,
  p_name text,
  p_category text,
  p_purchase_price numeric,
  p_selling_price numeric,
  p_min_selling_price numeric,
  p_max_selling_price numeric,
  p_initial_stock integer,
  p_image_url text,
  p_description text,
  p_payment_plan text,
  p_paid_amount numeric,
  p_payment_method text,
  p_installment_count integer,
  p_first_due_date date,
  p_cheque_number text,
  p_bank_name text,
  p_cheque_date date,
  p_note text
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
  v_vendor public.vendors%rowtype;
  v_product_id uuid;
  v_total numeric(12,2);
begin
  select role into v_role from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to create vendor products' using errcode = '42501';
  end if;
  select * into v_vendor from public.vendors
  where id = p_vendor_id and tenant_id = v_tenant_id
  for update;
  if not found or v_vendor.status <> 'active' then
    raise exception 'Select an active vendor before adding a product' using errcode = '22023';
  end if;
  if p_initial_stock is null or p_initial_stock < 0 then
    raise exception 'Initial stock must be zero or a positive whole number' using errcode = '22023';
  end if;

  v_product_id := public.create_vendor_product(
    p_vendor_id, p_name, p_category, p_purchase_price, p_selling_price,
    p_min_selling_price, p_max_selling_price, 0, p_image_url, p_description
  );
  if p_initial_stock > 0 then
    v_total := p_initial_stock * p_purchase_price;
    perform public.receive_vendor_stock_with_terms(
      v_product_id, p_initial_stock, p_purchase_price, p_note, p_payment_plan,
      p_paid_amount, p_payment_method, current_date, '', p_note,
      p_installment_count, p_first_due_date, 'monthly', null,
      p_cheque_number, p_bank_name, p_cheque_date,
      case when p_payment_plan = 'cheque' then v_total else null end
    );
  end if;
  return v_product_id;
end;
$$;

revoke all on function public.create_vendor_product(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text) from public, anon, authenticated;
revoke all on function public.receive_vendor_stock(uuid, integer, numeric, text) from public, anon, authenticated;
revoke all on function public.receive_vendor_stock_with_payment(uuid, integer, numeric, text, text, numeric, text, integer, date, text, text, date) from public, anon, authenticated;
revoke all on function public.settle_vendor_purchase_payment(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.record_vendor_purchase_payment(uuid, uuid, numeric, text, date, text, text, uuid) from public, anon;
revoke all on function public.receive_vendor_stock_with_terms(uuid, integer, numeric, text, text, numeric, text, date, text, text, integer, date, text, integer, text, text, date, numeric) from public, anon;
revoke all on function public.update_vendor_cheque_status(uuid, text, date, text, uuid) from public, anon;
revoke all on function public.archive_or_delete_vendor(uuid) from public, anon;
revoke all on function public.create_vendor_product_with_purchase(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text, text, numeric, text, integer, date, text, text, date, text) from public, anon;

grant execute on function public.record_vendor_purchase_payment(uuid, uuid, numeric, text, date, text, text, uuid) to authenticated;
grant execute on function public.receive_vendor_stock_with_terms(uuid, integer, numeric, text, text, numeric, text, date, text, text, integer, date, text, integer, text, text, date, numeric) to authenticated;
grant execute on function public.update_vendor_cheque_status(uuid, text, date, text, uuid) to authenticated;
grant execute on function public.archive_or_delete_vendor(uuid) to authenticated;
grant execute on function public.create_vendor_product_with_purchase(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text, text, numeric, text, integer, date, text, text, date, text) to authenticated;
