-- Preserve legacy app_users profiles while allowing an Auth-linked profile
-- to use the same phone number. Supabase Auth remains responsible for login.
begin;

do $$
declare
  phone_attribute smallint;
  phone_constraint record;
  phone_index record;
begin
  select attnum
    into phone_attribute
  from pg_attribute
  where attrelid = 'public.app_users'::regclass
    and attname = 'phone'
    and not attisdropped;

  if phone_attribute is null then
    raise exception 'public.app_users.phone does not exist';
  end if;

  for phone_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.app_users'::regclass
      and contype = 'u'
      and conkey = array[phone_attribute]::smallint[]
  loop
    execute format(
      'alter table public.app_users drop constraint %I',
      phone_constraint.conname
    );
  end loop;

  for phone_index in
    select index_class.relname as index_name
    from pg_index as index_info
    join pg_class as index_class
      on index_class.oid = index_info.indexrelid
    where index_info.indrelid = 'public.app_users'::regclass
      and index_info.indisunique
      and not index_info.indisprimary
      and index_info.indnkeyatts = 1
      and index_info.indkey[0] = phone_attribute
      and not exists (
        select 1
        from pg_constraint as constraint_info
        where constraint_info.conindid = index_info.indexrelid
      )
  loop
    execute format('drop index public.%I', phone_index.index_name);
  end loop;
end;
$$;

commit;
