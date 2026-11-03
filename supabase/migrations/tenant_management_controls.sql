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
