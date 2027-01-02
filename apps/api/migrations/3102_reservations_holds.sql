-- A table held for a moment while a guest decides and pays. It ends by itself: nothing has to run.
create table reservations.hold (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  table_ids uuid[] not null,
  starts_at timestamptz not null,
  duration_minutes integer not null check (duration_minutes > 0),
  party_size integer not null check (party_size > 0),
  expires_at timestamptz not null,
  -- Secret of the page that holds it.
  key text not null
);
select platform.register_table('reservations.hold', 'both');
create index on reservations.hold (company_id, branch_id, expires_at);
