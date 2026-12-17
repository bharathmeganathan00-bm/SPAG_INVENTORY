alter table public.vendor_products
  add column if not exists service_required boolean not null default false;

update public.vendor_products
set service_required = true
where lower(name) like '%purif%'
   or lower(category) like '%purif%';

grant update (service_required) on public.vendor_products to authenticated;

create table if not exists public.sale_purifier_service_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  sale_id uuid not null,
  sale_item_id uuid not null,
  customer_id uuid,
  customer_name text not null,
  customer_mobile text not null,
  business_type text not null check (business_type in ('b2c', 'b2b')),
  unit_number integer not null check (unit_number > 0),
  product_name text not null,
  purchase_date date not null,
  interval_days integer not null default 60 check (interval_days = 60),
  last_service_date date,
  service_count integer not null default 0 check (service_count >= 0),
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  constraint sale_purifier_service_schedules_sale_tenant_fkey
    foreign key (tenant_id, sale_id) references public.sales(tenant_id, id) on delete restrict
);

create unique index if not exists sale_purifier_service_active_unit_idx
  on public.sale_purifier_service_schedules (tenant_id, sale_item_id, unit_number)
  where status = 'active';
create index if not exists sale_purifier_service_due_idx
  on public.sale_purifier_service_schedules (tenant_id, business_type, status, purchase_date);

create table if not exists public.sale_purifier_service_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  schedule_id uuid not null,
  service_date date not null,
  notes text not null default '',
  completed_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint sale_purifier_service_history_schedule_tenant_fkey
    foreign key (tenant_id, schedule_id)
    references public.sale_purifier_service_schedules(tenant_id, id) on delete restrict,
  unique (tenant_id, schedule_id, service_date)
);

alter table public.sale_purifier_service_schedules enable row level security;
alter table public.sale_purifier_service_history enable row level security;
revoke all on public.sale_purifier_service_schedules, public.sale_purifier_service_history from anon, authenticated;
grant select on public.sale_purifier_service_schedules, public.sale_purifier_service_history to authenticated;

drop policy if exists sale_purifier_service_schedules_active_read on public.sale_purifier_service_schedules;
create policy sale_purifier_service_schedules_active_read
  on public.sale_purifier_service_schedules for select to authenticated
  using (public.is_active_app_user() and tenant_id = public.current_tenant_id());

drop policy if exists sale_purifier_service_history_active_read on public.sale_purifier_service_history;
create policy sale_purifier_service_history_active_read
  on public.sale_purifier_service_history for select to authenticated
  using (public.is_active_app_user() and tenant_id = public.current_tenant_id());

create or replace function public.sync_sale_purifier_service_schedule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales%rowtype;
  v_product public.vendor_products%rowtype;
  v_purchase_date date;
  v_unit integer;
begin
  if tg_op = 'DELETE' then
    update public.sale_purifier_service_schedules
    set status = 'cancelled', updated_at = clock_timestamp()
    where tenant_id = old.tenant_id and sale_item_id = old.id and status = 'active';
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.product_id is not distinct from old.product_id
      and new.quantity is not distinct from old.quantity then
      return new;
    end if;
    update public.sale_purifier_service_schedules
    set status = 'cancelled', updated_at = clock_timestamp()
    where tenant_id = old.tenant_id and sale_item_id = old.id and status = 'active';
  end if;

  select * into v_sale
  from public.sales
  where id = new.sale_id and tenant_id = new.tenant_id;
  if not found or v_sale.status <> 'completed' then
    return new;
  end if;

  select * into v_product
  from public.vendor_products
  where id = new.product_id and tenant_id = new.tenant_id;
  if not found or not v_product.service_required then
    return new;
  end if;

  v_purchase_date := (v_sale.created_at at time zone 'Asia/Kolkata')::date;
  for v_unit in 1..new.quantity loop
    insert into public.sale_purifier_service_schedules (
      tenant_id, sale_id, sale_item_id, customer_id, customer_name,
      customer_mobile, business_type, unit_number, product_name, purchase_date
    ) values (
      new.tenant_id, new.sale_id, new.id, v_sale.customer_id, v_sale.customer_name,
      v_sale.customer_mobile, v_sale.business_type, v_unit, new.product_name, v_purchase_date
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists sale_items_purifier_service_insert on public.sale_items;
create trigger sale_items_purifier_service_insert
  after insert on public.sale_items
  for each row execute function public.sync_sale_purifier_service_schedule();

drop trigger if exists sale_items_purifier_service_update on public.sale_items;
create trigger sale_items_purifier_service_update
  after update of product_id, quantity on public.sale_items
  for each row execute function public.sync_sale_purifier_service_schedule();

drop trigger if exists sale_items_purifier_service_delete on public.sale_items;
create trigger sale_items_purifier_service_delete
  after delete on public.sale_items
  for each row execute function public.sync_sale_purifier_service_schedule();

create or replace function public.sync_sale_purifier_service_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from new.status then
    update public.sale_purifier_service_schedules
    set status = 'cancelled', updated_at = clock_timestamp()
    where tenant_id = new.tenant_id and sale_id = new.id and status = 'active';
  end if;

  if new.customer_name is distinct from old.customer_name
    or new.customer_mobile is distinct from old.customer_mobile
    or new.customer_id is distinct from old.customer_id
    or new.business_type is distinct from old.business_type then
    update public.sale_purifier_service_schedules
    set customer_id = new.customer_id,
        customer_name = new.customer_name,
        customer_mobile = new.customer_mobile,
        business_type = new.business_type,
        updated_at = clock_timestamp()
    where tenant_id = new.tenant_id and sale_id = new.id and status = 'active';
  end if;
  return new;
end;
$$;

drop trigger if exists sales_sync_purifier_service on public.sales;
create trigger sales_sync_purifier_service
  after update of status, customer_id, customer_name, customer_mobile, business_type on public.sales
  for each row execute function public.sync_sale_purifier_service_customer();

create or replace function public.schedule_existing_purifier_sales()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.service_required and not old.service_required then
    insert into public.sale_purifier_service_schedules (
      tenant_id, sale_id, sale_item_id, customer_id, customer_name,
      customer_mobile, business_type, unit_number, product_name, purchase_date
    )
    select
      sale_item.tenant_id, sale_item.sale_id, sale_item.id, sale.customer_id,
      sale.customer_name, sale.customer_mobile, sale.business_type, units.unit_number,
      sale_item.product_name, (sale.created_at at time zone 'Asia/Kolkata')::date
    from public.sale_items sale_item
    join public.sales sale
      on sale.tenant_id = sale_item.tenant_id and sale.id = sale_item.sale_id
    cross join lateral generate_series(1, sale_item.quantity) as units(unit_number)
    where sale_item.tenant_id = new.tenant_id
      and sale_item.product_id = new.id
      and sale.status = 'completed'
    on conflict (tenant_id, sale_item_id, unit_number) where status = 'active' do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists vendor_products_schedule_existing_purifier_sales on public.vendor_products;
create trigger vendor_products_schedule_existing_purifier_sales
  after update of service_required on public.vendor_products
  for each row execute function public.schedule_existing_purifier_sales();

insert into public.sale_purifier_service_schedules (
  tenant_id, sale_id, sale_item_id, customer_id, customer_name,
  customer_mobile, business_type, unit_number, product_name, purchase_date
)
select
  sale_item.tenant_id, sale_item.sale_id, sale_item.id, sale.customer_id,
  sale.customer_name, sale.customer_mobile, sale.business_type, units.unit_number,
  sale_item.product_name, (sale.created_at at time zone 'Asia/Kolkata')::date
from public.sale_items sale_item
join public.sales sale
  on sale.tenant_id = sale_item.tenant_id and sale.id = sale_item.sale_id
join public.vendor_products product
  on product.tenant_id = sale_item.tenant_id and product.id = sale_item.product_id
cross join lateral generate_series(1, sale_item.quantity) as units(unit_number)
where sale.status = 'completed' and product.service_required
on conflict (tenant_id, sale_item_id, unit_number) where status = 'active' do nothing;

create or replace function public.complete_sale_purifier_service(
  p_schedule_id uuid,
  p_service_date date,
  p_notes text default ''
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
  v_schedule public.sale_purifier_service_schedules%rowtype;
  v_history_id uuid;
  v_due_date date;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_tenant_id is null or v_role is null or v_role not in ('admin', 'manager', 'technician') then
    raise exception 'You are not authorized to complete purifier services' using errcode = '42501';
  end if;
  if p_service_date is null or p_service_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Service date must be today or earlier' using errcode = '22023';
  end if;

  select * into v_schedule
  from public.sale_purifier_service_schedules
  where id = p_schedule_id and tenant_id = v_tenant_id and status = 'active'
  for update;
  if not found then
    raise exception 'Active purifier service schedule was not found' using errcode = 'P0002';
  end if;
  v_due_date := coalesce(v_schedule.last_service_date, v_schedule.purchase_date) + v_schedule.interval_days;
  if p_service_date < v_due_date then
    raise exception 'Service date cannot be before the scheduled due date %', v_due_date using errcode = '22023';
  end if;

  insert into public.sale_purifier_service_history
    (tenant_id, schedule_id, service_date, notes, completed_by)
  values
    (v_tenant_id, v_schedule.id, p_service_date, coalesce(p_notes, ''), v_user_id)
  returning id into v_history_id;

  update public.sale_purifier_service_schedules
  set last_service_date = p_service_date,
      service_count = service_count + 1,
      updated_at = clock_timestamp()
  where id = v_schedule.id and tenant_id = v_tenant_id;
  return v_history_id;
end;
$$;

revoke all on function public.complete_sale_purifier_service(uuid, date, text) from public, anon;
grant execute on function public.complete_sale_purifier_service(uuid, date, text) to authenticated;
