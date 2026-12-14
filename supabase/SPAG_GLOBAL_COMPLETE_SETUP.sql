-- Consolidated fresh-project setup for the SPAGGLOBAL INVENTORY system.
-- Run once in a NEW, empty Supabase project. This script includes demo seed data.
-- Do not run against an existing or production database; use individual
-- migration files for databases that already contain application data.
-- Diagnostic, test-data, reset, and obsolete schema-repair scripts are excluded.

-- 1. Base application schema and Auth/storage setup.

-- SPAGGLOBAL INVENTORY - fresh Supabase project setup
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
  ('b2c', 'Domestic RO Water Purifier', 'SPAG-RO-01', 'Sample domestic RO purifier', 'Purifier', 12500),
  ('b2c', 'Annual Maintenance Kit', 'SPAG-AMC-01', 'Sample annual service kit', 'Spare Parts', 2200),
  ('b2b', 'Commercial RO Water Purifier', 'SPAG-CRO-250', 'Sample commercial RO system', 'Purifier', 48000)
on conflict do nothing;

insert into public.customers
  (name, mobile, address, area, business_type, source, since, status, total_amount, initial_amount)
values
  ('Sample Home Customer', '0000000001', 'Demo address - not a real customer', 'Demo Area', 'b2c', 'offline', current_date - 30, 'completed', 15000, 5000),
  ('Sample Office Customer', '0000000002', 'Demo address - not a real customer', 'Demo Area', 'b2b', 'online', current_date - 14, 'completed', 48000, 12000);

insert into public.service_calls
  (customer_id, call_datetime, total_amount, received_amount, pending_amount, payment_mode, status, spares_replaced)
select id, now() - interval '12 days', 15000, 5000, 10000, 'CASH', 'complete', 'SPAG-RO-01 (x1)'
from public.customers where mobile = '0000000001'
union all
select id, now() - interval '3 days', 48000, 12000, 36000, 'UPI', 'pending', 'SPAG-CRO-250 (x1)'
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
values ('Setup sample', 'admin', 'settings', 'Sample SPAGGLOBAL setup data loaded', 'Demo record');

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

create policy "Team can upload SPAGGLOBAL product images"
  on storage.objects for insert to authenticated
  with check (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user());
create policy "Team can update SPAGGLOBAL product images"
  on storage.objects for update to authenticated
  using (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user())
  with check (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user());
create policy "Team can delete SPAGGLOBAL product images"
  on storage.objects for delete to authenticated
  using (bucket_id in ('purifier-images', 'product-images') and public.is_active_app_user());

-- Current schema additions not present in the base setup.
create table if not exists public.purifier_models (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  created_at timestamptz not null default now()
);

alter table public.customers
  add constraint customers_purifier_model_id_fkey
  foreign key (purifier_model_id) references public.purifier_models(id);

insert into public.purifier_models (name) values
  ('KENT RO Water Purifier'),
  ('Dolphin DX3'),
  ('CR-500'),
  ('Aquaguard AU55'),
  ('CR-1000'),
  ('SOLAR-100')
on conflict (name) do nothing;

alter table public.customers
  add column if not exists custom_components jsonb not null default '{}'::jsonb,
  add column if not exists cabinet uuid references public.stock(id),
  add column if not exists membrane uuid references public.stock(id),
  add column if not exists pump uuid references public.stock(id),
  add column if not exists pre_carbon uuid references public.stock(id),
  add column if not exists sediment uuid references public.stock(id),
  add column if not exists post_carbon uuid references public.stock(id),
  add column if not exists alkaline boolean not null default false,
  add column if not exists copper boolean not null default false;

create table if not exists public.customer_purchases (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  stock_id uuid not null references public.stock(id) on delete cascade,
  stock_name text not null,
  category text default 'General',
  quantity integer not null,
  unit_price numeric(10,2) not null,
  total_price numeric(10,2) not null,
  branch text default 'branch_1',
  notes text default '',
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists idx_customer_purchases_customer_id on public.customer_purchases(customer_id);
create index if not exists idx_customer_purchases_stock_id on public.customer_purchases(stock_id);
create index if not exists idx_customer_purchases_branch on public.customer_purchases(branch);
create index if not exists idx_customer_purchases_created_at on public.customer_purchases(created_at);
alter table public.stock_movements
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists purchase_id uuid references public.customer_purchases(id) on delete set null;
create index if not exists idx_stock_movements_customer on public.stock_movements(customer_id);
create index if not exists idx_stock_movements_purchase on public.stock_movements(purchase_id);

create table if not exists public.service_components (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete cascade,
  service_call_id uuid references public.service_calls(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete cascade,
  components jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.jobs
  add column if not exists components_installed jsonb not null default '{}'::jsonb,
  add column if not exists service_notes text not null default '';
create index if not exists idx_service_components_job_id on public.service_components(job_id);
create index if not exists idx_service_components_service_call_id on public.service_components(service_call_id);
create index if not exists idx_service_components_customer_id on public.service_components(customer_id);

alter table public.service_calls
  add column if not exists service_type text;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.service_calls'::regclass
      and conname = 'service_calls_call_enquiry_id_fkey'
  ) then
    alter table public.service_calls
      add constraint service_calls_call_enquiry_id_fkey
      foreign key (call_enquiry_id) references public.call_enquiries(id) on delete set null;
  end if;
end;
$$;
create index if not exists idx_service_calls_call_enquiry_id on public.service_calls(call_enquiry_id);
create index if not exists idx_service_calls_service_type on public.service_calls(service_type);

alter table public.call_enquiries
  add column if not exists service_number integer default 1 check (service_number in (1, 2, 3)),
  add column if not exists parent_enquiry_id uuid references public.call_enquiries(id) on delete set null;
create index if not exists idx_call_enquiries_service_number on public.call_enquiries(service_number);
create index if not exists idx_call_enquiries_parent_enquiry on public.call_enquiries(parent_enquiry_id);

alter table public.emi_plans alter column installments set default 2;
update public.emi_plans set installments = 2, updated_at = now() where installments > 2;

-- 2. Preserve legacy profiles that share a phone number with an Auth profile.

-- Preserve legacy app_users profiles while allowing an Auth-linked profile
-- to use the same phone number. Supabase Auth remains responsible for login.
begin;

do $$
declare
  phone_attribute smallint;
  phone_constraint record;
  phone_index record;
begin
  select attnum
    into phone_attribute
  from pg_attribute
  where attrelid = 'public.app_users'::regclass
    and attname = 'phone'
    and not attisdropped;

  if phone_attribute is null then
    raise exception 'public.app_users.phone does not exist';
  end if;

  for phone_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.app_users'::regclass
      and contype = 'u'
      and conkey = array[phone_attribute]::smallint[]
  loop
    execute format(
      'alter table public.app_users drop constraint %I',
      phone_constraint.conname
    );
  end loop;

  for phone_index in
    select index_class.relname as index_name
    from pg_index as index_info
    join pg_class as index_class
      on index_class.oid = index_info.indexrelid
    where index_info.indrelid = 'public.app_users'::regclass
      and index_info.indisunique
      and not index_info.indisprimary
      and index_info.indnkeyatts = 1
      and index_info.indkey[0] = phone_attribute
      and not exists (
        select 1
        from pg_constraint as constraint_info
        where constraint_info.conindid = index_info.indexrelid
      )
  loop
    execute format('drop index public.%I', phone_index.index_name);
  end loop;
end;
$$;

commit;

-- 3. Current attendance, job-assignment, and leave access rules.

-- Secure QR attendance check-in/out and keep technicians' records private.
-- Existing attendance records are preserved.

alter table public.checkout_logs
  add column if not exists role text,
  add column if not exists total_minutes integer,
  add column if not exists attendance_date date not null default current_date,
  add column if not exists branch text not null default 'HEAD_OFFICE';

create or replace function public.is_active_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_users
    where id = (select auth.uid())
      and status = 'active'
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
    select 1
    from public.app_users
    where id = (select auth.uid())
      and status = 'active'
      and role in ('admin', 'manager')
  );
$$;

alter table public.app_settings enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'app_settings'
  loop
    execute format('drop policy %I on public.app_settings', existing_policy.policyname);
  end loop;
end;
$$;

create policy "Active team can read non-secret app settings"
  on public.app_settings
  for select
  to authenticated
  using (
    public.is_active_app_user()
    and (key <> 'attendance_qr_value' or public.is_manager_or_admin())
  );

create policy "Managers can insert app settings"
  on public.app_settings
  for insert
  to authenticated
  with check (public.is_manager_or_admin() and key <> 'attendance_qr_value');

create policy "Managers can update app settings"
  on public.app_settings
  for update
  to authenticated
  using (public.is_manager_or_admin() and key <> 'attendance_qr_value')
  with check (public.is_manager_or_admin() and key <> 'attendance_qr_value');

create policy "Managers can delete non-attendance settings"
  on public.app_settings
  for delete
  to authenticated
  using (public.is_manager_or_admin() and key <> 'attendance_qr_value');

alter table public.checkout_logs enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'checkout_logs'
  loop
    execute format('drop policy %I on public.checkout_logs', existing_policy.policyname);
  end loop;
end;
$$;

create policy "Attendance owners and managers can view records"
  on public.checkout_logs
  for select
  to authenticated
  using (
    public.is_manager_or_admin()
    or (public.is_active_app_user() and technician_id = (select auth.uid()))
  );

create or replace function public.mark_attendance_with_qr(p_scanned_value text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  current_profile record;
  configured_qr text;
  open_session public.checkout_logs%rowtype;
  marked_at timestamptz := clock_timestamp();
  worked_minutes integer;
begin
  if current_user_id is null then
    raise exception 'Sign in before marking attendance.';
  end if;

  select name, role, status
    into current_profile
  from public.app_users
  where id = current_user_id;

  if not found or current_profile.status <> 'active'
     or current_profile.role not in ('admin', 'technician') then
    raise exception 'Only active admins and technicians can mark attendance.';
  end if;

  select value
    into configured_qr
  from public.app_settings
  where key = 'attendance_qr_value';

  if configured_qr is null or btrim(configured_qr) = ''
     or btrim(p_scanned_value) is distinct from btrim(configured_qr) then
    raise exception 'Invalid attendance QR. Scan the official QR and try again.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_user_id::text, 0));

  select *
    into open_session
  from public.checkout_logs
  where technician_id = current_user_id
    and check_out_time is null
  order by check_in_time desc
  limit 1
  for update;

  if found then
    worked_minutes := greatest(
      0,
      round(extract(epoch from (marked_at - open_session.check_in_time)) / 60)::integer
    );

    update public.checkout_logs
    set check_out_time = marked_at,
        total_minutes = worked_minutes,
        total_hours = round(worked_minutes::numeric / 60, 2),
        checkout_type = 'normal'
    where id = open_session.id;

    insert into public.update_log
      (category, description, by_user_id, by_name, by_role, logged_at)
    values
      ('attendance', current_profile.name || ' checked OUT (' || worked_minutes || ' minutes)',
       current_user_id, current_profile.name, current_profile.role, marked_at);

    return jsonb_build_object(
      'action', 'check_out',
      'attendance_id', open_session.id,
      'check_in_time', open_session.check_in_time,
      'check_out_time', marked_at,
      'total_minutes', worked_minutes
    );
  end if;

  insert into public.checkout_logs
    (technician_id, technician_name, role, check_in_time, attendance_date)
  values
    (current_user_id, current_profile.name, current_profile.role, marked_at,
     (marked_at at time zone 'Asia/Kolkata')::date)
  returning * into open_session;

  insert into public.update_log
    (category, description, by_user_id, by_name, by_role, logged_at)
  values
    ('attendance', current_profile.name || ' checked IN',
     current_user_id, current_profile.name, current_profile.role, marked_at);

  return jsonb_build_object(
    'action', 'check_in',
    'attendance_id', open_session.id,
    'check_in_time', marked_at
  );
end;
$$;

revoke all on function public.mark_attendance_with_qr(text) from public, anon;
grant execute on function public.mark_attendance_with_qr(text) to authenticated;

create or replace function public.get_or_create_attendance_qr()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  attendance_qr text;
begin
  if not public.is_manager_or_admin() then
    raise exception 'Only an active admin or manager can create the attendance QR.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('spag-attendance-qr', 0));

  select value
    into attendance_qr
  from public.app_settings
  where key = 'attendance_qr_value';

  if attendance_qr is null or btrim(attendance_qr) = '' then
    attendance_qr := 'SPAG-ATTENDANCE:' || gen_random_uuid()::text;

    insert into public.app_settings (key, value)
    values ('attendance_qr_value', attendance_qr)
    on conflict (key) do update
      set value = case
        when btrim(app_settings.value) = '' then excluded.value
        else app_settings.value
      end
    returning value into attendance_qr;

    if attendance_qr is null or btrim(attendance_qr) = '' then
      select value
        into attendance_qr
      from public.app_settings
      where key = 'attendance_qr_value';
    end if;
  end if;

  return attendance_qr;
end;
$$;

revoke all on function public.get_or_create_attendance_qr() from public, anon;
grant execute on function public.get_or_create_attendance_qr() to authenticated;

revoke insert, update, delete on public.checkout_logs from anon, authenticated;
grant select on public.checkout_logs to authenticated;

create index if not exists checkout_logs_open_user_idx
  on public.checkout_logs (technician_id, check_in_time desc)
  where check_out_time is null;

insert into public.app_settings (key, value)
values ('attendance_qr_value', '')
on conflict (key) do nothing;

-- Manager job assignments, atomic claims for general jobs, and job audit history.
-- Run after the SPAGGLOBAL schema has been installed.

alter table public.jobs
  add column if not exists assigned_to_name text,
  add column if not exists created_by text;

alter table public.jobs enable row level security;
alter table public.job_time_log enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('jobs', 'job_time_log')
  loop
    execute format(
      'drop policy %I on public.%I',
      existing_policy.policyname,
      existing_policy.tablename
    );
  end loop;
end;
$$;

create or replace function public.log_job_creation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_name text;
  creator_role text;
begin
  select name, role
    into creator_name, creator_role
  from public.app_users
  where id = (select auth.uid());

  insert into public.job_time_log (job_id, event, event_time, by_name, by_role, notes)
  values (
    new.id,
    'job_created',
    new.created_at,
    coalesce(creator_name, new.created_by, 'System'),
    creator_role,
    'Job created'
  );
  return new;
end;
$$;

drop trigger if exists jobs_log_creation on public.jobs;
create trigger jobs_log_creation
  after insert on public.jobs
  for each row execute function public.log_job_creation();

insert into public.job_time_log (job_id, event, event_time, by_name, notes)
select jobs.id, 'job_created', jobs.created_at, coalesce(jobs.created_by, 'System'), 'Job created'
from public.jobs
where not exists (
  select 1
  from public.job_time_log
  where job_time_log.job_id = jobs.id
    and job_time_log.event = 'job_created'
);

create policy "Active team can see assigned and open jobs"
  on public.jobs
  for select
  to authenticated
  using (
    public.is_manager_or_admin()
    or (
      public.is_active_app_user()
      and (
        assigned_to = (select auth.uid())
        or (assigned_to is null and status = 'pending')
      )
    )
  );

create policy "Managers can create jobs"
  on public.jobs
  for insert
  to authenticated
  with check (public.is_manager_or_admin());

create policy "Managers and assigned technicians can update jobs"
  on public.jobs
  for update
  to authenticated
  using (
    public.is_manager_or_admin()
    or (public.is_active_app_user() and assigned_to = (select auth.uid()))
  )
  with check (
    public.is_manager_or_admin()
    or (public.is_active_app_user() and assigned_to = (select auth.uid()))
  );

create policy "Managers can delete jobs"
  on public.jobs
  for delete
  to authenticated
  using (public.is_manager_or_admin());

create policy "Team can view job history"
  on public.job_time_log
  for select
  to authenticated
  using (
    public.is_manager_or_admin()
    or exists (
      select 1
      from public.jobs
      where jobs.id = job_time_log.job_id
        and (
          jobs.assigned_to = (select auth.uid())
          or (jobs.assigned_to is null and jobs.status = 'pending')
        )
    )
  );

create policy "Managers and assigned technicians can add job history"
  on public.job_time_log
  for insert
  to authenticated
  with check (
    public.is_manager_or_admin()
    or (
      public.is_active_app_user()
      and exists (
        select 1
        from public.jobs
        where jobs.id = job_time_log.job_id
          and jobs.assigned_to = (select auth.uid())
      )
    )
  );

create or replace function public.claim_general_job(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  current_profile record;
  target_job public.jobs%rowtype;
  claimed_at timestamptz := clock_timestamp();
begin
  if current_user_id is null then
    raise exception 'Sign in before claiming a job.';
  end if;

  select name, role, status
    into current_profile
  from public.app_users
  where id = current_user_id;

  if not found or current_profile.status <> 'active'
     or current_profile.role <> 'technician' then
    raise exception 'Only active technicians can claim general jobs.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_user_id::text, 1));

  if exists (
    select 1
    from public.jobs
    where assigned_to = current_user_id
      and status in ('active', 'paused', 'extra_hrs_requested')
  ) then
    raise exception 'Complete or resume your current job before claiming another.';
  end if;

  select *
    into target_job
  from public.jobs
  where id = p_job_id
  for update;

  if not found then
    raise exception 'Job not found.';
  end if;

  if target_job.status <> 'pending' or target_job.assigned_to is not null then
    raise exception 'This general job has already been claimed or assigned.';
  end if;

  update public.jobs
  set assigned_to = current_user_id,
      assigned_to_name = current_profile.name
  where id = p_job_id
  returning * into target_job;

  insert into public.job_time_log (job_id, event, event_time, by_name, by_role, notes)
  values (
    target_job.id,
    'job_claimed',
    claimed_at,
    current_profile.name,
    current_profile.role,
    'Technician claimed a general job'
  );

  insert into public.update_log
    (category, description, by_user_id, by_name, by_role, logged_at)
  values (
    'job',
    current_profile.name || ' claimed general job — ' || target_job.customer_name,
    current_user_id,
    current_profile.name,
    current_profile.role,
    claimed_at
  );

  return jsonb_build_object(
    'id', target_job.id,
    'assigned_to', target_job.assigned_to,
    'assigned_to_name', target_job.assigned_to_name
  );
end;
$$;

revoke all on function public.claim_general_job(uuid) from public, anon;
grant execute on function public.claim_general_job(uuid) to authenticated;
revoke all on function public.log_job_creation() from public, anon, authenticated;

create index if not exists jobs_general_pending_idx
  on public.jobs (created_at desc)
  where assigned_to is null and status = 'pending';

-- Technicians and admins may request leave/permission.
-- Admins may review all requests; managers may review technician requests only.
alter table public.leave_requests enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'leave_requests'
  loop
    execute format('drop policy %I on public.leave_requests', existing_policy.policyname);
  end loop;
end;
$$;

create policy "Owners and managers can view leave requests"
  on public.leave_requests
  for select
  to authenticated
  using (
    public.is_manager_or_admin()
    or (public.is_active_app_user() and technician_id = (select auth.uid()))
  );

create policy "Technicians and admins can submit own requests"
  on public.leave_requests
  for insert
  to authenticated
  with check (
    technician_id = (select auth.uid())
    and status = 'pending'
    and exists (
      select 1
      from public.app_users requester
      where requester.id = (select auth.uid())
        and requester.status = 'active'
        and requester.role in ('technician', 'admin')
    )
  );

create policy "Admins and managers can review eligible requests"
  on public.leave_requests
  for update
  to authenticated
  using (
    public.is_manager_or_admin()
    and status = 'pending'
    and technician_id <> (select auth.uid())
    and (
      exists (
        select 1 from public.app_users reviewer
        where reviewer.id = (select auth.uid()) and reviewer.role = 'admin'
      )
      or exists (
        select 1 from public.app_users requester
        where requester.id = leave_requests.technician_id and requester.role = 'technician'
      )
    )
  )
  with check (
    public.is_manager_or_admin()
    and status in ('approved', 'rejected')
    and approved_by_id = (select auth.uid())
    and technician_id <> (select auth.uid())
    and (
      exists (
        select 1 from public.app_users reviewer
        where reviewer.id = (select auth.uid()) and reviewer.role = 'admin'
      )
      or exists (
        select 1 from public.app_users requester
        where requester.id = leave_requests.technician_id and requester.role = 'technician'
      )
    )
  );

create policy "Owners can delete pending leave requests"
  on public.leave_requests
  for delete
  to authenticated
  using (
    public.is_active_app_user()
    and technician_id = (select auth.uid())
    and status = 'pending'
  );

-- 4. EMI payment history is created before tenant isolation is applied.

-- ============================================================
-- EMI HISTORY — one row per payment collected.
-- Columns map 1:1 to the EMI History table in the app.
-- Run once in Supabase → SQL Editor. Safe to re-run.
-- ============================================================
create table if not exists public.emi_history (
  id                 uuid primary key default gen_random_uuid(),
  paid_at            timestamptz   not null default now(),   -- Date & Time
  customer_id        uuid,                                    -- optional link to customers.id
  customer_name      text          not null,                 -- Customer Name
  customer_mobile    text          default '',               -- Mobile
  due_number         int,                                    -- Due #  (null = custom / ad-hoc payment)
  amount             numeric(12,2) not null,                 -- Amount
  mode               text          not null default 'CASH',  -- Mode (CASH / UPI / CARD / BANK / CHEQUE / ONLINE)
  collected_by_id    uuid,
  collected_by_name  text,                                   -- Collected By
  collected_by_role  text,                                   -- Role
  created_at         timestamptz   not null default now()
);

-- App uses the public/anon key — turn RLS off and grant access (same as the rest of the app)
alter table public.emi_history disable row level security;
grant all on public.emi_history to anon, authenticated, service_role;

-- Indexes for the history list + customer search
create index if not exists idx_emi_history_paid_at  on public.emi_history(paid_at desc);
create index if not exists idx_emi_history_customer on public.emi_history(customer_id);
create index if not exists idx_emi_history_mobile   on public.emi_history(customer_mobile);
create index if not exists idx_emi_history_name     on public.emi_history(customer_name);

-- Make the new table visible to the API immediately
notify pgrst, 'reload schema';

select 'emi_history ready ✓' as status;

-- 5. Tenant isolation and tenant-aware RPCs.

-- Tenant foundation for the SPAGGLOBAL INVENTORY application.
-- Run after the current schema/auth migrations. Existing records are assigned
-- to the first tenant; do not run the destructive schema.sql setup afterward.

create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  logo_url text,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

insert into public.tenants (name, slug)
values ('SPAGGLOBAL INVENTORY', 'spag-global')
on conflict (slug) do nothing;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_users
  add column if not exists tenant_id uuid;

create or replace function public.is_platform_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_admins pa
    join public.app_users au on au.id = pa.user_id
    where pa.user_id = (select auth.uid())
      and au.status = 'active'
  );
$$;

create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select au.tenant_id
  from public.app_users au
  join public.tenants t on t.id = au.tenant_id and t.status = 'active'
  where au.id = (select auth.uid())
    and au.status = 'active'
  limit 1;
$$;

create or replace function public.is_tenant_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_users au
    where au.id = (select auth.uid())
      and au.status = 'active'
      and au.role = 'admin'
      and au.tenant_id = public.current_tenant_id()
  );
$$;

grant execute on function public.is_platform_owner() to authenticated;
grant execute on function public.current_tenant_id() to authenticated;
grant execute on function public.is_tenant_admin() to authenticated;

create or replace function public.is_active_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_owner() or exists (
    select 1
    from public.app_users au
    join public.tenants t on t.id = au.tenant_id
    where au.id = (select auth.uid())
      and au.status = 'active'
      and t.status = 'active'
  );
$$;

create or replace function public.is_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_platform_owner() or exists (
    select 1
    from public.app_users au
    join public.tenants t on t.id = au.tenant_id
    where au.id = (select auth.uid())
      and au.status = 'active'
      and t.status = 'active'
      and au.role in ('admin', 'manager')
  );
$$;

grant execute on function public.is_active_app_user() to authenticated;
grant execute on function public.is_manager_or_admin() to authenticated;

alter table public.customers
  add column if not exists last_service_date timestamptz,
  add column if not exists next_service_due_date timestamptz,
  add column if not exists days_since_last_service integer;

create or replace function public.enforce_same_tenant_foreign_keys()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_referenced_tenant_id uuid;
  v_reference_value text;
  v_foreign_key record;
begin
  v_tenant_id := (to_jsonb(new) ->> 'tenant_id')::uuid;

  for v_foreign_key in
    select local_column.attname as local_column,
           foreign_column.attname as foreign_column,
           constraint_row.confrelid
    from pg_constraint constraint_row
    join unnest(constraint_row.conkey) with ordinality local_key(attnum, position) on true
    join unnest(constraint_row.confkey) with ordinality foreign_key(attnum, position)
      on foreign_key.position = local_key.position
    join pg_attribute local_column
      on local_column.attrelid = constraint_row.conrelid
      and local_column.attnum = local_key.attnum
    join pg_attribute foreign_column
      on foreign_column.attrelid = constraint_row.confrelid
      and foreign_column.attnum = foreign_key.attnum
    join pg_attribute tenant_column
      on tenant_column.attrelid = constraint_row.confrelid
      and tenant_column.attname = 'tenant_id'
      and not tenant_column.attisdropped
    where constraint_row.conrelid = tg_relid
      and constraint_row.contype = 'f'
      and cardinality(constraint_row.conkey) = 1
  loop
    v_reference_value := to_jsonb(new) ->> v_foreign_key.local_column;
    if v_reference_value is null then
      continue;
    end if;

    execute format(
      'select tenant_id from %s where %I::text = $1 limit 1',
      v_foreign_key.confrelid::regclass,
      v_foreign_key.foreign_column
    )
    into v_referenced_tenant_id
    using v_reference_value;

    if v_referenced_tenant_id is not null and v_referenced_tenant_id <> v_tenant_id then
      raise exception 'Related record belongs to a different tenant'
        using errcode = '23514';
    end if;
  end loop;

  return new;
end;
$$;

do $$
declare
  v_tenant_id uuid;
  v_table record;
  v_had_policies boolean;
begin
  select id into strict v_tenant_id
  from public.tenants
  where slug = 'spag-global';

  for v_table in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relname not in ('tenants', 'platform_admins')
      and not exists (
        select 1
        from pg_depend extension_dependency
        where extension_dependency.classid = 'pg_class'::regclass
          and extension_dependency.objid = c.oid
          and extension_dependency.deptype in ('e', 'i')
      )
  loop
    v_had_policies := exists (
      select 1
      from pg_policy p
      where p.polrelid = format('public.%I', v_table.relname)::regclass
    );

    execute format(
      'alter table public.%I add column if not exists tenant_id uuid',
      v_table.relname
    );
    execute format(
      'update public.%I set tenant_id = $1 where tenant_id is null',
      v_table.relname
    ) using v_tenant_id;
    execute format(
      'alter table public.%I alter column tenant_id set default coalesce(public.current_tenant_id(), %L::uuid)',
      v_table.relname,
      v_tenant_id
    );
    execute format(
      'alter table public.%I alter column tenant_id set not null',
      v_table.relname
    );
    if not exists (
      select 1
      from pg_constraint
      where conrelid = format('public.%I', v_table.relname)::regclass
        and conname = v_table.relname || '_tenant_id_fkey'
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (tenant_id) references public.tenants(id)',
        v_table.relname,
        v_table.relname || '_tenant_id_fkey'
      );
    end if;
    execute format(
      'create index if not exists %I on public.%I (tenant_id)',
      v_table.relname || '_tenant_id_idx',
      v_table.relname
    );
    execute format(
      'alter table public.%I enable row level security',
      v_table.relname
    );

    if not v_had_policies then
      execute format(
        'create policy %I on public.%I for all to authenticated using (public.is_platform_owner() or (public.is_active_app_user() and tenant_id = public.current_tenant_id())) with check (public.is_platform_owner() or (public.is_active_app_user() and tenant_id = public.current_tenant_id()))',
        v_table.relname || '_tenant_access',
        v_table.relname
      );
    end if;

    execute format(
      'drop policy if exists %I on public.%I',
      v_table.relname || '_tenant_isolation',
      v_table.relname
    );
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public.is_platform_owner() or (public.is_active_app_user() and tenant_id = public.current_tenant_id())) with check (public.is_platform_owner() or (public.is_active_app_user() and tenant_id = public.current_tenant_id()))',
      v_table.relname || '_tenant_isolation',
      v_table.relname
    );
  end loop;

  if exists (
    select 1
    from pg_constraint
    where conrelid = 'public.branches'::regclass
      and contype = 'p'
  ) then
    execute (
      select format('alter table public.branches drop constraint %I', conname)
      from pg_constraint
      where conrelid = 'public.branches'::regclass
        and contype = 'p'
    );
    alter table public.branches add constraint branches_tenant_id_id_pk primary key (tenant_id, id);
  end if;

  for v_table in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relname not in ('tenants', 'platform_admins')
      and not exists (
        select 1
        from pg_depend extension_dependency
        where extension_dependency.classid = 'pg_class'::regclass
          and extension_dependency.objid = c.oid
          and extension_dependency.deptype in ('e', 'i')
      )
  loop
    execute format(
      'drop trigger if exists %I on public.%I',
      v_table.relname || '_same_tenant_fks',
      v_table.relname
    );
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.enforce_same_tenant_foreign_keys()',
      v_table.relname || '_same_tenant_fks',
      v_table.relname
    );
  end loop;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.app_users'::regclass
      and conname = 'app_users_tenant_id_fkey'
  ) then
    alter table public.app_users
      add constraint app_users_tenant_id_fkey
      foreign key (tenant_id) references public.tenants(id);
  end if;
end;
$$;

-- app_settings used to have a globally unique key. Scope the same settings
-- independently for every tenant.
do $$
declare
  v_pk_name text;
begin
  select conname into v_pk_name
  from pg_constraint
  where conrelid = 'public.app_settings'::regclass
    and contype = 'p';

  if v_pk_name is not null then
    execute format('alter table public.app_settings drop constraint %I', v_pk_name);
  end if;

  alter table public.app_settings
    add constraint app_settings_tenant_key_pk primary key (tenant_id, key);
end;
$$;

insert into public.app_settings (tenant_id, key, value)
select tenants.id, settings.key, settings.value
from public.tenants
cross join (values
  ('analytics_shared', 'false'),
  ('b2c_monthly_target', '1500000'),
  ('b2b_monthly_target', '3500000'),
  ('attendance_qr_value', '')
) as settings(key, value)
where tenants.slug = 'spag-global'
on conflict (tenant_id, key) do nothing;

do $$
declare
  v_unique_name text;
begin
  select constraint_row.conname into v_unique_name
  from pg_constraint constraint_row
  where constraint_row.conrelid = 'public.online_orders'::regclass
    and constraint_row.contype = 'u'
    and (
      select array_agg(attribute_row.attname order by key_column.position)
      from unnest(constraint_row.conkey) with ordinality key_column(attnum, position)
      join pg_attribute attribute_row
        on attribute_row.attrelid = constraint_row.conrelid
       and attribute_row.attnum = key_column.attnum
    ) = array['order_number']::name[]
  limit 1;

  if v_unique_name is not null then
    execute format('alter table public.online_orders drop constraint %I', v_unique_name);
  end if;

  create unique index if not exists online_orders_tenant_order_number_unique
    on public.online_orders (tenant_id, order_number);
end;
$$;

insert into public.branches (tenant_id, id, name)
select tenants.id, branches.id, branches.name
from public.tenants
cross join (values
  ('branch_1', 'Main Branch'),
  ('head_office', 'Head Office')
) as branches(id, name)
where tenants.slug = 'spag-global'
on conflict (tenant_id, id) do nothing;

-- A view owned by a privileged role can otherwise bypass RLS on its source
-- tables. Make every existing public view apply the requesting user's policies.
do $$
declare
  v_view record;
begin
  for v_view in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'v'
  loop
    execute format('alter view public.%I set (security_invoker = true)', v_view.relname);
  end loop;
end;
$$;

revoke all on all tables in schema public from anon;

alter table public.tenants enable row level security;
drop policy if exists tenants_read_own_or_platform on public.tenants;
create policy tenants_read_own_or_platform
  on public.tenants for select to authenticated
  using (public.is_platform_owner() or (id = public.current_tenant_id() and status = 'active'));
drop policy if exists tenants_update_own_or_platform on public.tenants;
create policy tenants_update_own_or_platform
  on public.tenants for update to authenticated
  using (public.is_platform_owner() or (id = public.current_tenant_id() and public.is_tenant_admin()))
  with check (public.is_platform_owner() or (id = public.current_tenant_id() and public.is_tenant_admin()));
drop policy if exists tenants_platform_insert on public.tenants;
create policy tenants_platform_insert
  on public.tenants for insert to authenticated
  with check (public.is_platform_owner());
drop policy if exists tenants_platform_delete on public.tenants;
create policy tenants_platform_delete
  on public.tenants for delete to authenticated
  using (public.is_platform_owner());

alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from anon, authenticated;
revoke insert, update, delete on public.tenants from anon, authenticated;
grant select on public.tenants to authenticated;
grant update (name, logo_url) on public.tenants to authenticated;

create or replace function public.set_tenant_status(p_tenant_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_owner() then
    raise exception 'Only the platform owner can change client status.'
      using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'Tenant status must be active or suspended.'
      using errcode = '22023';
  end if;

  update public.tenants
  set status = p_status
  where id = p_tenant_id;

  if not found then
    raise exception 'Client tenant not found.';
  end if;
end;
$$;

revoke all on function public.set_tenant_status(uuid, text) from public, anon;
grant execute on function public.set_tenant_status(uuid, text) to authenticated;

create or replace function public.log_attendance_qr_scan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.qr_scan_history
    (tenant_id, attendance_id, technician_id, qr_code_type)
  values (
    new.tenant_id,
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

-- Configure tenant branding images as public assets; writes must use the
-- authenticated user's own tenant-id folder.
insert into storage.buckets (id, name, public)
values ('tenant-branding', 'tenant-branding', true)
on conflict (id) do update set public = true;

drop policy if exists tenant_branding_read on storage.objects;
create policy tenant_branding_read
  on storage.objects for select to public
  using (bucket_id = 'tenant-branding');
drop policy if exists tenant_branding_insert on storage.objects;
create policy tenant_branding_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'tenant-branding'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and (public.is_platform_owner() or public.is_tenant_admin())
  );
drop policy if exists tenant_branding_update on storage.objects;
create policy tenant_branding_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'tenant-branding'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and (public.is_platform_owner() or public.is_tenant_admin())
  )
  with check (
    bucket_id = 'tenant-branding'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and (public.is_platform_owner() or public.is_tenant_admin())
  );
drop policy if exists tenant_branding_delete on storage.objects;
create policy tenant_branding_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'tenant-branding'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and (public.is_platform_owner() or public.is_tenant_admin())
  );

-- These existing SECURITY DEFINER RPCs bypass row-level security, so they
-- explicitly use the caller's tenant rather than relying on RLS filters.
create or replace function public.mark_attendance_with_qr(p_scanned_value text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  current_workspace_id uuid := public.current_tenant_id();
  current_profile record;
  configured_qr text;
  open_session public.checkout_logs%rowtype;
  marked_at timestamptz := clock_timestamp();
  worked_minutes integer;
begin
  if current_user_id is null or current_workspace_id is null then
    raise exception 'Sign in to an active client workspace before marking attendance.';
  end if;

  select name, role, status, tenant_id
    into current_profile
  from public.app_users
  where id = current_user_id;

  if not found or current_profile.status <> 'active'
     or current_profile.tenant_id <> current_workspace_id
     or current_profile.role not in ('admin', 'technician') then
    raise exception 'Only active admins and technicians can mark attendance.';
  end if;

  select value into configured_qr
  from public.app_settings
  where tenant_id = current_workspace_id
    and key = 'attendance_qr_value';

  if configured_qr is null or btrim(configured_qr) = ''
     or btrim(p_scanned_value) is distinct from btrim(configured_qr) then
    raise exception 'Invalid attendance QR. Scan the official QR and try again.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_workspace_id::text || current_user_id::text, 0));

  select * into open_session
  from public.checkout_logs
  where tenant_id = current_workspace_id
    and technician_id = current_user_id
    and check_out_time is null
  order by check_in_time desc
  limit 1
  for update;

  if found then
    worked_minutes := greatest(
      0,
      round(extract(epoch from (marked_at - open_session.check_in_time)) / 60)::integer
    );

    update public.checkout_logs
    set check_out_time = marked_at,
        total_minutes = worked_minutes,
        total_hours = round(worked_minutes::numeric / 60, 2),
        checkout_type = 'normal'
    where id = open_session.id
      and tenant_id = current_workspace_id;

    insert into public.update_log
      (tenant_id, category, description, by_user_id, by_name, by_role, logged_at)
    values
      (current_workspace_id, 'attendance',
       current_profile.name || ' checked OUT (' || worked_minutes || ' minutes)',
       current_user_id, current_profile.name, current_profile.role, marked_at);

    return jsonb_build_object(
      'action', 'check_out',
      'attendance_id', open_session.id,
      'check_in_time', open_session.check_in_time,
      'check_out_time', marked_at,
      'total_minutes', worked_minutes
    );
  end if;

  insert into public.checkout_logs
    (tenant_id, technician_id, technician_name, role, check_in_time, attendance_date)
  values
    (current_workspace_id, current_user_id, current_profile.name, current_profile.role,
     marked_at, (marked_at at time zone 'Asia/Kolkata')::date)
  returning * into open_session;

  insert into public.update_log
    (tenant_id, category, description, by_user_id, by_name, by_role, logged_at)
  values
    (current_workspace_id, 'attendance', current_profile.name || ' checked IN',
     current_user_id, current_profile.name, current_profile.role, marked_at);

  return jsonb_build_object(
    'action', 'check_in',
    'attendance_id', open_session.id,
    'check_in_time', marked_at
  );
end;
$$;

create or replace function public.get_or_create_attendance_qr()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  attendance_qr text;
  current_workspace_id uuid := public.current_tenant_id();
begin
  if current_workspace_id is null or not public.is_manager_or_admin() then
    raise exception 'Only an active admin or manager in an active workspace can create the attendance QR.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_workspace_id::text || 'attendance-qr', 0));

  select value into attendance_qr
  from public.app_settings
  where tenant_id = current_workspace_id
    and key = 'attendance_qr_value';

  if attendance_qr is null or btrim(attendance_qr) = '' then
    attendance_qr := 'SPAG-ATTENDANCE:' || gen_random_uuid()::text;

    insert into public.app_settings (tenant_id, key, value)
    values (current_workspace_id, 'attendance_qr_value', attendance_qr)
    on conflict (tenant_id, key) do update
      set value = case
        when btrim(public.app_settings.value) = '' then excluded.value
        else public.app_settings.value
      end
    returning value into attendance_qr;
  end if;

  return attendance_qr;
end;
$$;

create or replace function public.log_job_creation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator_name text;
  creator_role text;
begin
  select name, role into creator_name, creator_role
  from public.app_users
  where id = (select auth.uid())
    and tenant_id = new.tenant_id;

  insert into public.job_time_log
    (tenant_id, job_id, event, event_time, by_name, by_role, notes)
  values (
    new.tenant_id,
    new.id,
    'job_created',
    new.created_at,
    coalesce(creator_name, new.created_by, 'System'),
    creator_role,
    'Job created'
  );
  return new;
end;
$$;

create or replace function public.claim_general_job(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  current_workspace_id uuid := public.current_tenant_id();
  current_profile record;
  target_job public.jobs%rowtype;
  claimed_at timestamptz := clock_timestamp();
begin
  if current_user_id is null or current_workspace_id is null then
    raise exception 'Sign in to an active client workspace before claiming a job.';
  end if;

  select name, role, status, tenant_id into current_profile
  from public.app_users
  where id = current_user_id;

  if not found or current_profile.status <> 'active'
     or current_profile.tenant_id <> current_workspace_id
     or current_profile.role <> 'technician' then
    raise exception 'Only active technicians can claim general jobs.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_workspace_id::text || current_user_id::text, 1));

  if exists (
    select 1 from public.jobs
    where tenant_id = current_workspace_id
      and assigned_to = current_user_id
      and status in ('active', 'paused', 'extra_hrs_requested')
  ) then
    raise exception 'Complete or resume your current job before claiming another.';
  end if;

  select * into target_job
  from public.jobs
  where id = p_job_id
    and tenant_id = current_workspace_id
  for update;

  if not found then
    raise exception 'Job not found.';
  end if;
  if target_job.status <> 'pending' or target_job.assigned_to is not null then
    raise exception 'This general job has already been claimed or assigned.';
  end if;

  update public.jobs
  set assigned_to = current_user_id,
      assigned_to_name = current_profile.name
  where id = p_job_id
    and tenant_id = current_workspace_id
  returning * into target_job;

  insert into public.job_time_log
    (tenant_id, job_id, event, event_time, by_name, by_role, notes)
  values (
    current_workspace_id, target_job.id, 'job_claimed', claimed_at,
    current_profile.name, current_profile.role, 'Technician claimed a general job'
  );

  insert into public.update_log
    (tenant_id, category, description, by_user_id, by_name, by_role, logged_at)
  values (
    current_workspace_id, 'job',
    current_profile.name || ' claimed general job — ' || target_job.customer_name,
    current_user_id, current_profile.name, current_profile.role, claimed_at
  );

  return jsonb_build_object(
    'id', target_job.id,
    'assigned_to', target_job.assigned_to,
    'assigned_to_name', target_job.assigned_to_name
  );
end;
$$;

revoke all on function public.mark_attendance_with_qr(text) from public, anon;
grant execute on function public.mark_attendance_with_qr(text) to authenticated;
revoke all on function public.get_or_create_attendance_qr() from public, anon;
grant execute on function public.get_or_create_attendance_qr() to authenticated;
revoke all on function public.claim_general_job(uuid) from public, anon;
grant execute on function public.claim_general_job(uuid) to authenticated;

-- Replaces older SECURITY DEFINER versions, which could create enquiries
-- without tenant isolation. The RPC only operates on the active caller tenant.
create or replace function public.generate_call_enquiries()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_customer record;
  v_completed_count integer;
  v_pending_exists boolean;
  v_service_type text;
begin
  if v_tenant_id is null or not public.is_active_app_user() then
    raise exception 'Sign in to an active client workspace to generate service enquiries.';
  end if;

  for v_customer in
    with latest_service as (
      select c.id as customer_id,
             c.name,
             c.mobile,
             c.area,
             greatest(max(sc.call_datetime::date), c.last_service_date::date) as last_service_date
      from public.customers c
      left join public.service_calls sc
        on sc.customer_id = c.id
       and sc.tenant_id = v_tenant_id
       and sc.status = 'complete'
      where c.tenant_id = v_tenant_id
        and c.business_type = 'b2c'
        and c.status = 'completed'
      group by c.id, c.name, c.mobile, c.area, c.last_service_date
    )
    select ls.customer_id,
           ls.name,
           ls.mobile,
           ls.area,
           min(coalesce(ls.last_service_date, p.installed_date)
             + coalesce(p.interval_days, 90)) as next_due_date
    from latest_service ls
    join public.purifiers p
      on p.customer_id = ls.customer_id
     and p.tenant_id = v_tenant_id
     and p.status = 'active'
     and p.installed_date is not null
    group by ls.customer_id, ls.name, ls.mobile, ls.area
  loop
    update public.customers
    set next_service_due_date = v_customer.next_due_date
    where id = v_customer.customer_id
      and tenant_id = v_tenant_id;

    select count(*) into v_completed_count
    from public.call_enquiries
    where tenant_id = v_tenant_id
      and customer_id = v_customer.customer_id
      and call_status = 'service_done';

    if v_completed_count >= 3 then
      continue;
    end if;

    select exists (
      select 1
      from public.call_enquiries
      where tenant_id = v_tenant_id
        and customer_id = v_customer.customer_id
        and call_status not in ('service_done', 'skipped')
    ) into v_pending_exists;

    if not v_pending_exists and v_customer.next_due_date <= current_date then
      v_service_type := case (random() * 2)::integer
        when 0 then 'general_service'
        when 1 then 'inline_set'
        else 'membrane'
      end;

      insert into public.call_enquiries (
        tenant_id,
        customer_id,
        customer_name,
        customer_mobile,
        customer_area,
        phone,
        inquiry_type,
        service_type,
        due_date,
        call_status,
        notes,
        created_at,
        updated_at
      ) values (
        v_tenant_id,
        v_customer.customer_id,
        v_customer.name,
        v_customer.mobile,
        v_customer.area,
        v_customer.mobile,
        'service_call',
        v_service_type,
        v_customer.next_due_date,
        'pending',
        'Auto-generated from installation or last completed service',
        now(),
        now()
      )
      on conflict do nothing;
    end if;
  end loop;
end;
$$;

revoke all on function public.generate_call_enquiries() from public, anon;
grant execute on function public.generate_call_enquiries() to authenticated;

-- 6. Tenant billing and demo-period management.

-- Platform-owner tenant details, demo periods, billing tracking, and access controls.
-- Run once after tenant_platform_foundation.sql.

alter table public.tenants
  add column if not exists plan_name text not null default 'Free',
  add column if not exists monthly_price numeric(12, 2) not null default 0,
  add column if not exists billing_status text not null default 'comped',
  add column if not exists billing_due_date date,
  add column if not exists last_payment_date date,
  add column if not exists is_demo boolean not null default false,
  add column if not exists demo_ends_on date;

alter table public.tenants
  alter column billing_status set default 'comped';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tenants'::regclass
      and conname = 'tenants_monthly_price_nonnegative'
  ) then
    alter table public.tenants
      add constraint tenants_monthly_price_nonnegative check (monthly_price >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tenants'::regclass
      and conname = 'tenants_billing_status_valid'
  ) then
    alter table public.tenants
      add constraint tenants_billing_status_valid
      check (billing_status in ('unpaid', 'paid', 'overdue', 'comped'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tenants'::regclass
      and conname = 'tenants_demo_expiry_required'
  ) then
    alter table public.tenants
      add constraint tenants_demo_expiry_required
      check (not is_demo or demo_ends_on is not null);
  end if;
end;
$$;

create or replace function public.current_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select au.tenant_id
  from public.app_users au
  join public.tenants t on t.id = au.tenant_id
  where au.id = (select auth.uid())
    and au.status = 'active'
    and t.status = 'active'
    and (not t.is_demo or t.demo_ends_on >= current_date)
  limit 1;
$$;

grant execute on function public.current_tenant_id() to authenticated;

create or replace function public.update_tenant_management(
  p_tenant_id uuid,
  p_name text,
  p_logo_url text,
  p_plan_name text,
  p_monthly_price numeric,
  p_billing_status text,
  p_billing_due_date date,
  p_last_payment_date date,
  p_is_demo boolean,
  p_demo_ends_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_owner() then
    raise exception 'Only the platform owner can manage client settings.'
      using errcode = '42501';
  end if;
  if p_tenant_id is null then
    raise exception 'Client tenant is required.' using errcode = '22023';
  end if;
  if p_name is null or btrim(p_name) = '' or length(btrim(p_name)) > 100 then
    raise exception 'Client name must be between 1 and 100 characters.'
      using errcode = '22023';
  end if;
  if p_logo_url is not null and (
    length(p_logo_url) > 2048 or p_logo_url !~* '^https://'
  ) then
    raise exception 'Logo URL must be an HTTPS URL up to 2048 characters.'
      using errcode = '22023';
  end if;
  if p_plan_name is null or btrim(p_plan_name) = '' or length(btrim(p_plan_name)) > 80 then
    raise exception 'Plan name must be between 1 and 80 characters.'
      using errcode = '22023';
  end if;
  if p_monthly_price is null or p_monthly_price < 0 then
    raise exception 'Monthly price must be zero or more.'
      using errcode = '22023';
  end if;
  if p_billing_status is null or p_billing_status not in ('unpaid', 'paid', 'overdue', 'comped') then
    raise exception 'Choose a valid billing status.'
      using errcode = '22023';
  end if;
  if p_is_demo is null or (p_is_demo and p_demo_ends_on is null) then
    raise exception 'A demo must have an expiry date.'
      using errcode = '22023';
  end if;

  update public.tenants
  set name = btrim(p_name),
      logo_url = nullif(btrim(p_logo_url), ''),
      plan_name = btrim(p_plan_name),
      monthly_price = p_monthly_price,
      billing_status = p_billing_status,
      billing_due_date = p_billing_due_date,
      last_payment_date = p_last_payment_date,
      is_demo = p_is_demo,
      demo_ends_on = case when p_is_demo then p_demo_ends_on else null end
  where id = p_tenant_id;

  if not found then
    raise exception 'Client tenant not found.';
  end if;
end;
$$;

revoke all on function public.update_tenant_management(
  uuid, text, text, text, numeric, text, date, date, boolean, date
) from public, anon;
grant execute on function public.update_tenant_management(
  uuid, text, text, text, numeric, text, date, date, boolean, date
) to authenticated;

-- 7. Global platform-owner settings and branding.

-- Global branding and contact settings for the platform owner portal.
-- Run after tenant_platform_foundation.sql.

create table if not exists public.platform_settings (
  id text primary key check (id = 'global'),
  company_name text not null default 'SPAGGLOBAL INVENTORY',
  logo_url text,
  support_email text not null default '',
  support_phone text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id)
values ('global')
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
grant select, update on public.platform_settings to authenticated;

drop policy if exists platform_settings_owner_access on public.platform_settings;
create policy platform_settings_owner_access
  on public.platform_settings for all to authenticated
  using (public.is_platform_owner())
  with check (public.is_platform_owner());

insert into storage.buckets (id, name, public)
values ('platform-branding', 'platform-branding', true)
on conflict (id) do update set public = true;

drop policy if exists platform_branding_read on storage.objects;
create policy platform_branding_read
  on storage.objects for select to public
  using (bucket_id = 'platform-branding');

drop policy if exists platform_branding_insert on storage.objects;
create policy platform_branding_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  );

drop policy if exists platform_branding_update on storage.objects;
create policy platform_branding_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  )
  with check (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  );

drop policy if exists platform_branding_delete on storage.objects;
create policy platform_branding_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  );

-- 8. Link jobs to customers and record tenant-safe job payments.
-- This migration runs after tenant_platform_foundation.sql because its
-- columns, indexes, and RPC are tenant-scoped.
alter table public.jobs
  add column if not exists customer_id uuid references public.customers(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.jobs'::regclass
      and conname = 'jobs_customer_id_fkey'
  ) then
    alter table public.jobs
      add constraint jobs_customer_id_fkey
      foreign key (customer_id) references public.customers(id) on delete set null;
  end if;
end;
$$;

create index if not exists jobs_tenant_customer_id_idx
  on public.jobs (tenant_id, customer_id);

alter table public.update_log
  add column if not exists branch text not null default 'branch_1',
  add column if not exists job_id uuid references public.jobs(id) on delete set null,
  add column if not exists job_payment_amount numeric(12,2);

create unique index if not exists update_log_job_payment_unique
  on public.update_log (tenant_id, job_id)
  where category = 'payment' and job_id is not null;

create or replace function public.record_job_cash_collection(p_job_id uuid, p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_tenant_id uuid := public.current_tenant_id();
  v_profile record;
  v_job public.jobs%rowtype;
  v_customer record;
  v_call public.service_calls%rowtype;
  v_existing_amount numeric(12,2);
  v_amount numeric(12,2) := round(p_amount, 2);
  v_received numeric(12,2);
  v_pending numeric(12,2);
begin
  if v_user_id is null or v_tenant_id is null or not public.is_active_app_user() then
    raise exception 'Sign in to an active client workspace to record a payment.';
  end if;
  if v_amount is null or v_amount <= 0 then
    raise exception 'Enter a payment amount greater than zero.';
  end if;

  select name, role, status, tenant_id into v_profile
  from public.app_users
  where id = v_user_id;

  if not found or v_profile.status <> 'active' or v_profile.tenant_id <> v_tenant_id
     or v_profile.role not in ('admin', 'manager', 'technician') then
    raise exception 'Your account cannot record job payments.';
  end if;

  select * into v_job
  from public.jobs
  where id = p_job_id and tenant_id = v_tenant_id
  for update;

  if not found then
    raise exception 'Job not found in your workspace.';
  end if;
  if v_profile.role = 'technician' and v_job.assigned_to is distinct from v_user_id then
    raise exception 'Only the assigned technician can record this job payment.';
  end if;
  if v_job.status not in ('active', 'paused', 'extra_hrs_requested') then
    raise exception 'This job is no longer active.';
  end if;

  select job_payment_amount into v_existing_amount
  from public.update_log
  where tenant_id = v_tenant_id
    and job_id = p_job_id
    and category = 'payment'
  for update;

  if found then
    if v_existing_amount is distinct from v_amount then
      raise exception 'A different payment amount is already recorded for this job.';
    end if;
    return jsonb_build_object('amount', v_existing_amount, 'already_recorded', true);
  end if;

  if v_job.customer_id is null then
    raise exception 'This job is not linked to a customer. Recreate or relink the job before recording payment.';
  end if;

  select name, mobile, branch, total_amount, initial_amount into v_customer
  from public.customers
  where id = v_job.customer_id and tenant_id = v_tenant_id;

  if not found then
    raise exception 'The job customer could not be found in this workspace.';
  end if;

  select * into v_call
  from public.service_calls
  where tenant_id = v_tenant_id
    and customer_id = v_job.customer_id
    and pending_amount > 0
  order by call_datetime desc
  limit 1
  for update;

  if not found then
    v_pending := greatest(0, coalesce(v_customer.total_amount, 0) - coalesce(v_customer.initial_amount, 0));
    if v_pending <= 0 then
      raise exception 'This customer has no existing EMI balance to collect.';
    end if;

    insert into public.service_calls (
      tenant_id, customer_id, call_datetime, total_amount, received_amount,
      pending_amount, status, payment_mode, spares_replaced, branch
    )
    values (
      v_tenant_id, v_job.customer_id, clock_timestamp(),
      coalesce(v_customer.total_amount, 0), coalesce(v_customer.initial_amount, 0),
      v_pending, 'pending', 'CASH', 'Customer balance', coalesce(v_customer.branch, 'branch_1')
    )
    returning * into v_call;
  end if;

  if v_amount > v_call.pending_amount then
    raise exception 'Payment exceeds this customer''s outstanding EMI balance of %.',
      v_call.pending_amount;
  end if;

  v_received := v_call.received_amount + v_amount;
  v_pending := greatest(0, v_call.pending_amount - v_amount);

  update public.service_calls
  set received_amount = v_received,
      pending_amount = v_pending,
      payment_mode = 'CASH',
      status = case when v_pending = 0 then 'complete' else 'pending' end,
      completed_at = case when v_pending = 0 then clock_timestamp() else null end,
      completed_by_name = case when v_pending = 0 then v_profile.name else null end
  where id = v_call.id;

  insert into public.update_log (
    tenant_id, category, description, by_user_id, by_name, by_role, logged_at,
    branch, job_id, job_payment_amount
  )
  values (
    v_tenant_id,
    'payment',
    'Payment collected (₹' || to_char(v_amount, 'FM999999999999990.00') ||
      ') from ' || v_customer.name || ' :: ' || coalesce(v_customer.mobile, '') || ' [CASH]',
    v_user_id, v_profile.name, v_profile.role, clock_timestamp(),
    v_customer.branch, p_job_id, v_amount
  );

  return jsonb_build_object('amount', v_amount, 'already_recorded', false);
end;
$$;

revoke all on function public.record_job_cash_collection(uuid, numeric) from public, anon;
grant execute on function public.record_job_cash_collection(uuid, numeric) to authenticated;

-- 9. Tenant activity tracking used by the current sign-in flow and owner portal.
-- Depends on tenant_platform_foundation.sql and tenant_management_controls.sql.
create table if not exists public.tenant_activity (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  last_seen_user_id uuid references public.app_users(id) on delete set null,
  last_seen_user_name text,
  last_seen_user_role text
);

alter table public.tenant_activity enable row level security;
drop policy if exists tenant_activity_platform_read on public.tenant_activity;
create policy tenant_activity_platform_read
  on public.tenant_activity for select to authenticated
  using (public.is_platform_owner());

revoke all on public.tenant_activity from anon, authenticated;
grant select on public.tenant_activity to authenticated;

create or replace function public.record_tenant_activity()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := (select auth.uid());
  v_user_name text;
  v_user_role text;
begin
  if v_tenant_id is null or v_user_id is null then
    raise exception 'An active tenant user is required to record workspace activity.'
      using errcode = '42501';
  end if;

  select au.name, au.role
    into v_user_name, v_user_role
  from public.app_users au
  where au.id = v_user_id
    and au.tenant_id = v_tenant_id
    and au.status = 'active';

  if not found then
    raise exception 'An active tenant user is required to record workspace activity.'
      using errcode = '42501';
  end if;

  insert into public.tenant_activity (
    tenant_id, last_seen_at, last_seen_user_id, last_seen_user_name, last_seen_user_role
  ) values (
    v_tenant_id, now(), v_user_id, v_user_name, v_user_role
  )
  on conflict (tenant_id) do update
  set last_seen_at = excluded.last_seen_at,
      last_seen_user_id = excluded.last_seen_user_id,
      last_seen_user_name = excluded.last_seen_user_name,
      last_seen_user_role = excluded.last_seen_user_role;
end;
$$;

revoke all on function public.record_tenant_activity() from public, anon;
grant execute on function public.record_tenant_activity() to authenticated;

create or replace function public.get_platform_tenant_activity()
returns table (
  tenant_id uuid,
  name text,
  slug text,
  status text,
  created_at timestamptz,
  plan_name text,
  monthly_price numeric,
  billing_status text,
  billing_due_date date,
  last_payment_date date,
  is_demo boolean,
  demo_ends_on date,
  last_seen_at timestamptz,
  last_seen_user_name text,
  last_seen_user_role text,
  active_user_count bigint,
  total_user_count bigint,
  customer_count bigint,
  job_count bigint,
  service_call_count bigint,
  stock_count bigint,
  last_data_activity timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_owner() then
    raise exception 'Only the platform owner can view tenant activity.'
      using errcode = '42501';
  end if;

  return query
  select
    t.id,
    t.name,
    t.slug,
    t.status,
    t.created_at,
    t.plan_name,
    t.monthly_price,
    t.billing_status,
    t.billing_due_date,
    t.last_payment_date,
    t.is_demo,
    t.demo_ends_on,
    activity.last_seen_at,
    activity.last_seen_user_name,
    activity.last_seen_user_role,
    (select count(*) from public.app_users au where au.tenant_id = t.id and au.status = 'active'),
    (select count(*) from public.app_users au where au.tenant_id = t.id),
    (select count(*) from public.customers c where c.tenant_id = t.id),
    (select count(*) from public.jobs j where j.tenant_id = t.id),
    (select count(*) from public.service_calls sc where sc.tenant_id = t.id),
    (select count(*) from public.stock s where s.tenant_id = t.id),
    greatest(
      (select max(c.created_at) from public.customers c where c.tenant_id = t.id),
      (select max(j.created_at) from public.jobs j where j.tenant_id = t.id),
      (select max(sc.created_at) from public.service_calls sc where sc.tenant_id = t.id),
      (select max(s.last_updated_at) from public.stock s where s.tenant_id = t.id)
    )
  from public.tenants t
  left join public.tenant_activity activity on activity.tenant_id = t.id
  order by t.created_at desc;
end;
$$;

revoke all on function public.get_platform_tenant_activity() from public, anon;
grant execute on function public.get_platform_tenant_activity() to authenticated;
