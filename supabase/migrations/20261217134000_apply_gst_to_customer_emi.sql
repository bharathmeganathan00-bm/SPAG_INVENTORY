alter table public.sales
  add column if not exists gst_rate numeric(5,2),
  add column if not exists gst_amount numeric(12,2) not null default 0,
  add column if not exists gst_taxable_amount numeric(12,2);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_gst_rate_check'
  ) then
    alter table public.sales
      add constraint sales_gst_rate_check
      check (gst_rate is null or (gst_rate > 0 and gst_rate <= 100 and gst_rate <> 'NaN'::numeric));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_gst_amount_check'
  ) then
    alter table public.sales
      add constraint sales_gst_amount_check
      check (gst_amount >= 0 and gst_amount <> 'NaN'::numeric);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_gst_taxable_amount_check'
  ) then
    alter table public.sales
      add constraint sales_gst_taxable_amount_check
      check (gst_taxable_amount is null or (gst_taxable_amount >= 0 and gst_taxable_amount <> 'NaN'::numeric));
  end if;
end;
$$;

create or replace function public.apply_customer_sale_gst(p_sale_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_sale public.sales%rowtype;
  v_schedule public.customer_sale_payment_schedules%rowtype;
  v_taxable_amount numeric(12,2);
  v_gst_amount numeric(12,2);
  v_new_total numeric(12,2);
  v_paid_amount numeric(12,2);
  v_outstanding numeric(12,2);
  v_installment_share numeric(12,2);
  v_installment_amount numeric(12,2);
  v_open_count integer;
  v_index integer := 0;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role is null or v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to apply GST to sales' using errcode = '42501';
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Sale was not found' using errcode = 'P0002'; end if;
  if v_sale.status <> 'completed' or v_sale.payment_plan <> 'emi' then
    raise exception 'GST can only be added to a completed EMI sale' using errcode = '22023';
  end if;
  if v_sale.gst_rate is not null then
    if v_sale.gst_rate <> 18 then
      raise exception 'A different GST rate is already saved on this sale' using errcode = '22023';
    end if;
    return v_sale.id;
  end if;

  v_taxable_amount := v_sale.total_amount;
  v_gst_amount := round(v_taxable_amount * 18 / 100, 2);
  if v_gst_amount <= 0 then
    raise exception 'GST amount must be greater than zero' using errcode = '22023';
  end if;
  v_new_total := v_taxable_amount + v_gst_amount;

  select coalesce(sum(paid_amount), 0)
  into v_paid_amount
  from public.customer_sale_payment_schedules
  where sale_id = v_sale.id and tenant_id = v_tenant_id and payment_status <> 'cancelled';
  v_outstanding := v_new_total - v_paid_amount;

  select count(*) into v_open_count
  from public.customer_sale_payment_schedules
  where sale_id = v_sale.id and tenant_id = v_tenant_id
    and payment_status in ('pending', 'partial');

  if v_open_count = 0 then
    select * into v_schedule
    from public.customer_sale_payment_schedules
    where sale_id = v_sale.id and tenant_id = v_tenant_id
      and installment_number > 0 and payment_status = 'paid'
    order by installment_number desc
    limit 1
    for update;
    if not found then
      raise exception 'No EMI installment is available for the GST adjustment' using errcode = '22023';
    end if;

    update public.customer_sale_payment_schedules
    set amount = paid_amount + v_outstanding,
        payment_status = case when paid_amount > 0 then 'partial' else 'pending' end,
        due_date = greatest(due_date, (current_date + interval '1 month')::date)
    where id = v_schedule.id and tenant_id = v_tenant_id;
  else
    v_installment_share := round(v_outstanding / v_open_count, 2);
    if v_installment_share <= 0
      or v_outstanding - (v_installment_share * (v_open_count - 1)) <= 0 then
      raise exception 'GST balance is too small to distribute across the remaining installments' using errcode = '22023';
    end if;

    for v_schedule in
      select * from public.customer_sale_payment_schedules
      where sale_id = v_sale.id and tenant_id = v_tenant_id
        and payment_status in ('pending', 'partial')
      order by due_date, installment_number
      for update
    loop
      v_index := v_index + 1;
      v_installment_amount := case
        when v_index = v_open_count
          then v_outstanding - (v_installment_share * (v_open_count - 1))
        else v_installment_share
      end;
      update public.customer_sale_payment_schedules
      set amount = paid_amount + v_installment_amount,
          payment_status = case when paid_amount > 0 then 'partial' else 'pending' end
      where id = v_schedule.id and tenant_id = v_tenant_id;
    end loop;
  end if;

  update public.sales
  set total_amount = v_new_total,
      gst_rate = 18,
      gst_amount = v_gst_amount,
      gst_taxable_amount = v_taxable_amount,
      payment_status = case
        when v_paid_amount >= v_new_total then 'paid'
        when v_paid_amount > 0 then 'partial'
        else 'pending'
      end
  where id = v_sale.id and tenant_id = v_tenant_id;

  return v_sale.id;
end;
$$;

revoke all on function public.apply_customer_sale_gst(uuid) from public, anon, authenticated;
grant execute on function public.apply_customer_sale_gst(uuid) to authenticated;
