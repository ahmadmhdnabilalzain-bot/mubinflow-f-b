-- Setup: what of the guide was skipped or confirmed, imports that can be undone, and the old till beside this one.
create schema setup;

-- A mark somebody made: a step skipped or confirmed, a point of the go-live list ticked, the branch gone live.
create table setup.mark (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  key text not null,
  value text not null check (value in ('skipped', 'done')),
  at timestamptz not null,
  by_name text not null,
  unique (branch_id, key)
);
select platform.register_table('setup.mark', 'up');

create table setup.import_run (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null,
  source text not null,
  at timestamptz not null,
  by_name text not null,
  created integer not null default 0,
  updated integer not null default 0,
  undone_at timestamptz,
  undone_by text
);
select platform.register_table('setup.import_run', 'up');
create index on setup.import_run (company_id, branch_id, at desc);

-- What an import made or changed, with what was there before, so that all of it can be taken back.
create table setup.import_change (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  run_id uuid not null references setup.import_run (id),
  position integer not null,
  what text not null,
  record_id uuid not null,
  name text not null,
  action text not null check (action in ('created', 'updated')),
  data jsonb not null default '{}'
);
select platform.register_table('setup.import_change', 'up');
create index on setup.import_change (run_id, position);

create table setup.old_till_day (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  amount_fils integer not null check (amount_fils >= 0),
  note text,
  unique (branch_id, business_day)
);
select platform.register_table('setup.old_till_day', 'up');
