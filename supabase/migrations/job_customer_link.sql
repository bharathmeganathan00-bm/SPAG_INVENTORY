-- Persist the customer selected for a job so technician reports and payments
-- can be associated with the correct tenant customer.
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
