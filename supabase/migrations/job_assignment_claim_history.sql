-- Manager job assignments, atomic claims for general jobs, and job audit history.
-- Run after the H2O schema has been installed.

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
