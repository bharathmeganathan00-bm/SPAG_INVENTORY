-- Add persisted completion-report fields and two clearly labeled demo jobs:
-- one appears in today's Job Reports, the other in Job History (> 7 days old).
alter table public.jobs
  add column if not exists services_done text[] not null default '{}',
  add column if not exists components_installed jsonb not null default '{}',
  add column if not exists spares_used text not null default '',
  add column if not exists tds_raw_water numeric(8,2),
  add column if not exists tds_rejection numeric(8,2),
  add column if not exists tds_permeate numeric(8,2),
  add column if not exists pump_pressure_before numeric(8,2),
  add column if not exists pump_pressure_after numeric(8,2),
  add column if not exists flow_rate_before numeric(8,2),
  add column if not exists flow_rate_after numeric(8,2),
  add column if not exists spun_cleaned boolean not null default false,
  add column if not exists spun_replaced boolean not null default false,
  add column if not exists tank_cleaned boolean not null default false,
  add column if not exists as_balls_added integer not null default 0,
  add column if not exists permeate_quality text,
  add column if not exists problems_faced text not null default '',
  add column if not exists cash_collected numeric(12,2) not null default 0,
  add column if not exists tech_sign_name text,
  add column if not exists completion_report jsonb not null default '{}';

insert into public.jobs (
  customer_name, customer_location, assigned_to_name, service_type, status,
  working_hours_allowed, notes, created_by, created_at, start_time, end_time,
  total_duration_minutes, services_done, components_installed, spares_used,
  tds_raw_water, tds_permeate, spun_cleaned, tank_cleaned, cash_collected,
  tech_sign_name, completion_report
)
select
  'Demo Report Customer', 'Demo Area — sample only', 'Sample Technician',
  'General Service', 'completed', 2, 'Sample data: job report demo', 'Sample data',
  now() - interval '30 minutes', now() - interval '2 hours', now() - interval '1 hour',
  60, array['General Service', 'Membrane check'],
  '{"membrane": true, "sediment": true}'::jsonb, 'Sediment Filter (sample)',
  420, 35, true, true, 500, 'Sample Technician',
  '{"extra_notes":"Demo report for screen preview; not a real customer.","services_done":["General Service","Membrane check"]}'::jsonb
where not exists (
  select 1 from public.jobs
  where notes = 'Sample data: job report demo'
);

insert into public.jobs (
  customer_name, customer_location, assigned_to_name, service_type, status,
  working_hours_allowed, notes, created_by, created_at, start_time, end_time,
  total_duration_minutes, services_done, problems_faced, cash_collected,
  tech_sign_name, completion_report
)
select
  'Demo History Customer', 'Demo Area — sample only', 'Sample Technician',
  'Installation', 'completed', 2, 'Sample data: completed job history', 'Sample data',
  now() - interval '15 days', now() - interval '15 days' + interval '1 hour',
  now() - interval '15 days' + interval '2 hours', 60,
  array['Installation', 'Water quality test'], 'Demo note only', 0,
  'Sample Technician',
  '{"extra_notes":"Demo history row for screen preview; not a real customer."}'::jsonb
where not exists (
  select 1 from public.jobs
  where notes = 'Sample data: completed job history'
);

insert into public.job_time_log (job_id, event, event_time, by_name, by_role, notes)
select jobs.id, 'job_completed', jobs.end_time, 'Sample Technician', 'technician', jobs.notes
from public.jobs
where jobs.notes in ('Sample data: job report demo', 'Sample data: completed job history')
  and not exists (
    select 1 from public.job_time_log
    where job_time_log.job_id = jobs.id
      and job_time_log.event = 'job_completed'
  );
