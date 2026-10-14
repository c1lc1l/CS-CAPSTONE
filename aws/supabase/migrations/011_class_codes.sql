-- Class sign-in codes (prototype sign-in without Google).
--
-- Each class has two codes:
--   join_code     - given to students in the room; signs a student in to this class's attendance
--   faculty_code  - given only to the class's professor; signs them in as that professor
-- Codes are 6 characters from an alphabet without look-alikes (no I, L, O, 0, 1) and are unique
-- across both columns, enforced in the Lambda and by the unique indexes below.
--
-- Also adds auth_failures, a short-lived record of failed sign-in attempts so the Lambda can slow
-- down someone guessing codes or an administrator passphrase.
--
-- Safe to re-run. Because 010 ran before auth_failures existed, this file locks the new table
-- itself (row level security on, no anon/authenticated access).

alter table public.classes add column if not exists join_code text null;
alter table public.classes add column if not exists faculty_code text null;

-- Existing classes get codes now so nothing is left without one. md5 gives 0-9a-f; 0 and 1 are
-- swapped for letters so every character is in the allowed alphabet.
update public.classes
   set join_code = translate(upper(substr(md5(random()::text || id::text || 'j'), 1, 6)), '01', 'GH')
 where join_code is null;
update public.classes
   set faculty_code = translate(upper(substr(md5(random()::text || id::text || 'f'), 1, 6)), '01', 'JK')
 where faculty_code is null;

create unique index if not exists classes_join_code_key on public.classes (join_code) where join_code is not null;
create unique index if not exists classes_faculty_code_key on public.classes (faculty_code) where faculty_code is not null;

create table if not exists public.auth_failures (
  id bigserial primary key,
  bucket text not null,
  at timestamptz not null default now()
);
create index if not exists auth_failures_bucket_at_idx on public.auth_failures (bucket, at desc);

alter table public.auth_failures enable row level security;
revoke all on table public.auth_failures from anon, authenticated;
