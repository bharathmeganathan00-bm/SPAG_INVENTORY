-- ============================================================
-- EMI MODULE — complete schema for the EMI page (plans + history)
-- Run once in the Supabase SQL Editor. Safe to re-run.
-- ============================================================

-- 1) EMI PLAN — one installment agreement per customer purchase
create table if not exists public.emi_plans (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid references public.customers(id) on delete cascade,
  customer_name   text,
  customer_mobile text,
  service_call_id uuid,                                  -- optional link to the originating sale
  total_amount    numeric(12,2) not null default 0,      -- full purchase value
  initial_amount  numeric(12,2) not null default 0,      -- down payment at purchase
  installments    int           not null default 2,      -- number of EMIs the balance is split into
  status          text          not null default 'active'
                    check (status in ('active','completed','cancelled')),
  notes           text          default '',
  created_by      text,
  created_at      timestamptz   not null default now(),
  updated_at      timestamptz   not null default now()
);

-- 2) EMI PAYMENTS — every collection (this IS the EMI history)
create table if not exists public.emi_payments (
  id                uuid primary key default gen_random_uuid(),
  plan_id           uuid references public.emi_plans(id) on delete cascade,
  customer_id       uuid references public.customers(id) on delete set null,
  customer_name     text,
  customer_mobile   text,
  due_number        int,                                 -- 1/2/3… ; null = ad-hoc payment
  amount            numeric(12,2) not null,
  mode              text          not null default 'CASH'
                    check (mode in ('CASH','UPI','CARD','BANK','CHEQUE')),
  note              text          default '',
  collected_by_id   uuid,
  collected_by_name text,
  collected_by_role text,
  paid_at           timestamptz   not null default now(),  -- date & time of the payment
  created_at        timestamptz   not null default now()
);

-- 3) Indexes
create index if not exists idx_emi_plans_customer   on public.emi_plans(customer_id);
create index if not exists idx_emi_plans_status     on public.emi_plans(status);
create index if not exists idx_emi_payments_plan    on public.emi_payments(plan_id);
create index if not exists idx_emi_payments_cust    on public.emi_payments(customer_id);
create index if not exists idx_emi_payments_paid_at on public.emi_payments(paid_at desc);

-- 4) Keep emi_plans.updated_at fresh
create or replace function public.touch_emi_plan_updated_at()
returns trigger as $$ begin new.updated_at = now(); return new; end; $$ language plpgsql;
drop trigger if exists trg_emi_plan_touch on public.emi_plans;
create trigger trg_emi_plan_touch before update on public.emi_plans
for each row execute function public.touch_emi_plan_updated_at();

-- 5) Convenience view — each plan with total paid + remaining balance
create or replace view public.v_emi_status as
select
  p.*,
  coalesce(pay.total_paid, 0) as total_paid,
  greatest(0, p.total_amount - p.initial_amount - coalesce(pay.total_paid, 0)) as remaining,
  case when (p.total_amount - p.initial_amount - coalesce(pay.total_paid, 0)) <= 0
       then 'completed' else 'active' end as computed_status
from public.emi_plans p
left join (
  select plan_id, sum(amount) as total_paid
  from public.emi_payments
  group by plan_id
) pay on pay.plan_id = p.id;

-- 6) Access — the app uses the public/anon key, so match the rest of the app (RLS off)
alter table public.emi_plans    disable row level security;
alter table public.emi_payments disable row level security;
grant all on public.emi_plans       to anon, authenticated, service_role;
grant all on public.emi_payments    to anon, authenticated, service_role;
grant select on public.v_emi_status to anon, authenticated, service_role;

select 'EMI schema ready ✓' as status;

-- ============================================================
-- OPTIONAL backfill — create an EMI plan for each current B2C customer
-- that has a purchase amount, so the page isn't empty after wiring.
-- (Run only if you want existing customers seeded as plans.)
-- ============================================================
-- insert into public.emi_plans (customer_id, customer_name, customer_mobile, total_amount, initial_amount, status)
-- select c.id, c.name, c.mobile, coalesce(c.total_amount,0), coalesce(c.initial_amount,0), 'active'
-- from public.customers c
-- where c.business_type = 'b2c'
--   and coalesce(c.total_amount,0) > 0
--   and not exists (select 1 from public.emi_plans p where p.customer_id = c.id);
