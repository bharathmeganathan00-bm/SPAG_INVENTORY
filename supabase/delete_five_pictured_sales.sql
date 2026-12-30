-- Run once in the linked project's Supabase SQL Editor.
-- Permanently deletes the five listed sales and their linked payment and service records.

begin;

do $delete_sales$
declare
  v_tenant_id constant uuid := '29f56a2d-b4c8-4f21-b96b-fa977372cfaf';
  v_sale_ids constant uuid[] := array[
    '4b012336-a37f-4b3a-b41f-ceceddfc3236',
    'c8aec0d8-2ca6-460b-9676-97903c829604',
    '954cfd5e-4c54-4d6d-9b23-a2c6834ff6dc',
    '9ef595aa-77e5-4a71-921c-9e3dc18c8aa8',
    '9e7fcad7-2f46-491d-bf37-fc4f5c2a481c'
  ]::uuid[];
  v_count integer;
begin
  perform id
  from public.sales
  where tenant_id = v_tenant_id and id = any(v_sale_ids)
  order by id
  for update;

  get diagnostics v_count = row_count;
  if v_count <> cardinality(v_sale_ids) then
    raise exception 'Expected five sales in the selected workspace, found %', v_count;
  end if;

  -- Cancelled sales already had their stock returned.
  with stock_to_return as (
    select item.product_id, sum(item.quantity)::integer as quantity
    from public.sale_items item
    join public.sales sale
      on sale.id = item.sale_id and sale.tenant_id = item.tenant_id
    where sale.tenant_id = v_tenant_id
      and sale.id = any(v_sale_ids)
      and sale.status = 'completed'
    group by item.product_id
  ), restored as (
    update public.vendor_products product
    set stock_quantity = product.stock_quantity + returned.quantity,
        updated_at = clock_timestamp()
    from stock_to_return returned
    where product.id = returned.product_id and product.tenant_id = v_tenant_id
    returning product.id, product.vendor_id, product.name, product.purchase_price,
              product.stock_quantity, returned.quantity
  )
  insert into public.vendor_stock_movements (
    tenant_id, product_id, vendor_id, product_name, movement_type,
    quantity_change, stock_before, stock_after, unit_purchase_price, note
  )
  select v_tenant_id, id, vendor_id, name, 'cancellation',
         quantity, stock_quantity - quantity, stock_quantity, purchase_price,
         'Stock restored after deleting selected sales'
  from restored;

  delete from public.sale_purifier_service_history history
  using public.sale_purifier_service_schedules schedule
  where history.tenant_id = schedule.tenant_id
    and history.schedule_id = schedule.id
    and schedule.tenant_id = v_tenant_id
    and schedule.sale_id = any(v_sale_ids);

  delete from public.sale_purifier_service_schedules
  where tenant_id = v_tenant_id and sale_id = any(v_sale_ids);

  -- Refunds reference the original payments.
  delete from public.customer_sale_payment_transactions
  where tenant_id = v_tenant_id
    and sale_id = any(v_sale_ids)
    and transaction_type = 'refund';

  delete from public.customer_sale_payment_transactions
  where tenant_id = v_tenant_id and sale_id = any(v_sale_ids);

  delete from public.customer_sale_payment_schedules
  where tenant_id = v_tenant_id and sale_id = any(v_sale_ids);

  delete from public.sales
  where tenant_id = v_tenant_id and id = any(v_sale_ids);

  get diagnostics v_count = row_count;
  if v_count <> cardinality(v_sale_ids) then
    raise exception 'Expected to delete five sales, deleted %', v_count;
  end if;
end;
$delete_sales$;

commit;

select count(*) as remaining_target_sales
from public.sales
where tenant_id = '29f56a2d-b4c8-4f21-b96b-fa977372cfaf'
  and id in (
    '4b012336-a37f-4b3a-b41f-ceceddfc3236',
    'c8aec0d8-2ca6-460b-9676-97903c829604',
    '954cfd5e-4c54-4d6d-9b23-a2c6834ff6dc',
    '9ef595aa-77e5-4a71-921c-9e3dc18c8aa8',
    '9e7fcad7-2f46-491d-bf37-fc4f5c2a481c'
  );
