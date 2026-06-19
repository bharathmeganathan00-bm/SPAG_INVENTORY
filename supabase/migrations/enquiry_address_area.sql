-- ============================================================
-- Optional Address + Area on enquiries.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
alter table public.call_enquiries add column if not exists customer_area    text;
alter table public.call_enquiries add column if not exists customer_address text;

notify pgrst, 'reload schema';

select 'call_enquiries address/area columns ready ✓' as status;
