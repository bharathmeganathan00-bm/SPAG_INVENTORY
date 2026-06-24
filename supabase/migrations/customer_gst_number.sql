-- ============================================================
-- Optional GST number for a customer (shown in the bill's "Bill To").
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
alter table public.customers add column if not exists gst_number text;

notify pgrst, 'reload schema';

select 'customers.gst_number ready ✓' as status;
