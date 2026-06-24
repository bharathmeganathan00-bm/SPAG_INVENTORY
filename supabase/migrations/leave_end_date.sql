-- ============================================================
-- Multi-day leave range — end date for leave requests.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
alter table public.leave_requests add column if not exists leave_end_date date;

notify pgrst, 'reload schema';

select 'leave_requests.leave_end_date ready ✓' as status;
