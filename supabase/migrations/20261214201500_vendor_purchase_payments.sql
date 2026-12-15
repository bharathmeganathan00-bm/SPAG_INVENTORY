-- Track vendor purchase payment terms and schedules without rewriting prior stock history.

alter table public.vendor_stock_movements
  add column if not exists purchase_total numeric(12,2),
  add column if not exists payment_plan text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendor_stock_movements'::regclass
      and conname = 'vendor_stock_movements_payment_plan_check'
  ) then
    alter table public.vendor_stock_movements
      add constraint vendor_stock_movements_payment_plan_check
      check (payment_plan is null or payment_plan in ('full_paid', 'emi', 'cheque'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.vendor_stock_movements'::regclass
      and conname = 'vendor_stock_movements_purchase_total_check'
  ) then
    alter table public.vendor_stock_movements
      add constraint vendor_stock_movements_purchase_total_check
      check (purchase_total is null or (purchase_total >= 0 and purchase_total <> 'NaN'::numeric));
  end if;
end;
$$;

create table if not exists public.vendor_purchase_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  purchase_movement_id uuid not null references public.vendor_stock_movements(id) on delete cascade,
  installment_number integer not null check (installment_number >= 0),
  amount numeric(12,2) not null check (amount >= 0 and amount <> 'NaN'::numeric),
  due_date date,
  payment_status text not null check (payment_status in ('pending', 'paid')),
  payment_method text check (payment_method in ('cash', 'bank_transfer', 'upi', 'cheque')),
  paid_at timestamptz,
  cheque_number text,
  bank_name text,
  reference text not null default '',
  notes text not null default '',
  created_by uuid references public.app_users(id) on delete set null,
  paid_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, purchase_movement_id, installment_number),
  check (
    (payment_status = 'pending' and paid_at is null)
    or (payment_status = 'paid' and paid_at is not null)
  ),
  check (payment_status = 'pending' or payment_method is not null)
);

alter table public.vendor_purchase_payments
  add column if not exists paid_by uuid references public.app_users(id) on delete set null;

create index if not exists vendor_purchase_payments_due_idx
  on public.vendor_purchase_payments (tenant_id, payment_status, due_date);
create index if not exists vendor_purchase_payments_movement_idx
  on public.vendor_purchase_payments (tenant_id, purchase_movement_id);

alter table public.vendor_purchase_payments enable row level security;
revoke all on public.vendor_purchase_payments from anon, authenticated;
grant select on public.vendor_purchase_payments to authenticated;

drop policy if exists vendor_purchase_payments_manager_read on public.vendor_purchase_payments;
create policy vendor_purchase_payments_manager_read
  on public.vendor_purchase_payments for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

create or replace function public.receive_vendor_stock_with_payment(
  p_product_id uuid,
  p_quantity integer,
  p_unit_purchase_price numeric,
  p_note text,
  p_payment_plan text,
  p_paid_amount numeric,
  p_payment_method text,
  p_installment_count integer,
  p_first_due_date date,
  p_cheque_number text,
  p_bank_name text,
  p_cheque_date date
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
  v_product public.vendor_products%rowtype;
  v_movement_id uuid;
  v_total numeric(12,2);
  v_remaining numeric(12,2);
  v_installment_amount numeric(12,2);
  v_amount numeric(12,2);
  v_index integer;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to receive vendor stock' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 1
    or p_unit_purchase_price is null or p_unit_purchase_price < 0
    or p_unit_purchase_price = 'NaN'::numeric
    or p_unit_purchase_price <> round(p_unit_purchase_price, 2)
    or p_payment_plan is null or p_payment_plan not in ('full_paid', 'emi', 'cheque') then
    raise exception 'Quantity, purchase price, or payment plan is invalid' using errcode = '22023';
  end if;

  v_total := p_quantity * round(p_unit_purchase_price, 2);
  if p_payment_plan = 'full_paid' then
    if p_paid_amount is null or p_paid_amount = 'NaN'::numeric
      or p_paid_amount <> round(p_paid_amount, 2)
      or p_paid_amount is distinct from v_total
      or p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi') then
      raise exception 'Fully paid purchases require the full amount and a payment method' using errcode = '22023';
    end if;
  elsif p_payment_plan = 'emi' then
    if p_paid_amount is null or p_paid_amount = 'NaN'::numeric or p_paid_amount <> round(p_paid_amount, 2)
      or p_paid_amount < 0 or p_paid_amount >= v_total
      or p_installment_count is null or p_installment_count < 1 or p_installment_count > 120
      or p_first_due_date is null
      or (p_paid_amount > 0 and (p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi'))) then
      raise exception 'EMI requires a valid down payment, installment count, and first due date' using errcode = '22023';
    end if;
  elsif p_paid_amount is distinct from 0
    or v_total <= 0
    or nullif(btrim(p_cheque_number), '') is null
    or nullif(btrim(p_bank_name), '') is null
    or p_cheque_date is null then
    raise exception 'Cheque purchases require cheque number, bank, and cheque date' using errcode = '22023';
  end if;

  select * into v_product from public.vendor_products
  where id = p_product_id and tenant_id = v_tenant_id and is_active
  for update;
  if not found then raise exception 'Vendor product was not found or is inactive' using errcode = 'P0002'; end if;

  update public.vendor_products
  set stock_quantity = stock_quantity + p_quantity,
      purchase_price = p_unit_purchase_price,
      updated_at = clock_timestamp()
  where id = v_product.id and tenant_id = v_tenant_id
  returning * into v_product;

  insert into public.vendor_stock_movements
    (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
     stock_before, stock_after, unit_purchase_price, note, created_by, purchase_total, payment_plan)
  values
    (v_tenant_id, v_product.id, v_product.vendor_id, v_product.name, 'purchase',
     p_quantity, v_product.stock_quantity - p_quantity, v_product.stock_quantity,
     p_unit_purchase_price, coalesce(p_note, ''), v_user_id, v_total, p_payment_plan)
  returning id into v_movement_id;

  if p_payment_plan = 'full_paid' then
    insert into public.vendor_purchase_payments
      (tenant_id, purchase_movement_id, installment_number, amount, payment_status,
       payment_method, paid_at, notes, created_by)
    values
      (v_tenant_id, v_movement_id, 0, v_total, 'paid', p_payment_method,
       clock_timestamp(), coalesce(p_note, ''), v_user_id);
  elsif p_payment_plan = 'cheque' then
    insert into public.vendor_purchase_payments
      (tenant_id, purchase_movement_id, installment_number, amount, due_date,
       payment_status, payment_method, cheque_number, bank_name, notes, created_by)
    values
      (v_tenant_id, v_movement_id, 0, v_total, p_cheque_date,
       'pending', 'cheque', btrim(p_cheque_number), btrim(p_bank_name),
       coalesce(p_note, ''), v_user_id);
  else
    v_remaining := v_total - p_paid_amount;
    v_installment_amount := round(v_remaining / p_installment_count, 2);
    if v_installment_amount <= 0 then
      raise exception 'EMI amount is too small for the selected number of installments' using errcode = '22023';
    end if;
    if p_paid_amount > 0 then
      insert into public.vendor_purchase_payments
        (tenant_id, purchase_movement_id, installment_number, amount, payment_status,
         payment_method, paid_at, notes, created_by)
      values
        (v_tenant_id, v_movement_id, 0, p_paid_amount, 'paid', p_payment_method,
         clock_timestamp(), 'EMI down payment', v_user_id);
    end if;
    for v_index in 1..p_installment_count loop
      v_amount := case
        when v_index = p_installment_count
          then v_remaining - (v_installment_amount * (p_installment_count - 1))
        else v_installment_amount
      end;
      insert into public.vendor_purchase_payments
        (tenant_id, purchase_movement_id, installment_number, amount, due_date,
         payment_status, notes, created_by)
      values
        (v_tenant_id, v_movement_id, v_index, v_amount,
         (p_first_due_date + ((v_index - 1) * interval '1 month'))::date,
         'pending', 'EMI installment', v_user_id);
    end loop;
  end if;
  return v_movement_id;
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
  v_product_id uuid;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to create vendor products' using errcode = '42501';
  end if;
  if p_initial_stock is null or p_initial_stock < 0 then
    raise exception 'Initial stock must be zero or a positive whole number' using errcode = '22023';
  end if;

  v_product_id := public.create_vendor_product(
    p_vendor_id, p_name, p_category, p_purchase_price, p_selling_price,
    p_min_selling_price, p_max_selling_price, 0, p_image_url, p_description
  );
  if p_initial_stock > 0 then
    perform public.receive_vendor_stock_with_payment(
      v_product_id, p_initial_stock, p_purchase_price, p_note, p_payment_plan,
      p_paid_amount, p_payment_method, p_installment_count, p_first_due_date,
      p_cheque_number, p_bank_name, p_cheque_date
    );
  end if;
  return v_product_id;
end;
$$;

create or replace function public.settle_vendor_purchase_payment(
  p_payment_id uuid,
  p_payment_method text,
  p_cheque_number text default null,
  p_bank_name text default null,
  p_reference text default ''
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
  v_payment public.vendor_purchase_payments%rowtype;
  v_cheque_number text;
  v_bank_name text;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to record vendor payments' using errcode = '42501';
  end if;

  select * into v_payment from public.vendor_purchase_payments
  where id = p_payment_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Vendor purchase payment was not found' using errcode = 'P0002'; end if;
  if v_payment.payment_status = 'paid' then
    raise exception 'This installment has already been paid' using errcode = '22023';
  end if;
  if p_payment_method is null or p_payment_method not in ('cash', 'bank_transfer', 'upi', 'cheque') then
    raise exception 'Select a valid payment method' using errcode = '22023';
  end if;

  v_cheque_number := coalesce(nullif(btrim(p_cheque_number), ''), v_payment.cheque_number);
  v_bank_name := coalesce(nullif(btrim(p_bank_name), ''), v_payment.bank_name);
  if p_payment_method = 'cheque'
    and (v_cheque_number is null or v_bank_name is null) then
    raise exception 'Cheque payments require a cheque number and bank name' using errcode = '22023';
  end if;

  update public.vendor_purchase_payments
  set payment_status = 'paid',
      payment_method = p_payment_method,
      paid_at = clock_timestamp(),
      cheque_number = v_cheque_number,
      bank_name = v_bank_name,
      reference = coalesce(p_reference, ''),
      paid_by = v_user_id
  where id = v_payment.id and tenant_id = v_tenant_id;
end;
$$;

revoke all on function public.create_vendor_product(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text) from public, anon, authenticated;
revoke all on function public.receive_vendor_stock(uuid, integer, numeric, text) from public, anon, authenticated;
revoke all on function public.receive_vendor_stock_with_payment(uuid, integer, numeric, text, text, numeric, text, integer, date, text, text, date) from public, anon;
revoke all on function public.create_vendor_product_with_purchase(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text, text, numeric, text, integer, date, text, text, date, text) from public, anon;
revoke all on function public.settle_vendor_purchase_payment(uuid, text, text, text, text) from public, anon;
grant execute on function public.receive_vendor_stock_with_payment(uuid, integer, numeric, text, text, numeric, text, integer, date, text, text, date) to authenticated;
grant execute on function public.create_vendor_product_with_purchase(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text, text, numeric, text, integer, date, text, text, date, text) to authenticated;
grant execute on function public.settle_vendor_purchase_payment(uuid, text, text, text, text) to authenticated;
