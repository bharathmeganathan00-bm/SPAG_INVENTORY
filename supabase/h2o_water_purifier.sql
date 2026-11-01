-- H2O Water Purifier - fresh Supabase project setup
-- Run only in the NEW, empty Supabase project. This script does not drop data.
-- Phone/password accounts must be created in Supabase Authentication; passwords
-- are intentionally never stored in public.app_users.
-- Enable the Phone provider in Supabase Auth. If SMS is not configured, create
-- confirmed accounts in the dashboard and use passwords; OTP is not used here.
-- Disable public sign-ups. New profile records default to inactive until approved.

create extension if not exists pgcrypto;

create table public.app_users (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  phone text unique,
  email text unique,
  role text not null default 'technician'
    check (role in ('admin', 'manager', 'technician')),
  area text not null default 'ALL',
  status text not null default 'inactive'
    check (status in ('active', 'inactive')),
  created_at timestamptz not null default now()
);

create or replace function public.create_app_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.app_users (id, name, phone, email)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), new.phone, new.email),
    new.phone,
    new.email
  )
  on conflict (id) do update
    set phone = excluded.phone,
        email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_app_profile on auth.users;
create trigger on_auth_user_created_app_profile
  after insert on auth.users
  for each row execute function public.create_app_user_profile();

insert into public.app_users (id, name, phone, email)
select
  id,
  coalesce(nullif(raw_user_meta_data ->> 'name', ''), phone, email),
  phone,
  email
from auth.users
where phone is not null or email is not null
on conflict (id) do nothing;

create table public.app_settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

create table public.update_log (
  id uuid primary key default gen_random_uuid(),
  logged_at timestamptz not null default now(),
  by_id uuid,
  by_user_id uuid,
  by_name text,
  by_role text,
  category text,
  description text,
  extra text not null default '',
  branch text not null default 'branch_1'
);

create table public.branches (
  id text primary key,
  name text not null,
  created_at timestamptz not null default now()
);

create table public.stock (
  id uuid primary key default gen_random_uuid(),
  business text not null check (business in ('b2c', 'b2b')),
  name text not null,
  category text not null default 'General',
  qty integer not null default 0,
  min_qty integer not null default 5,
  product_name text,
  landing_price numeric(12,2) not null default 0,
  purchase_price numeric(12,2) not null default 0,
  selling_price numeric(12,2) not null default 0,
  notes text not null default '',
  image_url text,
  branch text not null default 'branch_1',
  last_updated_by text,
  last_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create or replace function public.sync_stock_product_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.product_name := new.name;
  return new;
end;
$$;

create trigger stock_product_name_sync
  before insert or update of name on public.stock
  for each row execute function public.sync_stock_product_name();

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid references public.stock(id) on delete set null,
  stock_name text,
  business text,
  type text check (type in ('receive', 'use', 'add', 'dispatch')),
  qty_change integer,
  qty_before integer,
  qty_after integer,
  selling_price numeric(12,2) not null default 0,
  note text not null default '',
  branch text not null default 'branch_1',
  by_name text,
  by_role text,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('b2c', 'b2b')),
  name text not null,
  model text not null,
  description text not null default '',
  category text not null default 'General',
  price numeric(12,2) not null default 0,
  image_url text,
  created_at timestamptz not null default now()
);

create table public.zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  color text not null default '#0891b2',
  km_from_kpm integer not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);

create table public.zone_technicians (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.zones(id) on delete cascade,
  technician_id uuid not null references public.app_users(id) on delete cascade,
  assigned_by text,
  assigned_at timestamptz not null default now(),
  unique (zone_id, technician_id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  mobile text not null,
  customer_id text,
  address text not null default '',
  area text not null default '',
  business_type text not null check (business_type in ('b2c', 'b2b')),
  source text not null default 'offline' check (source in ('offline', 'online')),
  type text not null default 'installation',
  branch text not null default 'branch_1',
  since date,
  status text not null default 'pending' check (status in ('pending', 'completed', 'rejected')),
  status_changed_at timestamptz,
  status_changed_by uuid,
  status_note text not null default '',
  mention text not null default '',
  gst_number text,
  invoice_no text,
  invoice_date date,
  initial_amount numeric(12,2) not null default 0,
  total_amount numeric(12,2) not null default 0,
  purifier_model_id uuid,
  last_service_date timestamptz,
  next_service_due_date timestamptz,
  days_since_last_service integer,
  created_at timestamptz not null default now()
);

create table public.purifiers (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete cascade,
  model text not null,
  serial_no text not null,
  installed_date date,
  last_service_date date,
  total_services integer not null default 4,
  interval_days integer not null default 90,
  done_count integer not null default 0,
  image_url text,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.service_calls (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete cascade,
  call_datetime timestamptz not null default now(),
  total_amount numeric(12,2) not null default 0,
  received_amount numeric(12,2) not null default 0,
  pending_amount numeric(12,2) not null default 0,
  payment_mode text not null default 'CASH',
  admin_note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'complete')),
  completed_at timestamptz,
  completed_by_name text,
  spares_replaced text not null default '',
  branch text not null default 'branch_1',
  assigned_to uuid references public.app_users(id) on delete set null,
  call_enquiry_id uuid,
  created_at timestamptz not null default now()
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  customer_location text,
  zone_id uuid references public.zones(id) on delete set null,
  assigned_to uuid references public.app_users(id) on delete set null,
  assigned_to_name text,
  service_type text,
  working_hours_allowed numeric(4,1) not null default 2,
  long_distance boolean not null default false,
  extra_hours_approved numeric(4,1) not null default 0,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'paused', 'extra_hrs_requested', 'completed', 'flagged')),
  notes text not null default '',
  created_by text,
  created_at timestamptz not null default now(),
  start_time timestamptz,
  travel_start_time timestamptz,
  travel_end_time timestamptz,
  end_time timestamptz,
  total_duration_minutes integer,
  travel_duration_minutes integer
);

alter table public.jobs
  add column services_done text[] not null default '{}',
  add column components_installed jsonb not null default '{}',
  add column spares_used text not null default '',
  add column tds_raw_water numeric(8,2),
  add column tds_rejection numeric(8,2),
  add column tds_permeate numeric(8,2),
  add column pump_pressure_before numeric(8,2),
  add column pump_pressure_after numeric(8,2),
  add column flow_rate_before numeric(8,2),
  add column flow_rate_after numeric(8,2),
  add column spun_cleaned boolean not null default false,
  add column spun_replaced boolean not null default false,
  add column tank_cleaned boolean not null default false,
  add column as_balls_added integer not null default 0,
  add column permeate_quality text,
  add column problems_faced text not null default '',
  add column cash_collected numeric(12,2) not null default 0,
  add column tech_sign_name text,
  add column completion_report jsonb not null default '{}';

create table public.job_time_log (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete cascade,
  event text,
  event_time timestamptz not null default now(),
  by_name text,
  by_role text,
  notes text not null default ''
);

create table public.job_pauses (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete cascade,
  pause_type text not null default 'other',
  pause_reason text not null default '',
  paused_at timestamptz not null default now(),
  resumed_at timestamptz,
  duration_minutes integer,
  notes text not null default ''
);

create table public.extra_hours_requests (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete cascade,
  technician_id uuid references public.app_users(id) on delete set null,
  technician_name text,
  reason text not null default '',
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  extra_hours_granted numeric(4,1) not null default 0,
  review_notes text not null default ''
);

create table public.bag_stock (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid references public.app_users(id) on delete set null,
  technician_name text,
  stock_id uuid references public.stock(id) on delete set null,
  stock_name text,
  category text,
  business text,
  qty_dispatched integer not null default 0,
  remaining_qty integer not null default 0,
  branch text not null default 'branch_1',
  dispatched_by text,
  dispatched_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table public.bag_stock_log (
  id uuid primary key default gen_random_uuid(),
  bag_stock_id uuid references public.bag_stock(id) on delete set null,
  technician_id uuid references public.app_users(id) on delete set null,
  technician_name text,
  stock_id uuid,
  stock_name text,
  qty_used integer,
  note text not null default '',
  used_by text,
  used_at timestamptz not null default now()
);

create table public.online_orders (
  id uuid primary key default gen_random_uuid(),
  order_number text unique not null,
  order_date date not null default current_date,
  stock_id uuid references public.stock(id) on delete set null,
  stock_name text not null,
  business text not null check (business in ('b2c', 'b2b')),
  quantity_ordered integer not null,
  customer_name text not null default 'Online Customer',
  status text not null default 'completed'
    check (status in ('pending', 'completed', 'cancelled', 'returned')),
  platform text not null default 'Direct'
    check (platform in ('Direct', 'Flipkart', 'Amazon', 'Other')),
  order_price numeric(12,2) not null default 0,
  notes text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

create table public.call_enquiries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text,
  customer_mobile text,
  customer_area text not null default '',
  customer_address text not null default '',
  phone text not null default '',
  source text not null default 'walk_in',
  location text,
  product_type text,
  inquiry_type text,
  service_type text,
  spare_type text,
  spare_amount numeric(12,2) not null default 0,
  items jsonb not null default '[]'::jsonb,
  stock_id uuid,
  stock_deducted boolean not null default false,
  customer_business_type text,
  customer_source text,
  customer_status text,
  customer_phone text,
  customer_email text,
  due_date date,
  call_status text not null default 'pending'
    check (call_status in ('pending', 'called_no_answer', 'called_callback', 'confirmed', 'service_done', 'skipped')),
  call_attempts integer not null default 0,
  last_called_at timestamptz,
  last_called_by text,
  scheduled_date date,
  confirmed_at timestamptz,
  confirmed_by text,
  status text not null default 'pending',
  service_call_id uuid references public.service_calls(id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid references public.app_users(id) on delete cascade,
  technician_name text not null,
  request_type text not null check (request_type in ('leave', 'permission')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  permission_hours integer not null default 0,
  permission_minutes integer not null default 0,
  permission_reason text,
  leave_date date,
  leave_end_date date,
  leave_reason text,
  approved_by_id uuid references public.app_users(id) on delete set null,
  approved_by_name text,
  approved_at timestamptz,
  rejection_reason text,
  requested_at timestamptz not null default now()
);

create table public.checkout_logs (
  id uuid primary key default gen_random_uuid(),
  technician_id uuid references public.app_users(id) on delete set null,
  technician_name text not null,
  role text,
  check_in_time timestamptz not null default now(),
  check_out_time timestamptz,
  checkout_type text not null default 'normal',
  total_hours numeric(10,2),
  attendance_date date not null default current_date,
  branch text not null default 'HEAD_OFFICE',
  total_minutes integer,
  created_at timestamptz not null default now()
);

create table public.attendance (
  id bigint generated always as identity primary key,
  employee_name text not null,
  employee_id text not null,
  check_in_time timestamptz not null default now(),
  attendance_date date not null default current_date,
  created_at timestamptz not null default now(),
  unique (employee_id, attendance_date)
);

create table public.attendance_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.app_users(id) on delete set null,
  user_name text,
  role text,
  check_in_at timestamptz not null default now(),
  check_out_at timestamptz,
  total_minutes integer,
  attendance_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table public.technician_attendance_tracking (
  id uuid primary key default gen_random_uuid(),
  technician_id text not null,
  technician_name text not null,
  branch text not null default 'HEAD_OFFICE',
  attendance_date date not null default current_date,
  start_qr_scanned_at timestamptz,
  end_qr_scanned_at timestamptz,
  start_time timestamptz,
  end_time timestamptz,
  total_hours numeric(10,2),
  total_minutes integer,
  status text not null default 'Pending'
    check (status in ('Pending', 'Working', 'Completed', 'Cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by_user_id uuid references public.app_users(id) on delete set null
);

create table public.qr_scan_history (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid references public.technician_attendance_tracking(id) on delete cascade,
  technician_id text not null,
  qr_code_type text not null check (qr_code_type in ('START', 'END', 'UNKNOWN')),
  scanned_at timestamptz not null default now(),
  device_info text not null default '',
  ip_address text not null default '',
  notes text not null default ''
);

create or replace function public.calculate_attendance_duration()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.start_time is not null and new.end_time is not null then
    new.total_minutes := greatest(0, floor(extract(epoch from (new.end_time - new.start_time)) / 60)::integer);
    new.total_hours := round(new.total_minutes::numeric / 60, 2);
    new.status := 'Completed';
  elsif new.start_time is not null then
    new.status := 'Working';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger attendance_duration_trigger
  before insert or update on public.technician_attendance_tracking
  for each row execute function public.calculate_attendance_duration();

create or replace function public.log_attendance_qr_scan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.qr_scan_history (attendance_id, technician_id, qr_code_type)
  values (
    new.id,
    new.technician_id,
    case
      when new.start_qr_scanned_at is not null and new.end_qr_scanned_at is null then 'START'
      when new.end_qr_scanned_at is not null then 'END'
      else 'UNKNOWN'
    end
  );
  return new;
end;
$$;

create trigger qr_scan_logging_trigger
  after insert or update on public.technician_attendance_tracking
  for each row
  when (new.start_qr_scanned_at is not null or new.end_qr_scanned_at is not null)
  execute function public.log_attendance_qr_scan();

create table public.emi_plans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete cascade,
  customer_name text,
  customer_mobile text,
  service_call_id uuid references public.service_calls(id) on delete set null,
  total_amount numeric(12,2) not null default 0,
  initial_amount numeric(12,2) not null default 0,
  installments integer not null default 2,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  notes text not null default '',
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.emi_payments (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references public.emi_plans(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text,
  customer_mobile text,
  due_number integer,
  amount numeric(12,2) not null,
  mode text not null default 'CASH' check (mode in ('CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE')),
  note text not null default '',
  collected_by_id uuid references public.app_users(id) on delete set null,
  collected_by_name text,
  collected_by_role text,
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.todos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create index on public.stock (business);
create index on public.stock (qty);
create index on public.jobs (status);
create index on public.jobs (assigned_to);
create index on public.customers (business_type);
create index on public.service_calls (customer_id);
create index on public.call_enquiries (status, due_date);
create index on public.leave_requests (technician_id, requested_at desc);
create index on public.checkout_logs (attendance_date desc, check_in_time desc);
create index on public.bag_stock (technician_id);
create index on public.update_log (logged_at desc);
create index on public.emi_payments (customer_id, paid_at desc);
create index on public.technician_attendance_tracking (attendance_date, technician_id, status);
create index on public.qr_scan_history (attendance_id, scanned_at desc);

create or replace view public.v_active_technicians_today
with (security_invoker = true)
as
select id, technician_id, technician_name, branch, start_time,
  current_timestamp - start_time as elapsed_time, status
from public.technician_attendance_tracking
where attendance_date = current_date and status = 'Working';

create or replace view public.v_completed_attendance_today
with (security_invoker = true)
as
select id, technician_id, technician_name, branch, start_time, end_time,
  total_hours, total_minutes, status
from public.technician_attendance_tracking
where attendance_date = current_date and status = 'Completed';

create or replace view public.v_daily_attendance_summary
with (security_invoker = true)
as
select attendance_date, branch,
  count(distinct technician_id) as total_technicians,
  count(*) filter (where status = 'Working') as currently_working,
  count(*) filter (where status = 'Completed') as completed,
  round(avg(total_hours) filter (where status = 'Completed'), 2) as avg_hours_worked,
  coalesce(sum(total_hours) filter (where status = 'Completed'), 0) as total_hours_worked,
  count(distinct attendance_date) as days_tracked
from public.technician_attendance_tracking
group by attendance_date, branch;

create or replace function public.is_active_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_users
    where id = (select auth.uid()) and status = 'active'
  );
$$;

create or replace function public.is_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_users
    where id = (select auth.uid())
      and status = 'active'
      and role in ('admin', 'manager')
  );
$$;

alter table public.app_users enable row level security;
create policy "Users can view their profile and active team members"
  on public.app_users for select to authenticated
  using (id = (select auth.uid()) or public.is_active_app_user());

-- Admin-only modules require an admin/manager role. Team work modules require
-- an active login; app_users itself remains read-only to browser clients.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'app_settings', 'update_log', 'branches', 'stock', 'stock_movements', 'products',
    'zones', 'zone_technicians', 'customers', 'purifiers', 'service_calls',
    'jobs', 'job_time_log', 'job_pauses', 'extra_hours_requests', 'bag_stock',
    'bag_stock_log', 'online_orders', 'call_enquiries', 'leave_requests',
    'checkout_logs', 'attendance', 'attendance_log',
    'technician_attendance_tracking', 'qr_scan_history', 'emi_plans', 'emi_payments',
    'todos'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    if table_name in ('call_enquiries', 'emi_plans', 'emi_payments') then
      execute format(
        'create policy %I on public.%I for all to authenticated using (public.is_manager_or_admin()) with check (public.is_manager_or_admin())',
        table_name || '_manager_admin_access', table_name
      );
    elsif table_name = 'leave_requests' then
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.is_manager_or_admin() or technician_id = (select auth.uid()))',
        table_name || '_owner_or_manager_read', table_name
      );
      execute format(
        'create policy %I on public.%I for insert to authenticated with check (public.is_active_app_user() and technician_id = (select auth.uid()))',
        table_name || '_owner_insert', table_name
      );
      execute format(
        'create policy %I on public.%I for update to authenticated using (public.is_manager_or_admin() or (technician_id = (select auth.uid()) and status = ''pending'')) with check (public.is_manager_or_admin() or (technician_id = (select auth.uid()) and status = ''pending''))',
        table_name || '_owner_or_manager_update', table_name
      );
      execute format(
        'create policy %I on public.%I for delete to authenticated using (public.is_manager_or_admin() or (technician_id = (select auth.uid()) and status = ''pending''))',
        table_name || '_owner_or_manager_delete', table_name
      );
    elsif table_name in ('app_settings', 'branches', 'zones', 'zone_technicians') then
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.is_active_app_user())',
        table_name || '_active_team_read', table_name
      );
      execute format(
        'create policy %I on public.%I for all to authenticated using (public.is_manager_or_admin()) with check (public.is_manager_or_admin())',
        table_name || '_manager_admin_write', table_name
      );
    else
      execute format(
        'create policy %I on public.%I for all to authenticated using (public.is_active_app_user()) with check (public.is_active_app_user())',
        table_name || '_active_team_access', table_name
      );
    end if;
  end loop;
end;
$$;

insert into public.app_settings (key, value) values
  ('analytics_shared', 'false'),
  ('b2c_monthly_target', '1500000'),
  ('b2b_monthly_target', '3500000'),
  ('attendance_qr_value', '')
on conflict (key) do nothing;

insert into public.branches (id, name) values
  ('branch_1', 'Main Branch'),
  ('head_office', 'Head Office')
on conflict (id) do nothing;

insert into public.zones (name, description, color)
values ('Demo Service Area', 'Sample service zone', '#0891b2');

insert into public.stock
  (business, name, category, qty, min_qty, purchase_price, selling_price, notes)
values
  ('b2c', 'Sediment Filter 10 inch', 'Filter', 18, 5, 120, 220, 'Sample stock'),
  ('b2c', 'RO Membrane 75 GPD', 'Membrane', 8, 3, 650, 1100, 'Sample stock'),
  ('b2c', 'Booster Pump 100 GPD', 'Pump', 6, 2, 850, 1450, 'Sample stock'),
  ('b2c', 'UV Lamp 11W', 'Electrical', 10, 3, 380, 750, 'Sample stock'),
  ('b2c', 'Post Carbon Filter', 'Filter', 0, 3, 400, 750, 'Sample out-of-stock item'),
  ('b2b', 'Commercial RO System 250 LPH', 'Purifier', 2, 1, 32000, 48000, 'Sample stock')
on conflict do nothing;

insert into public.products (type, name, model, description, category, price)
values
  ('b2c', 'Domestic RO Water Purifier', 'H2O-RO-01', 'Sample domestic RO purifier', 'Purifier', 12500),
  ('b2c', 'Annual Maintenance Kit', 'H2O-AMC-01', 'Sample annual service kit', 'Spare Parts', 2200),
  ('b2b', 'Commercial RO Water Purifier', 'H2O-CRO-250', 'Sample commercial RO system', 'Purifier', 48000)
on conflict do nothing;

insert into public.customers
  (name, mobile, address, area, business_type, source, since, status, total_amount, initial_amount)
values
  ('Sample Home Customer', '0000000001', 'Demo address - not a real customer', 'Demo Area', 'b2c', 'offline', current_date - 30, 'completed', 15000, 5000),
  ('Sample Office Customer', '0000000002', 'Demo address - not a real customer', 'Demo Area', 'b2b', 'online', current_date - 14, 'completed', 48000, 12000);

insert into public.service_calls
  (customer_id, call_datetime, total_amount, received_amount, pending_amount, payment_mode, status, spares_replaced)
select id, now() - interval '12 days', 15000, 5000, 10000, 'CASH', 'complete', 'H2O-RO-01 (x1)'
from public.customers where mobile = '0000000001'
union all
select id, now() - interval '3 days', 48000, 12000, 36000, 'UPI', 'pending', 'H2O-CRO-250 (x1)'
from public.customers where mobile = '0000000002';

insert into public.emi_plans
  (customer_id, customer_name, customer_mobile, total_amount, initial_amount, installments, notes)
select id, name, mobile, total_amount, initial_amount, 3, 'Sample EMI plan'
from public.customers where mobile = '0000000001';

insert into public.call_enquiries
  (customer_name, customer_mobile, customer_area, customer_address, phone, inquiry_type, service_type, due_date, notes)
values
  ('Sample Enquiry Customer', '0000000003', 'Demo Area', 'Demo address - not a real customer',
   '0000000003', 'service', 'general_service', current_date + 2, 'Sample enquiry for testing');

insert into public.jobs
  (customer_name, customer_location, zone_id, service_type, status, notes, created_by, start_time, end_time, total_duration_minutes)
values
  ('Sample Home Customer', 'Demo Area',
   (select id from public.zones where name = 'Demo Service Area' order by created_at desc limit 1),
   'Installation', 'completed', 'Sample completed job', 'Setup sample',
   now() - interval '3 hours', now() - interval '1 hour', 120),
  ('Sample Office Customer', 'Demo Area',
   (select id from public.zones where name = 'Demo Service Area' order by created_at desc limit 1),
   'Maintenance', 'pending', 'Sample open job', 'Setup sample', null, null, null);

insert into public.job_pauses (job_id, pause_type, pause_reason, paused_at, resumed_at, duration_minutes)
select id, 'break', 'Sample break', now() - interval '2 hours 30 minutes',
  now() - interval '2 hours 15 minutes', 15
from public.jobs
where customer_name = 'Sample Home Customer' and notes = 'Sample completed job';

insert into public.checkout_logs
  (technician_name, role, check_in_time, check_out_time, attendance_date, total_minutes)
values
  ('Sample Technician', 'technician', now() - interval '9 hours', now() - interval '1 hour',
   current_date, 480);

insert into public.attendance_log
  (user_name, role, check_in_at, check_out_at, total_minutes, attendance_date)
values
  ('Sample Technician', 'technician', now() - interval '9 hours', now() - interval '1 hour',
   480, current_date);

insert into public.technician_attendance_tracking
  (technician_id, technician_name, branch, attendance_date, start_time, end_time,
   start_qr_scanned_at, end_qr_scanned_at, status)
values
  ('00000000-0000-0000-0000-000000000000', 'Sample Technician', 'HEAD_OFFICE',
   current_date, now() - interval '9 hours', now() - interval '1 hour',
   now() - interval '9 hours', now() - interval '1 hour', 'Completed');

insert into public.bag_stock
  (technician_name, stock_id, stock_name, category, business, qty_dispatched, remaining_qty, dispatched_by)
select 'Sample Technician', id, name, category, business, 5, 3, 'Setup sample'
from public.stock where name = 'Sediment Filter 10 inch';

insert into public.update_log (by_name, by_role, category, description, extra)
values ('Setup sample', 'admin', 'settings', 'Sample H2O setup data loaded', 'Demo record');

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.v_active_technicians_today,
  public.v_completed_attendance_today,
  public.v_daily_attendance_summary to authenticated;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Create four phone/password OR email/password users in Supabase Dashboard
-- -> Authentication first. Set each role by replacing the examples with the
-- exact phone numbers or email addresses from Auth, then run the matching UPDATE:
--
-- update public.app_users
-- set role = case phone
--   when '+91MANAGER_PHONE' then 'manager'
--   when '+91ADMIN_PHONE' then 'admin'
--   when '+91TECHNICIAN_1_PHONE' then 'technician'
--   when '+91TECHNICIAN_2_PHONE' then 'technician'
-- end
-- , status = 'active'
-- where phone in (
--   '+91MANAGER_PHONE', '+91ADMIN_PHONE',
--   '+91TECHNICIAN_1_PHONE', '+91TECHNICIAN_2_PHONE'
-- );
--
-- Choose unique temporary passwords in Supabase Auth. Change them before
-- handing the application to another company. Never put passwords in SQL.
--
-- For email-auth accounts, use:
-- update public.app_users
-- set name = 'Manager', role = 'manager', status = 'active'
-- where lower(email) = lower('manager@example.com');

insert into storage.buckets (id, name, public)
values ('purifier-images', 'purifier-images', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

create policy "Team can upload H2O product images"
  on storage.objects for insert to authenticated
  with check (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user());
create policy "Team can update H2O product images"
  on storage.objects for update to authenticated
  using (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user())
  with check (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user());
create policy "Team can delete H2O product images"
  on storage.objects for delete to authenticated
  using (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user());
