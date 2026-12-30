-- Adds four labeled Warranty examples to SPAGGLOBAL INVENTORY.
-- Run manually. Existing demo records are left at their current progress.
begin;

do $seed$
declare
  v_tenant_id constant uuid := '29f56a2d-b4c8-4f21-b96b-fa977372cfaf';
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_amc_start date := (v_today - interval '7 months')::date;
  v_example record;
  v_customer_id uuid;
  v_purifier_id uuid;
  v_plan_id uuid;
  v_customer_number text;
  v_inserted integer;
begin
  if not exists (select 1 from public.tenants where id = v_tenant_id and status = 'active') then
    raise exception 'The SPAGGLOBAL INVENTORY demo workspace is unavailable';
  end if;

  for v_example in
    select * from (values
      (1, 'Third Service Due', v_today - 275, 2, null::text, null::date),
      (2, 'Plan Choice', v_today - 277, 3, null, null),
      (3, 'Active AMC', v_amc_start - 270, 3, 'amc', v_amc_start),
      (4, 'Normal Service', v_today - 285, 3, 'normal', v_today - 12)
    ) as examples(number, label, installed_on, completed, plan_type, decided_on)
  loop
    v_customer_id := ('6e764142-250e-4a33-983b-00000000000' || v_example.number)::uuid;
    v_purifier_id := ('6e764142-250e-4a33-983c-00000000000' || v_example.number)::uuid;
    v_customer_number := 'WD-' || lpad(v_example.number::text, 3, '0');

    insert into public.customers
      (id, tenant_id, name, mobile, customer_id, area, business_type, status, since)
    values (v_customer_id, v_tenant_id, 'Warranty Demo - ' || v_example.label,
            '000000000' || v_example.number, v_customer_number, 'Demo data', 'b2c', 'completed',
            v_example.installed_on)
    on conflict (id) do nothing;

    get diagnostics v_inserted = row_count;
    if v_inserted = 0 then
      if not exists (
        select 1 from public.customers
        where id = v_customer_id and tenant_id = v_tenant_id and customer_id = v_customer_number
      ) then
        raise exception 'Demo customer ID % is already in use', v_customer_id;
      end if;
      continue;
    end if;

    insert into public.purifiers
      (id, tenant_id, customer_id, model, serial_no, installed_date, last_service_date,
       total_services, interval_days, done_count, status)
    values (v_purifier_id, v_tenant_id, v_customer_id, 'Demo RO Purifier', 'DEMO-RO-' || v_customer_number,
            v_example.installed_on, v_example.installed_on + 90 * v_example.completed,
            3, 90, v_example.completed, 'active');

    insert into public.warranty_installed_service_history
      (tenant_id, purifier_id, visit_number, service_date, notes)
    select v_tenant_id, v_purifier_id, number, v_example.installed_on + 90 * number,
           'Sample completed warranty visit'
    from generate_series(1, v_example.completed) as visits(number);

    if v_example.plan_type is null then
      continue;
    end if;

    insert into public.warranty_service_plans (tenant_id, purifier_id, plan_type, decided_on)
    values (v_tenant_id, v_purifier_id, v_example.plan_type, v_example.decided_on)
    returning id into v_plan_id;

    if v_example.plan_type = 'amc' then
      insert into public.warranty_amc_visits
        (tenant_id, plan_id, visit_number, due_date, completed_on, notes)
      select v_tenant_id, v_plan_id, number, due_on,
             case when number = 1 then due_on end,
             case when number = 1 then 'Sample completed AMC visit' else '' end
      from (
        select number, (v_example.decided_on + number * interval '3 months')::date as due_on
        from generate_series(1, 4) as visits(number)
      ) dates;
    else
      insert into public.warranty_complaints (tenant_id, plan_id, notes)
      values (v_tenant_id, v_plan_id, 'Sample complaint: Customer reported low water flow and requested a service check.');
    end if;
  end loop;
end;
$seed$;

commit;
