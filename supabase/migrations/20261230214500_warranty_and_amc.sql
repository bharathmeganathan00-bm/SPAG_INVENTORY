create table if not exists public.warranty_service_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  sale_schedule_id uuid references public.sale_purifier_service_schedules(id) on delete cascade,
  purifier_id uuid references public.purifiers(id) on delete cascade,
  plan_type text not null check (plan_type in ('amc', 'normal')),
  decided_on date not null,
  decided_by uuid references public.app_users(id) on delete set null,
  check (num_nonnulls(sale_schedule_id, purifier_id) = 1),
  unique (tenant_id, id),
  unique (tenant_id, sale_schedule_id),
  unique (tenant_id, purifier_id)
);

create table if not exists public.warranty_amc_visits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  plan_id uuid not null,
  visit_number integer not null check (visit_number between 1 and 4),
  due_date date not null,
  completed_on date check (completed_on >= due_date),
  completed_by uuid references public.app_users(id) on delete set null,
  notes text not null default '',
  foreign key (tenant_id, plan_id) references public.warranty_service_plans(tenant_id, id) on delete cascade,
  unique (tenant_id, plan_id, visit_number)
);

create table if not exists public.warranty_complaints (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  plan_id uuid not null,
  notes text not null check (char_length(btrim(notes)) between 1 and 2000),
  created_at timestamptz not null default now(),
  created_by uuid references public.app_users(id) on delete set null,
  foreign key (tenant_id, plan_id) references public.warranty_service_plans(tenant_id, id) on delete cascade
);
create index if not exists warranty_complaints_plan_idx on public.warranty_complaints (tenant_id, plan_id, created_at desc);

create table if not exists public.warranty_installed_service_history (
  tenant_id uuid not null references public.tenants(id),
  purifier_id uuid not null references public.purifiers(id) on delete cascade,
  visit_number integer not null check (visit_number between 1 and 3),
  service_date date not null,
  notes text not null default '',
  completed_by uuid references public.app_users(id) on delete set null,
  primary key (tenant_id, purifier_id, visit_number)
);

do $$
declare
  v_table_name text;
begin
  foreach v_table_name in array array[
    'warranty_service_plans', 'warranty_amc_visits',
    'warranty_complaints', 'warranty_installed_service_history'
  ] loop
    execute format('alter table public.%I enable row level security', v_table_name);
    execute format('revoke all on public.%I from anon, authenticated', v_table_name);
    execute format('grant select on public.%I to authenticated', v_table_name);
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = v_table_name and policyname = 'warranty_workspace_read'
    ) then
      execute format(
        'create policy warranty_workspace_read on public.%I for select to authenticated
         using (tenant_id = (select public.current_tenant_id()))', v_table_name
      );
    end if;
  end loop;
end;
$$;

-- Locks the product on every write so a sale cancellation, service completion,
-- or plan decision cannot race another change for the same unit.
create or replace function public.lock_warranty_unit(p_source text, p_unit_id uuid)
returns table (service_count integer, base_date date, interval_days integer)
language plpgsql
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
begin
  if p_source = 'sale' then
    return query
    select s.service_count, coalesce(s.last_service_date, s.purchase_date), s.interval_days
    from public.sale_purifier_service_schedules s
    where s.tenant_id = v_tenant_id and s.id = p_unit_id and s.status = 'active'
    for update of s;
  elsif p_source = 'installed' then
    return query
    select p.done_count, coalesce(p.last_service_date, (c.last_service_date at time zone 'Asia/Kolkata')::date,
           p.installed_date, c.since), coalesce(nullif(p.interval_days, 0), 90)
    from public.purifiers p
    join public.customers c on c.tenant_id = p.tenant_id and c.id = p.customer_id
    where p.tenant_id = v_tenant_id and p.id = p_unit_id and p.status = 'active' and c.status = 'completed'
    for update of p;
  end if;
  if not found then
    raise exception 'Active warranty product was not found' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.get_warranty_products(p_business_type text)
returns table (
  source text, unit_id uuid, sale_id uuid, customer_id uuid, customer_number text, customer_name text,
  customer_mobile text, area text, product_name text, category text, brand text, serial_number text,
  start_date date, last_service_date date, base_date date, interval_days integer, service_count integer,
  plan_id uuid, plan_type text, decided_on date, next_due_date date,
  next_amc_visit_id uuid, amc_completed integer
)
language sql stable security definer
set search_path = ''
as $$
  with workspace as (select public.current_tenant_id() as id),
  units as (
    select 'sale'::text as source, s.id as unit_id, s.sale_id, s.customer_id,
           c.customer_id as customer_number, s.customer_name, s.customer_mobile, c.area,
           s.product_name, vp.category, vp.brand, 'Unit ' || s.unit_number as serial_number,
           s.purchase_date as start_date, s.last_service_date,
           coalesce(s.last_service_date, s.purchase_date) as base_date, s.interval_days, s.service_count
    from workspace
    join public.sale_purifier_service_schedules s on s.tenant_id = workspace.id
    left join public.customers c on c.id = s.customer_id and c.tenant_id = workspace.id
    left join public.sale_items i on i.id = s.sale_item_id and i.tenant_id = workspace.id
    left join public.vendor_products vp on vp.id = i.product_id and vp.tenant_id = workspace.id
    where s.status = 'active' and s.business_type = p_business_type

    union all

    select 'installed', p.id, null::uuid, p.customer_id, c.customer_id, c.name, c.mobile, c.area,
           coalesce(st.name, catalog.name, p.model), coalesce(st.category, catalog.category), null::text,
           p.serial_no, coalesce(p.installed_date, c.since),
           coalesce(p.last_service_date, (c.last_service_date at time zone 'Asia/Kolkata')::date),
           coalesce(p.last_service_date, (c.last_service_date at time zone 'Asia/Kolkata')::date,
                    p.installed_date, c.since),
           coalesce(nullif(p.interval_days, 0), 90), p.done_count
    from workspace
    join public.purifiers p on p.tenant_id = workspace.id
    join public.customers c on c.tenant_id = workspace.id and c.id = p.customer_id
    left join public.stock st on st.tenant_id = workspace.id and st.id::text = p.model
    left join public.products catalog on catalog.tenant_id = workspace.id and catalog.id::text = p.model
    where p.status = 'active' and c.status = 'completed' and c.business_type = p_business_type
  )
  select u.*, plan.id, plan.plan_type, plan.decided_on,
         case when u.service_count < 3 then u.base_date + u.interval_days
              when plan.plan_type = 'amc' then next_visit.due_date end,
         next_visit.id,
         case when plan.plan_type = 'amc' then coalesce(next_visit.visit_number - 1, 4) else 0 end
  from units u
  left join public.warranty_service_plans plan on plan.tenant_id = (select id from workspace)
    and ((u.source = 'sale' and plan.sale_schedule_id = u.unit_id)
      or (u.source = 'installed' and plan.purifier_id = u.unit_id))
  left join lateral (
    select visit.id, visit.visit_number, visit.due_date
    from public.warranty_amc_visits visit
    where visit.tenant_id = plan.tenant_id and visit.plan_id = plan.id and visit.completed_on is null
    order by visit.visit_number
    limit 1
  ) next_visit on plan.plan_type = 'amc';
$$;

create or replace function public.set_warranty_service_plan(p_source text, p_unit_id uuid, p_plan_type text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_unit record;
  v_plan public.warranty_service_plans%rowtype;
begin
  if v_tenant_id is null or public.is_manager_or_admin() is not true then
    raise exception 'Only managers and admins can set service plans' using errcode = '42501';
  end if;
  if p_plan_type is null or p_plan_type not in ('normal', 'amc') then
    raise exception 'Choose AMC or normal service' using errcode = '22023';
  end if;
  select * into strict v_unit from public.lock_warranty_unit(p_source, p_unit_id);
  if v_unit.service_count < 3 then
    raise exception 'Complete three warranty services before selecting a plan' using errcode = '22023';
  end if;

  select * into v_plan from public.warranty_service_plans
  where tenant_id = v_tenant_id
    and ((p_source = 'sale' and sale_schedule_id = p_unit_id)
      or (p_source = 'installed' and purifier_id = p_unit_id));
  if found then
    if v_plan.plan_type = p_plan_type then
      return v_plan.id;
    end if;
    if v_plan.plan_type = 'amc' then
      raise exception 'An accepted AMC already has scheduled visits' using errcode = '22023';
    end if;
    update public.warranty_service_plans
    set plan_type = p_plan_type, decided_on = v_today, decided_by = auth.uid()
    where id = v_plan.id;
  else
    insert into public.warranty_service_plans
      (tenant_id, sale_schedule_id, purifier_id, plan_type, decided_on, decided_by)
    values (v_tenant_id, case when p_source = 'sale' then p_unit_id end,
            case when p_source = 'installed' then p_unit_id end, p_plan_type, v_today, auth.uid())
    returning id into v_plan.id;
  end if;

  if p_plan_type = 'amc' then
    insert into public.warranty_amc_visits (tenant_id, plan_id, visit_number, due_date)
    select v_tenant_id, v_plan.id, n, (v_today + n * interval '3 months')::date
    from generate_series(1, 4) as visits(n);
  end if;
  return v_plan.id;
end;
$$;

create or replace function public.complete_installed_warranty_service(
  p_unit_id uuid, p_visit_number integer, p_service_date date, p_notes text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_unit record;
begin
  if v_tenant_id is null then
    raise exception 'Sign in to an active workspace' using errcode = '42501';
  end if;
  select * into strict v_unit from public.lock_warranty_unit('installed', p_unit_id);
  if v_unit.service_count >= 3 or p_visit_number is distinct from v_unit.service_count + 1 then
    raise exception 'The warranty visit has changed. Refresh and try again.' using errcode = '22023';
  end if;
  if v_unit.base_date is null or p_service_date is null or p_service_date < v_unit.base_date + v_unit.interval_days
    or p_service_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Choose a service date from the due date through today' using errcode = '22023';
  end if;

  insert into public.warranty_installed_service_history
    (tenant_id, purifier_id, visit_number, service_date, notes, completed_by)
  values (v_tenant_id, p_unit_id, p_visit_number, p_service_date, coalesce(btrim(p_notes), ''), auth.uid());

  update public.purifiers
  set done_count = p_visit_number, last_service_date = p_service_date
  where tenant_id = v_tenant_id and id = p_unit_id;
end;
$$;

-- Keep the existing sold-product RPC and its validation while ending its warranty at visit three.
do $$
declare
  definition text := pg_get_functiondef('public.complete_sale_purifier_service(uuid,date,text)'::regprocedure);
  due_date_statement text := 'v_due_date := coalesce(v_schedule.last_service_date, v_schedule.purchase_date) + v_schedule.interval_days;';
begin
  if strpos(definition, 'if v_schedule.service_count >= 3 then') > 0 then
    return;
  end if;
  if strpos(definition, due_date_statement) = 0 then
    raise exception 'Could not locate the sold-product service due date calculation';
  end if;
  execute replace(definition, due_date_statement,
    'if v_schedule.service_count >= 3 then
       raise exception ''All three warranty services are complete. Open Warranty to choose or view the service plan.'' using errcode = ''22023'';
     end if; ' || due_date_statement);
end;
$$;

create or replace function public.complete_warranty_amc_visit(p_visit_id uuid, p_service_date date, p_notes text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_plan public.warranty_service_plans%rowtype;
  v_visit public.warranty_amc_visits%rowtype;
begin
  if v_tenant_id is null then
    raise exception 'Sign in to an active workspace' using errcode = '42501';
  end if;
  select plan.* into strict v_plan
  from public.warranty_amc_visits visit
  join public.warranty_service_plans plan on plan.id = visit.plan_id and plan.tenant_id = visit.tenant_id
  where visit.id = p_visit_id and visit.tenant_id = v_tenant_id and plan.plan_type = 'amc';

  perform public.lock_warranty_unit(case when v_plan.sale_schedule_id is not null then 'sale' else 'installed' end,
    coalesce(v_plan.sale_schedule_id, v_plan.purifier_id));

  select * into v_visit from public.warranty_amc_visits
  where tenant_id = v_tenant_id and plan_id = v_plan.id and completed_on is null
  order by visit_number limit 1;
  if v_visit.id is distinct from p_visit_id then
    raise exception 'Only the next pending AMC service can be completed' using errcode = '22023';
  end if;
  if p_service_date is null or p_service_date < v_visit.due_date
    or p_service_date > (now() at time zone 'Asia/Kolkata')::date
    or exists (
      select 1 from public.warranty_amc_visits
      where tenant_id = v_tenant_id and plan_id = v_plan.id and completed_on > p_service_date
    ) then
    raise exception 'Choose a date from the due date or the last completed AMC visit through today' using errcode = '22023';
  end if;
  update public.warranty_amc_visits
  set completed_on = p_service_date, completed_by = auth.uid(), notes = coalesce(btrim(p_notes), '')
  where id = p_visit_id and tenant_id = v_tenant_id;
end;
$$;

create or replace function public.add_warranty_complaint(p_plan_id uuid, p_notes text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_plan public.warranty_service_plans%rowtype;
  v_complaint_id uuid;
begin
  if v_tenant_id is null then
    raise exception 'Sign in to an active workspace' using errcode = '42501';
  end if;
  if coalesce(char_length(btrim(p_notes)), 0) not between 1 and 2000 then
    raise exception 'Enter a complaint or issue up to 2,000 characters' using errcode = '22023';
  end if;
  select * into strict v_plan from public.warranty_service_plans
  where id = p_plan_id and tenant_id = v_tenant_id;
  perform public.lock_warranty_unit(case when v_plan.sale_schedule_id is not null then 'sale' else 'installed' end,
    coalesce(v_plan.sale_schedule_id, v_plan.purifier_id));

  if not exists (
    select 1 from public.warranty_service_plans
    where id = p_plan_id and tenant_id = v_tenant_id and plan_type = 'normal'
  ) then
    raise exception 'This product is not on the normal service plan' using errcode = '22023';
  end if;
  insert into public.warranty_complaints (tenant_id, plan_id, notes, created_by)
  values (v_tenant_id, p_plan_id, btrim(p_notes), auth.uid())
  returning id into v_complaint_id;
  return v_complaint_id;
end;
$$;

revoke all on function public.lock_warranty_unit(text, uuid) from public, anon, authenticated;
revoke all on function public.get_warranty_products(text),
  public.set_warranty_service_plan(text, uuid, text),
  public.complete_installed_warranty_service(uuid, integer, date, text),
  public.complete_warranty_amc_visit(uuid, date, text), public.add_warranty_complaint(uuid, text)
  from public, anon, authenticated;
grant execute on function public.get_warranty_products(text),
  public.set_warranty_service_plan(text, uuid, text),
  public.complete_installed_warranty_service(uuid, integer, date, text),
  public.complete_warranty_amc_visit(uuid, date, text), public.add_warranty_complaint(uuid, text)
  to authenticated;

notify pgrst, 'reload schema';
