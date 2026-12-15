-- Allow staff to enter any non-negative selling price on the Sales page.
-- Minimum and maximum product prices remain informational product fields.

create or replace function public.complete_vendor_sale(
  p_customer_name text,
  p_customer_mobile text,
  p_product_id uuid,
  p_quantity integer,
  p_selling_price numeric,
  p_business_type text default 'b2c'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_product public.vendor_products%rowtype;
  v_customer_id uuid;
  v_sale_id uuid;
  v_customer_name text := nullif(btrim(p_customer_name), '');
  v_customer_mobile text := nullif(btrim(p_customer_mobile), '');
  v_total numeric(12,2);
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to complete sales' using errcode = '42501';
  end if;
  if v_customer_name is null or v_customer_mobile is null
    or p_quantity is null or p_quantity < 1
    or p_selling_price is null or p_selling_price < 0
    or p_selling_price = 'NaN'::numeric
    or p_business_type not in ('b2c', 'b2b') then
    raise exception 'Customer, product, quantity, or price details are invalid' using errcode = '22023';
  end if;

  select * into v_product from public.vendor_products
  where id = p_product_id and tenant_id = v_tenant_id and is_active
  for update;
  if not found then raise exception 'Vendor product was not found or is inactive' using errcode = 'P0002'; end if;
  if v_product.stock_quantity < p_quantity then
    raise exception 'Insufficient stock: % available', v_product.stock_quantity using errcode = '22023';
  end if;

  select id into v_customer_id from public.customers
  where tenant_id = v_tenant_id and business_type = p_business_type and mobile = v_customer_mobile
  order by created_at asc limit 1;
  if v_customer_id is null then
    insert into public.customers (tenant_id, name, mobile, business_type, branch, source, type)
    values (v_tenant_id, v_customer_name, v_customer_mobile, p_business_type, 'branch_1', 'offline', 'sale')
    returning id into v_customer_id;
  end if;

  update public.vendor_products
  set stock_quantity = stock_quantity - p_quantity, updated_at = clock_timestamp()
  where id = v_product.id and tenant_id = v_tenant_id;

  v_total := p_selling_price * p_quantity;
  insert into public.sales
    (tenant_id, customer_id, customer_name, customer_mobile, business_type, total_amount, created_by)
  values
    (v_tenant_id, v_customer_id, v_customer_name, v_customer_mobile, p_business_type, v_total, v_user_id)
  returning id into v_sale_id;

  insert into public.sale_items
    (tenant_id, sale_id, product_id, vendor_id, product_name, vendor_name,
     quantity, purchase_price, selling_price, total_amount)
  values
    (v_tenant_id, v_sale_id, v_product.id, v_product.vendor_id, v_product.name,
     (select name from public.vendors where id = v_product.vendor_id and tenant_id = v_tenant_id),
     p_quantity, v_product.purchase_price, p_selling_price, v_total);

  insert into public.vendor_stock_movements
    (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
     stock_before, stock_after, unit_purchase_price, related_sale_id, note, created_by)
  values
    (v_tenant_id, v_product.id, v_product.vendor_id, v_product.name, 'sale',
     -p_quantity, v_product.stock_quantity, v_product.stock_quantity - p_quantity,
     v_product.purchase_price, v_sale_id, 'Sale completed', v_user_id);
  return v_sale_id;
end;
$$;
