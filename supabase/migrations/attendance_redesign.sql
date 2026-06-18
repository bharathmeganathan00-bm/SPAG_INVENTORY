-- ============================================================
-- ATTENDANCE REDESIGN — clean check-in / check-out log
-- Run once in the Supabase SQL Editor. Safe to re-run.
-- ============================================================

-- One row per check-in; updated with check-out + total minutes when the person scans again
create table if not exists public.attendance_log (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid,
  user_name       text,
  role            text,
  check_in_at     timestamptz not null default now(),
  check_out_at    timestamptz,
  total_minutes   integer,
  attendance_date date not null,                 -- IST calendar date
  created_at      timestamptz not null default now()
);

alter table public.attendance_log disable row level security;

create index if not exists idx_attendance_log_date on public.attendance_log(attendance_date desc);
create index if not exists idx_attendance_log_user on public.attendance_log(user_id);

-- The registered Attendance QR value. The app validates every scan against this.
-- Admin sets it by scanning the official QR once ("Set Attendance QR").
insert into public.app_settings(key, value)
select 'attendance_qr_value', ''
where not exists (select 1 from public.app_settings where key = 'attendance_qr_value');

select 'attendance_log ready ✓' as status;
