alter table public.app_users
  drop constraint if exists app_users_role_check,
  add constraint app_users_role_check check (role in ('admin', 'manager', 'technician', 'staff'));

alter policy "Technicians and admins can submit own requests"
  on public.leave_requests
  with check (
    technician_id = (select auth.uid())
    and status = 'pending'
    and exists (
      select 1 from public.app_users requester
      where requester.id = (select auth.uid())
        and requester.status = 'active'
        and requester.role in ('technician', 'staff', 'admin')
    )
  );

alter policy "Admins and managers can review eligible requests"
  on public.leave_requests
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
        where requester.id = leave_requests.technician_id and requester.role in ('technician', 'staff')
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
        where requester.id = leave_requests.technician_id and requester.role in ('technician', 'staff')
      )
    )
  );

-- Preserve the installed RPC definitions, including their tenant and ownership checks.
-- Fail if a known role predicate has changed so it can be reviewed before applying.
do $migration$
declare
  change record;
  definition text;
begin
  for change in
    select * from (values
      (
        'public.mark_attendance_with_qr(text)'::regprocedure,
        $old$current_profile.role not in ('admin', 'technician')$old$,
        $new$current_profile.role not in ('admin', 'technician', 'staff')$new$
      ),
      (
        'public.claim_general_job(uuid)'::regprocedure,
        $old$current_profile.role <> 'technician'$old$,
        $new$current_profile.role not in ('technician', 'staff')$new$
      ),
      (
        'public.record_job_cash_collection(uuid,numeric)'::regprocedure,
        $old$v_profile.role not in ('admin', 'manager', 'technician')$old$,
        $new$v_profile.role not in ('admin', 'manager', 'technician', 'staff')$new$
      ),
      (
        'public.record_job_cash_collection(uuid,numeric)'::regprocedure,
        $old$v_profile.role = 'technician' and v_job.assigned_to is distinct from v_user_id$old$,
        $new$v_profile.role in ('technician', 'staff') and v_job.assigned_to is distinct from v_user_id$new$
      ),
      (
        'public.complete_sale_purifier_service(uuid,date,text)'::regprocedure,
        $old$v_role not in ('admin', 'manager', 'technician')$old$,
        $new$v_role not in ('admin', 'manager', 'technician', 'staff')$new$
      )
    ) as changes(signature, old_predicate, new_predicate)
  loop
    definition := pg_get_functiondef(change.signature);
    if strpos(definition, change.new_predicate) > 0 then
      continue;
    end if;
    if strpos(definition, change.old_predicate) = 0 then
      raise exception 'Expected role predicate was not found in %', change.signature;
    end if;
    execute replace(definition, change.old_predicate, change.new_predicate);
  end loop;
end;
$migration$;
