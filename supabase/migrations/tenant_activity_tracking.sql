    -- Track workspace access and provide platform-owner usage summaries.
    -- Run after tenant_platform_foundation.sql and tenant_management_controls.sql.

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
