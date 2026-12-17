create or replace function public.validate_vendor_sale_price_bounds()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_min_selling_price numeric(12,2);
  v_max_selling_price numeric(12,2);
begin
  if new.vendor_id is null then
    return new;
  end if;

  select min_selling_price, max_selling_price
  into v_min_selling_price, v_max_selling_price
  from public.vendor_products
  where id = new.product_id and tenant_id = new.tenant_id;

  if not found then
    raise exception 'Vendor product was not found for this sale' using errcode = '22023';
  end if;

  if new.selling_price < v_min_selling_price or new.selling_price > v_max_selling_price then
    raise exception 'Sale price must be between % and %', v_min_selling_price, v_max_selling_price using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_vendor_sale_price_bounds() from public, anon, authenticated;

drop trigger if exists sale_items_validate_vendor_price_bounds on public.sale_items;
create trigger sale_items_validate_vendor_price_bounds
  before insert or update of product_id, selling_price on public.sale_items
  for each row execute function public.validate_vendor_sale_price_bounds();
