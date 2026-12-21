alter table public.vendors
  add column if not exists gst_number text not null default '';

alter table public.vendor_products
  add column if not exists gst_number text not null default '';

grant update (gst_number) on public.vendor_products to authenticated;
