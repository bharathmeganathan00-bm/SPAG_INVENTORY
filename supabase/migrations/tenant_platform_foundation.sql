-- Tenant foundation for the existing H2O application.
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
values ('H2O AQUA', 'h2o-aqua')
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
  where slug = 'h2o-aqua';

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
where tenants.slug = 'h2o-aqua'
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
where tenants.slug = 'h2o-aqua'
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
    attendance_qr := 'H2O-ATTENDANCE:' || gen_random_uuid()::text;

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
