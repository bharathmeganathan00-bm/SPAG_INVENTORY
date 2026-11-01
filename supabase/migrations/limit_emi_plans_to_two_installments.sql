-- Limit persisted EMI plans to the two-installment schedule used by the app.
alter table public.emi_plans
  alter column installments set default 2;

update public.emi_plans
set installments = 2,
    updated_at = now()
where installments > 2;
