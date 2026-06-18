-- ============================================================
-- Allow inquiry_type = 'spare' on enquiries (adds to the existing CHECK)
-- Run once in Supabase → SQL Editor.
-- ============================================================
alter table public.call_enquiries drop constraint if exists call_enquiries_inquiry_type_check;
alter table public.call_enquiries add constraint call_enquiries_inquiry_type_check
  check (inquiry_type in ('new_installation','spare','service_call','service','new_connection'));

select 'inquiry_type now allows spare ✓' as status;
