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
