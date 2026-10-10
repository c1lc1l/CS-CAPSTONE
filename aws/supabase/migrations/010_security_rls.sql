-- Lock down every RUNA table.
--
-- Supabase exposes the public schema through PostgREST. A project's anon key is
-- public (it ships in every Supabase client), so with row level security OFF
-- anyone holding that key can read and write these tables directly, bypassing
-- the Lambdas entirely. Enabling RLS with no policies denies anon/authenticated
-- access; the Lambdas use the service-role key, which bypasses RLS.
--
-- Must run last (after 001-009). Safe to re-run. Add every new table here.

alter table if exists public.approval_requests enable row level security;
alter table if exists public.audit_log enable row level security;
alter table if exists public.blocked_domains enable row level security;
alter table if exists public.runa_knowledge_chunks enable row level security;
alter table if exists public.lab_attendance_sessions enable row level security;
alter table if exists public.classes enable row level security;
alter table if exists public.class_roster enable row level security;
alter table if exists public.exam_mode enable row level security;
alter table if exists public.stations enable row level security;
alter table if exists public.policy_adoption enable row level security;
alter table if exists public.accounts enable row level security;
alter table if exists public.consents enable row level security;
alter table if exists public.access_codes enable row level security;
alter table if exists public.attendance_overrides enable row level security;
alter table if exists public.class_exceptions enable row level security;

revoke all on table public.approval_requests from anon, authenticated;
revoke all on table public.audit_log from anon, authenticated;
revoke all on table public.blocked_domains from anon, authenticated;
revoke all on table public.runa_knowledge_chunks from anon, authenticated;
revoke all on table public.lab_attendance_sessions from anon, authenticated;
revoke all on table public.classes from anon, authenticated;
revoke all on table public.class_roster from anon, authenticated;
revoke all on table public.exam_mode from anon, authenticated;
revoke all on table public.stations from anon, authenticated;
revoke all on table public.policy_adoption from anon, authenticated;
revoke all on table public.accounts from anon, authenticated;
revoke all on table public.consents from anon, authenticated;
revoke all on table public.access_codes from anon, authenticated;
revoke all on table public.attendance_overrides from anon, authenticated;
revoke all on table public.class_exceptions from anon, authenticated;

-- Verify afterwards (every row should show rowsecurity = true):
--   select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
