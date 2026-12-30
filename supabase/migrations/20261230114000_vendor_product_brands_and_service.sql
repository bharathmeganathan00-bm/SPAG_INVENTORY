alter table public.vendor_products
  add column if not exists brand text not null default '',
  alter column service_required set default true;

-- The existing product trigger schedules reminders for completed sales.
update public.vendor_products
set service_required = true
where service_required is false;

grant update (brand) on public.vendor_products to authenticated;

create or replace function public.create_vendor_catalog_product(
  p_vendor_id uuid,
  p_name text,
  p_category text,
  p_brand text,
  p_purchase_price numeric,
  p_min_selling_price numeric,
  p_max_selling_price numeric,
  p_image_url text,
  p_description text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_product_id uuid;
begin
  if v_tenant_id is null or public.is_manager_or_admin() is not true then
    raise exception 'You are not authorized to create vendor products' using errcode = '42501';
  end if;

  -- Opening stock is recorded separately through the purchase form.
  v_product_id := public.create_vendor_product_with_purchase(
    p_vendor_id => p_vendor_id,
    p_name => p_name,
    p_category => p_category,
    p_purchase_price => p_purchase_price,
    p_selling_price => p_min_selling_price,
    p_min_selling_price => p_min_selling_price,
    p_max_selling_price => p_max_selling_price,
    p_initial_stock => 0,
    p_image_url => p_image_url,
    p_description => p_description,
    p_payment_plan => 'full_paid',
    p_paid_amount => 0,
    p_payment_method => 'cash',
    p_installment_count => 1,
    p_first_due_date => current_date,
    p_cheque_number => null,
    p_bank_name => null,
    p_cheque_date => null,
    p_note => ''
  );

  update public.vendor_products
  set brand = coalesce(btrim(p_brand), '')
  where id = v_product_id and tenant_id = v_tenant_id;

  return v_product_id;
end;
$$;

revoke all on function public.create_vendor_catalog_product(uuid, text, text, text, numeric, numeric, numeric, text, text)
  from public, anon, authenticated;
grant execute on function public.create_vendor_catalog_product(uuid, text, text, text, numeric, numeric, numeric, text, text)
  to authenticated;

notify pgrst, 'reload schema';
