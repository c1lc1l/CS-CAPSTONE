-- Institutional adoption status of each monitored-behavior policy.
-- Every behavior starts as a proposed baseline; an administrator records the
-- written institutional policy (document reference) to mark it confirmed.
-- Written via policy Lambda ops: policy_adoption_list | policy_adoption_set.

create table if not exists public.policy_adoption (
  behavior_id text primary key,
  status text not null default 'proposed-baseline'
    check (status in ('proposed-baseline', 'confirmed')),
  -- e.g. "PCU IT Acceptable Use Policy, sec. 4.2, rev. 2026-08"
  document_ref text not null default '',
  adopted_by text not null default '',
  adopted_at timestamptz null,
  updated_at timestamptz not null default now(),
  -- a confirmed policy must cite the document that makes it so
  constraint confirmed_needs_document check (status <> 'confirmed' or length(btrim(document_ref)) > 0)
);

comment on table public.policy_adoption is 'RUNA: whether the institution has adopted each behavior policy, and the document that says so.';
