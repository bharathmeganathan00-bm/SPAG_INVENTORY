alter table public.vendors
  add column if not exists registration_date date;

update public.vendors
set registration_date = (created_at at time zone 'Asia/Kolkata')::date
where registration_date is null;

alter table public.vendors
  alter column registration_date set default ((now() at time zone 'Asia/Kolkata')::date),
  alter column registration_date set not null;

-- Both fields are sent by the vendor form. Existing row policies restrict writes to the vendor's tenant.
grant insert (registration_date, gst_number), update (registration_date, gst_number)
  on public.vendors to authenticated;

notify pgrst, 'reload schema';
