-- Add email/password login profile support to an existing H2O/SPAG database.
-- Does not drop tables or inventory records. Run once in Supabase SQL Editor.

alter table public.app_users
  add column if not exists email text;

alter table public.app_users
  alter column phone drop not null;

-- Remove legacy plaintext passwords. Supabase Auth remains the password store.
alter table public.app_users
  drop column if exists password;

create unique index if not exists app_users_email_unique
  on public.app_users (lower(email))
  where email is not null;

create or replace function public.create_app_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.app_users (id, name, phone, email, role, status)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'name', ''),
      new.phone,
      new.email
    ),
    new.phone,
    new.email,
    'technician',
    'inactive'
  )
  on conflict (id) do update
    set phone = excluded.phone,
        email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_app_profile on auth.users;
create trigger on_auth_user_created_app_profile
  after insert on auth.users
  for each row execute function public.create_app_user_profile();

-- Add profile rows for Auth users that existed before this trigger was added.
insert into public.app_users (id, name, phone, email, role, status)
select
  id,
  coalesce(nullif(raw_user_meta_data ->> 'name', ''), phone, email),
  phone,
  email,
  'technician',
  'inactive'
from auth.users
where phone is not null or email is not null
on conflict (id) do update
  set phone = excluded.phone,
      email = excluded.email;

-- After reviewing the exact email addresses, assign roles and activate users:
-- update public.app_users
-- set name = 'Manager', role = 'manager', status = 'active'
-- where lower(email) = lower('manager@example.com');
--
-- update public.app_users
-- set name = 'Admin', role = 'admin', status = 'active'
-- where lower(email) = lower('admin@example.com');
--
-- update public.app_users
-- set name = 'Technician 1', role = 'technician', status = 'active'
-- where lower(email) = lower('technician1@example.com');
--
-- update public.app_users
-- set name = 'Technician 2', role = 'technician', status = 'active'
-- where lower(email) = lower('technician2@example.com');
