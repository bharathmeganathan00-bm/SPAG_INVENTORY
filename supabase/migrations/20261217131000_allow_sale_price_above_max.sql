create or replace function public.validate_vendor_sale_price_bounds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_min_selling_price numeric(12,2);
begin
  if new.vendor_id is null then
    return new;
  end if;

  select min_selling_price
  into v_min_selling_price
  from public.vendor_products
  where id = new.product_id and tenant_id = new.tenant_id;

  if not found then
    raise exception 'Vendor product was not found for this sale' using errcode = '22023';
  end if;

  if new.selling_price < v_min_selling_price then
    raise exception 'Sale price must be at least %', v_min_selling_price using errcode = '22023';
  end if;

  return new;
end;
$$;
