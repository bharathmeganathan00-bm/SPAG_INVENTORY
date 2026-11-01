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

  perform pg_advisory_xact_lock(hashtextextended('h2o-attendance-qr', 0));

  select value
    into attendance_qr
  from public.app_settings
  where key = 'attendance_qr_value';

  if attendance_qr is null or btrim(attendance_qr) = '' then
    attendance_qr := 'H2O-ATTENDANCE:' || gen_random_uuid()::text;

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
