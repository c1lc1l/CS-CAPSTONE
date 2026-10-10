-- Classes, rosters, and class-linked attendance.
-- Written via audit Lambda ops: class_list | class_upsert | roster_replace | roster_list | attendance_touch.

create table if not exists public.classes (
  id bigint generated always as identity primary key,
  course_code text not null,
  section text not null default '',
  subject text not null default '',
  professor_email text not null,
  professor_name text not null default '',
  comlab_id text not null,
  -- 0 = Sunday ... 6 = Saturday
  days smallint[] not null default '{}',
  start_time time not null,
  end_time time not null,
  late_grace_min int not null default 15,
  term text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_classes_professor on public.classes (professor_email);
create index if not exists idx_classes_comlab on public.classes (comlab_id);

create table if not exists public.class_roster (
  id bigint generated always as identity primary key,
  class_id bigint not null references public.classes (id) on delete cascade,
  student_email text not null,
  student_no text not null default '',
  full_name text not null default '',
  created_at timestamptz not null default now(),
  unique (class_id, student_email)
);

create index if not exists idx_class_roster_class on public.class_roster (class_id);

alter table public.lab_attendance_sessions
  add column if not exists class_id bigint null references public.classes (id) on delete set null;

create index if not exists idx_lab_attendance_class_time_in
  on public.lab_attendance_sessions (class_id, time_in desc);

comment on table public.classes is 'RUNA classes: one scheduled course section in a comlab, owned by a professor.';
comment on table public.class_roster is 'RUNA class roster imported from a registrar CSV.';
