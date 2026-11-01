-- DESTRUCTIVE: deletes existing application tables and their data from public.
-- Run only after confirming the Supabase project URL is the intended project.
-- Supabase Auth users and Storage files are deliberately preserved.
-- Then run h2o_water_purifier.sql once to create the H2O schema and demo data.

begin;

drop trigger if exists on_auth_user_created_app_profile on auth.users;
drop function if exists public.create_app_user_profile();

drop policy if exists "Team can upload H2O product images" on storage.objects;
drop policy if exists "Team can update H2O product images" on storage.objects;
drop policy if exists "Team can delete H2O product images" on storage.objects;

drop table if exists
  public.entrepreneur_kpi_scores,
  public.entrepreneur_kpi_criteria,
  public.kpi_company_scores,
  public.kpi_staff_scores,
  public.extra_hours_requests,
  public.job_time_log,
  public.job_pauses,
  public.bag_stock_log,
  public.bag_stock,
  public.online_orders,
  public.service_calls,
  public.call_enquiries,
  public.purifier_models,
  public.purifiers,
  public.customer_purchases,
  public.service_components,
  public.customers,
  public.jobs,
  public.zone_technicians,
  public.zones,
  public.products,
  public.stock_movements,
  public.stock,
  public.update_log,
  public.app_settings,
  public.app_users,
  public.branches,
  public.attendance,
  public.attendance_log,
  public.checkout_logs,
  public.technician_attendance_tracking,
  public.qr_scan_history,
  public.leave_requests,
  public.emi_history,
  public.emi_plans,
  public.emi_payments,
  public.todos
cascade;

commit;
