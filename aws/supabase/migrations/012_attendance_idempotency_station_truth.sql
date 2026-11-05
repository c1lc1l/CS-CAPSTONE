-- Attendance and audit idempotency, and station rows that report only what a PC itself said.
--
-- client_op_id identifies one operation from a PC, so a retry whose first answer was lost cannot add a
-- second row. It is a plain unique index (not partial) so PostgREST can use it with on_conflict; NULLs
-- do not collide, so existing rows are untouched.
--
-- stations.last_seen_at loses its default: a row created by an administrator's assignment must not look
-- as if the machine had just checked in. policy_version / policy_seen_at record the blocklist version
-- a PC last reported, so a stored policy can be told from one a PC has received.
--
-- Additive: no rows are changed or removed. Safe to re-run.

alter table public.lab_attendance_sessions add column if not exists client_op_id text null;
create unique index if not exists uq_attendance_client_op on public.lab_attendance_sessions (client_op_id);

alter table public.audit_log add column if not exists client_op_id text null;
create unique index if not exists uq_audit_client_op on public.audit_log (client_op_id);

alter table public.stations alter column last_seen_at drop not null;
alter table public.stations alter column last_seen_at drop default;
alter table public.stations add column if not exists policy_version text null;
alter table public.stations add column if not exists policy_seen_at timestamptz null;
