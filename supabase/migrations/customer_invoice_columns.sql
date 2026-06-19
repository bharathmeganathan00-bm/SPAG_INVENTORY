-- ============================================================
-- Customer Bill / Invoice support
-- Each customer keeps ONE permanent invoice number + date, assigned the
-- first time their bill is downloaded and reused on every re-download
-- (so the bill id is never re-generated).
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
alter table public.customers add column if not exists invoice_no   text;
alter table public.customers add column if not exists invoice_date date;

notify pgrst, 'reload schema';

select 'customers invoice columns ready ✓' as status;
