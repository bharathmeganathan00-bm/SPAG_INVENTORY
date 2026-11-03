-- Global branding and contact settings for the platform owner portal.
-- Run after tenant_platform_foundation.sql.

create table if not exists public.platform_settings (
  id text primary key check (id = 'global'),
  company_name text not null default 'Agzus Technology Solutions',
  logo_url text,
  support_email text not null default '',
  support_phone text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id)
values ('global')
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
grant select, update on public.platform_settings to authenticated;

drop policy if exists platform_settings_owner_access on public.platform_settings;
create policy platform_settings_owner_access
  on public.platform_settings for all to authenticated
  using (public.is_platform_owner())
  with check (public.is_platform_owner());

insert into storage.buckets (id, name, public)
values ('platform-branding', 'platform-branding', true)
on conflict (id) do update set public = true;

drop policy if exists platform_branding_read on storage.objects;
create policy platform_branding_read
  on storage.objects for select to public
  using (bucket_id = 'platform-branding');

drop policy if exists platform_branding_insert on storage.objects;
create policy platform_branding_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  );

drop policy if exists platform_branding_update on storage.objects;
create policy platform_branding_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  )
  with check (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  );

drop policy if exists platform_branding_delete on storage.objects;
create policy platform_branding_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'platform-branding'
    and (storage.foldername(name))[1] = 'platform'
    and public.is_platform_owner()
  );
