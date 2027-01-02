-- Upkeep: what happened to the backups, copies and updates of each server. Written from the status files that the
-- backup and update tools leave behind, so nothing is lost while the database is down.
create schema upkeep;

create table upkeep.run (
  id uuid primary key,
  company_id uuid not null,
  -- The branch of a venue server. Null: a server that holds the whole company.
  branch_id uuid,
  kind text not null check (kind in ('backup', 'restore_test', 'copy', 'update', 'certificate')),
  ok boolean not null,
  at timestamptz not null,
  -- A short code or a file name. Never a secret.
  detail text not null default '',
  size_bytes bigint
);
select platform.register_table('upkeep.run', 'up', true);
create index on upkeep.run (company_id, branch_id, kind, at desc);
