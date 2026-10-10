-- Exam mode (per-comlab clipboard lock) and workstation identity on audit rows.
-- Exam mode is written via policy Lambda ops: get_exam_mode | set_exam_mode.

create table if not exists public.exam_mode (
  comlab_id text primary key,
  enabled boolean not null default false,
  class_id bigint null references public.classes (id) on delete set null,
  started_by text not null default '',
  started_at timestamptz not null default now(),
  -- Required: exam mode always ends, so a missed "off" cannot lock a lab forever.
  ends_at timestamptz not null,
  updated_at timestamptz not null default now()
);

comment on table public.exam_mode is 'RUNA exam mode: while enabled and before ends_at, student PCs in the comlab keep the clipboard cleared.';

-- Which machine produced an audit row (hostname + comlab), so session features such
-- as distinct_workstations can be computed from real data.
alter table public.audit_log
  add column if not exists workstation_id text null;

create index if not exists idx_audit_log_workstation
  on public.audit_log (workstation_id);
