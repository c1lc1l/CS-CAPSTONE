-- Identity, consent, visitor codes, attendance corrections, class calendar, remote station settings.

-- ---------------------------------------------------------------------------
-- Accounts: Google (@pcu.edu.ph) sign-in decides WHO someone is; this table decides
-- what ROLE they hold. Anyone with a PCU account who is not listed here is a student.
-- Administrators are bootstrapped from the policy Lambda's RUNA_BOOTSTRAP_ADMINS.
-- ---------------------------------------------------------------------------
create table if not exists public.accounts (
  email text primary key,
  role text not null check (role in ('admin', 'professor', 'student')),
  display_name text not null default '',
  active boolean not null default true,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounts_email_lowercase check (email = lower(email))
);

-- ---------------------------------------------------------------------------
-- Consent is per person and per notice version, not per PC.
-- ---------------------------------------------------------------------------
create table if not exists public.consents (
  user_email text not null,
  version text not null,
  accepted_at timestamptz not null default now(),
  primary key (user_email, version)
);

-- ---------------------------------------------------------------------------
-- Visitor access codes, issued by staff, scoped to a lab, expiring, limited-use.
-- ---------------------------------------------------------------------------
create table if not exists public.access_codes (
  code text primary key,
  comlab_id text not null,
  issued_by text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses int not null default 1 check (max_uses between 1 and 200),
  used_count int not null default 0,
  note text not null default ''
);

create index if not exists idx_access_codes_expires on public.access_codes (expires_at);

-- ---------------------------------------------------------------------------
-- Attendance corrections by the professor (excused absence, machine failure), with a reason.
-- ---------------------------------------------------------------------------
create table if not exists public.attendance_overrides (
  id bigint generated always as identity primary key,
  class_id bigint not null references public.classes (id) on delete cascade,
  meeting_date date not null,
  student_email text not null,
  status text not null check (status in ('present', 'late', 'absent', 'excused')),
  reason text not null check (length(btrim(reason)) > 0),
  set_by text not null,
  set_at timestamptz not null default now(),
  unique (class_id, meeting_date, student_email)
);

create index if not exists idx_attendance_overrides_class_date
  on public.attendance_overrides (class_id, meeting_date);

-- ---------------------------------------------------------------------------
-- Class calendar: term bounds on the class, plus cancelled and make-up meetings.
-- ---------------------------------------------------------------------------
alter table public.classes add column if not exists term_start date null;
alter table public.classes add column if not exists term_end date null;

create table if not exists public.class_exceptions (
  id bigint generated always as identity primary key,
  class_id bigint not null references public.classes (id) on delete cascade,
  exception_date date not null,
  kind text not null check (kind in ('cancelled', 'extra')),
  start_time time null,
  end_time time null,
  note text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  constraint extra_needs_times check (
    kind <> 'extra' or (start_time is not null and end_time is not null and end_time > start_time)
  )
);

create index if not exists idx_class_exceptions_class_date
  on public.class_exceptions (class_id, exception_date);

-- ---------------------------------------------------------------------------
-- Per-station settings that an administrator controls remotely.
-- ---------------------------------------------------------------------------
alter table public.stations add column if not exists auto_start boolean not null default false;
alter table public.stations add column if not exists kiosk boolean not null default false;
-- When true, the PC shows a full-screen sign-in until someone signs in to Runa.
alter table public.stations add column if not exists lock_until_sign_in boolean not null default false;
-- Windows MachineGuid; a change under the same hostname means the hardware was swapped or the image cloned.
alter table public.stations add column if not exists machine_guid text not null default '';
alter table public.stations add column if not exists guid_changed_at timestamptz null;

comment on table public.accounts is 'RUNA roles for Google (@pcu.edu.ph) accounts. Unlisted PCU accounts are students.';
comment on table public.consents is 'RUNA data-privacy notice acceptance, per person and notice version.';
comment on table public.access_codes is 'RUNA visitor codes: lab-scoped, expiring, limited-use.';
comment on table public.attendance_overrides is 'RUNA professor attendance corrections, always with a reason.';
comment on table public.class_exceptions is 'RUNA cancelled and make-up class meetings.';
