-- Station designation: which comlab and PC label each lab machine is assigned to.
-- Written via policy Lambda ops: station_register | station_get | station_list | station_set | station_clear.

create table if not exists public.stations (
  hostname text primary key,
  comlab_id text not null,
  pc_label text not null,
  assigned_by text not null default '',
  -- null until an admin assigns the machine; a registered-only machine holds no label
  assigned_at timestamptz null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- One machine per label per lab, enforced by the database, not just the app.
create unique index if not exists uq_stations_assigned_label
  on public.stations (comlab_id, pc_label)
  where assigned_at is not null;

comment on table public.stations is 'RUNA stations: lab machines (by hostname) and their admin-assigned comlab + PC label.';
