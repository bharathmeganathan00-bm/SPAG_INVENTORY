-- ============================================================
-- EMI HISTORY — one row per payment collected.
-- Columns map 1:1 to the EMI History table in the app.
-- Run once in Supabase → SQL Editor. Safe to re-run.
-- ============================================================
create table if not exists public.emi_history (
  id                 uuid primary key default gen_random_uuid(),
  paid_at            timestamptz   not null default now(),   -- Date & Time
  customer_id        uuid,                                    -- optional link to customers.id
  customer_name      text          not null,                 -- Customer Name
  customer_mobile    text          default '',               -- Mobile
  due_number         int,                                    -- Due #  (null = custom / ad-hoc payment)
  amount             numeric(12,2) not null,                 -- Amount
  mode               text          not null default 'CASH',  -- Mode (CASH / UPI / CARD / BANK / CHEQUE / ONLINE)
  collected_by_id    uuid,
  collected_by_name  text,                                   -- Collected By
  collected_by_role  text,                                   -- Role
  created_at         timestamptz   not null default now()
);

-- App uses the public/anon key — turn RLS off and grant access (same as the rest of the app)
alter table public.emi_history disable row level security;
grant all on public.emi_history to anon, authenticated, service_role;

-- Indexes for the history list + customer search
create index if not exists idx_emi_history_paid_at  on public.emi_history(paid_at desc);
create index if not exists idx_emi_history_customer on public.emi_history(customer_id);
create index if not exists idx_emi_history_mobile   on public.emi_history(customer_mobile);
create index if not exists idx_emi_history_name     on public.emi_history(customer_name);

-- Make the new table visible to the API immediately
notify pgrst, 'reload schema';

select 'emi_history ready ✓' as status;
