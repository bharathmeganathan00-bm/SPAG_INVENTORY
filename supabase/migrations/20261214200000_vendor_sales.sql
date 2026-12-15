-- Add tenant-scoped vendor purchasing and sales without changing legacy stock,
-- customer, or service records. Safe to run once on an existing installation.

create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  name text not null,
  contact_number text not null default '',
  address text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create table if not exists public.vendor_products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  vendor_id uuid not null,
  name text not null,
  category text not null default 'General',
  purchase_price numeric(12,2) not null default 0 check (purchase_price >= 0 and purchase_price <> 'NaN'::numeric),
  selling_price numeric(12,2) not null default 0 check (selling_price >= 0 and selling_price <> 'NaN'::numeric),
  min_selling_price numeric(12,2) not null default 0 check (min_selling_price >= 0 and min_selling_price <> 'NaN'::numeric),
  max_selling_price numeric(12,2) not null default 0 check (max_selling_price >= min_selling_price and max_selling_price <> 'NaN'::numeric),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  image_url text,
  description text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (selling_price >= min_selling_price and selling_price <= max_selling_price),
  constraint vendor_products_vendor_tenant_fkey
    foreign key (tenant_id, vendor_id) references public.vendors(tenant_id, id)
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  customer_mobile text not null,
  business_type text not null check (business_type in ('b2c', 'b2b')),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  status text not null default 'completed' check (status in ('completed', 'cancelled')),
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.app_users(id) on delete set null,
  unique (tenant_id, id)
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  sale_id uuid not null,
  product_id uuid not null,
  vendor_id uuid not null,
  product_name text not null,
  vendor_name text not null,
  quantity integer not null check (quantity > 0),
  purchase_price numeric(12,2) not null check (purchase_price >= 0),
  selling_price numeric(12,2) not null check (selling_price >= 0),
  total_amount numeric(12,2) not null check (total_amount >= 0),
  created_at timestamptz not null default now(),
  constraint sale_items_sale_tenant_fkey
    foreign key (tenant_id, sale_id) references public.sales(tenant_id, id) on delete cascade,
  constraint sale_items_product_tenant_fkey
    foreign key (tenant_id, product_id) references public.vendor_products(tenant_id, id) on delete restrict,
  constraint sale_items_vendor_tenant_fkey
    foreign key (tenant_id, vendor_id) references public.vendors(tenant_id, id)
);

create table if not exists public.vendor_stock_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants(id),
  product_id uuid references public.vendor_products(id) on delete set null,
  vendor_id uuid references public.vendors(id) on delete set null,
  product_name text not null,
  movement_type text not null check (movement_type in ('purchase', 'sale', 'cancellation')),
  quantity_change integer not null,
  stock_before integer not null check (stock_before >= 0),
  stock_after integer not null check (stock_after >= 0),
  unit_purchase_price numeric(12,2) not null default 0 check (unit_purchase_price >= 0 and unit_purchase_price <> 'NaN'::numeric),
  related_sale_id uuid references public.sales(id) on delete set null,
  note text not null default '',
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists vendors_tenant_name_idx on public.vendors (tenant_id, name);
create index if not exists vendor_products_tenant_name_idx on public.vendor_products (tenant_id, name);
create index if not exists vendor_products_tenant_vendor_idx on public.vendor_products (tenant_id, vendor_id);
create index if not exists sales_tenant_created_idx on public.sales (tenant_id, created_at desc);
create index if not exists sales_tenant_customer_idx on public.sales (tenant_id, customer_id);
create index if not exists sale_items_tenant_sale_idx on public.sale_items (tenant_id, sale_id);
create index if not exists sale_items_tenant_product_idx on public.sale_items (tenant_id, product_id);
create index if not exists vendor_stock_movements_product_idx on public.vendor_stock_movements (tenant_id, product_id, created_at desc);

alter table public.vendors enable row level security;
alter table public.vendor_products enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.vendor_stock_movements enable row level security;

revoke all on public.vendors, public.vendor_products from authenticated;
grant select, insert, update, delete on public.vendors to authenticated;
grant select, delete on public.vendor_products to authenticated;
grant update (vendor_id, name, category, purchase_price, selling_price, min_selling_price,
  max_selling_price, image_url, description, is_active, updated_at)
  on public.vendor_products to authenticated;
grant select on public.sales, public.sale_items, public.vendor_stock_movements to authenticated;

drop policy if exists vendors_manager_access on public.vendors;
create policy vendors_manager_access on public.vendors for all to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id())
  with check (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

drop policy if exists vendor_products_manager_access on public.vendor_products;
create policy vendor_products_manager_access on public.vendor_products for all to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id())
  with check (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

drop policy if exists sales_manager_read on public.sales;
create policy sales_manager_read on public.sales for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

drop policy if exists sale_items_manager_read on public.sale_items;
create policy sale_items_manager_read on public.sale_items for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

drop policy if exists vendor_stock_movements_manager_read on public.vendor_stock_movements;
create policy vendor_stock_movements_manager_read on public.vendor_stock_movements for select to authenticated
  using (public.is_manager_or_admin() and tenant_id = public.current_tenant_id());

create or replace function public.create_vendor_product(
  p_vendor_id uuid,
  p_name text,
  p_category text,
  p_purchase_price numeric,
  p_selling_price numeric,
  p_min_selling_price numeric,
  p_max_selling_price numeric,
  p_initial_stock integer default 0,
  p_image_url text default null,
  p_description text default ''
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
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to create vendor products' using errcode = '42501';
  end if;
  if nullif(btrim(p_name), '') is null or p_initial_stock < 0
    or p_purchase_price < 0 or p_selling_price < 0 or p_min_selling_price < 0
    or p_max_selling_price < p_min_selling_price
    or p_selling_price < p_min_selling_price or p_selling_price > p_max_selling_price then
    raise exception 'Product details or selling price range are invalid' using errcode = '22023';
  end if;

  insert into public.vendor_products
    (tenant_id, vendor_id, name, category, purchase_price, selling_price,
     min_selling_price, max_selling_price, stock_quantity, image_url, description)
  values
    (v_tenant_id, p_vendor_id, btrim(p_name), coalesce(nullif(btrim(p_category), ''), 'General'),
     p_purchase_price, p_selling_price, p_min_selling_price, p_max_selling_price,
     p_initial_stock, p_image_url, coalesce(p_description, ''))
  returning * into v_product;

  if p_initial_stock > 0 then
    insert into public.vendor_stock_movements
      (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
       stock_before, stock_after, unit_purchase_price, note, created_by)
    values
      (v_tenant_id, v_product.id, v_product.vendor_id, v_product.name, 'purchase',
       p_initial_stock, 0, p_initial_stock, v_product.purchase_price, 'Initial stock', v_user_id);
  end if;
  return v_product.id;
end;
$$;

create or replace function public.receive_vendor_stock(
  p_product_id uuid,
  p_quantity integer,
  p_unit_purchase_price numeric,
  p_note text default ''
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_product public.vendor_products%rowtype;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to receive vendor stock' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 1 or p_unit_purchase_price is null or p_unit_purchase_price < 0 then
    raise exception 'Quantity and purchase price must be valid' using errcode = '22023';
  end if;

  select * into v_product from public.vendor_products
  where id = p_product_id and tenant_id = v_tenant_id and is_active
  for update;
  if not found then raise exception 'Vendor product was not found or is inactive' using errcode = 'P0002'; end if;

  update public.vendor_products
  set stock_quantity = stock_quantity + p_quantity,
      purchase_price = p_unit_purchase_price,
      updated_at = clock_timestamp()
  where id = v_product.id and tenant_id = v_tenant_id
  returning * into v_product;

  insert into public.vendor_stock_movements
    (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
     stock_before, stock_after, unit_purchase_price, note, created_by)
  values
    (v_tenant_id, v_product.id, v_product.vendor_id, v_product.name, 'purchase',
     p_quantity, v_product.stock_quantity - p_quantity, v_product.stock_quantity,
     p_unit_purchase_price, coalesce(p_note, ''), v_user_id);
  return v_product.stock_quantity;
end;
$$;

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
    or p_selling_price is null or p_business_type not in ('b2c', 'b2b') then
    raise exception 'Customer, product, quantity, or price details are invalid' using errcode = '22023';
  end if;

  select * into v_product from public.vendor_products
  where id = p_product_id and tenant_id = v_tenant_id and is_active
  for update;
  if not found then raise exception 'Vendor product was not found or is inactive' using errcode = 'P0002'; end if;
  if p_selling_price < v_product.min_selling_price or p_selling_price > v_product.max_selling_price then
    raise exception 'Selling price must be between % and %', v_product.min_selling_price, v_product.max_selling_price using errcode = '22023';
  end if;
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

create or replace function public.cancel_vendor_sale(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_user_id uuid := auth.uid();
  v_role text;
  v_sale public.sales%rowtype;
  v_item record;
  v_stock_before integer;
begin
  select role into v_role
  from public.app_users
  where id = v_user_id and tenant_id = v_tenant_id and status = 'active';
  if v_role not in ('admin', 'manager') or v_tenant_id is null then
    raise exception 'You are not authorized to cancel sales' using errcode = '42501';
  end if;

  select * into v_sale from public.sales
  where id = p_sale_id and tenant_id = v_tenant_id
  for update;
  if not found then raise exception 'Sale was not found' using errcode = 'P0002'; end if;
  if v_sale.status = 'cancelled' then raise exception 'Sale has already been cancelled' using errcode = '22023'; end if;

  for v_item in
    select * from public.sale_items
    where sale_id = v_sale.id and tenant_id = v_tenant_id
  loop
    update public.vendor_products
    set stock_quantity = stock_quantity + v_item.quantity, updated_at = clock_timestamp()
    where id = v_item.product_id and tenant_id = v_tenant_id
    returning stock_quantity - v_item.quantity into v_stock_before;
    if not found then
      raise exception 'Product % no longer exists; sale cannot be safely reversed', v_item.product_name using errcode = '23503';
    end if;
    insert into public.vendor_stock_movements
      (tenant_id, product_id, vendor_id, product_name, movement_type, quantity_change,
       stock_before, stock_after, unit_purchase_price, related_sale_id, note, created_by)
    values
      (v_tenant_id, v_item.product_id, v_item.vendor_id, v_item.product_name, 'cancellation',
       v_item.quantity, v_stock_before, v_stock_before + v_item.quantity,
       v_item.purchase_price, v_sale.id, 'Sale cancelled; stock restored', v_user_id);
  end loop;

  update public.sales
  set status = 'cancelled', cancelled_at = clock_timestamp(), cancelled_by = v_user_id
  where id = v_sale.id and tenant_id = v_tenant_id;
end;
$$;

revoke all on function public.create_vendor_product(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text) from public, anon;
revoke all on function public.receive_vendor_stock(uuid, integer, numeric, text) from public, anon;
revoke all on function public.complete_vendor_sale(text, text, uuid, integer, numeric, text) from public, anon;
revoke all on function public.cancel_vendor_sale(uuid) from public, anon;
grant execute on function public.create_vendor_product(uuid, text, text, numeric, numeric, numeric, numeric, integer, text, text) to authenticated;
grant execute on function public.receive_vendor_stock(uuid, integer, numeric, text) to authenticated;
grant execute on function public.complete_vendor_sale(text, text, uuid, integer, numeric, text) to authenticated;
grant execute on function public.cancel_vendor_sale(uuid) to authenticated;
