-- What support has asked to press on a venue's screens, and what the venue answered. Nothing happens without a yes.
create table upkeep.help_request (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('restart_screen', 'test_print')),
  target_id uuid not null,
  target_name text not null,
  staff_id uuid not null,
  asked_by text not null,
  asked_at timestamptz not null,
  expires_at timestamptz not null,
  allowed boolean,
  answered_by text,
  answered_at timestamptz
);
-- Asked in the cloud, answered on the server in charge of the branch.
select platform.register_table('upkeep.help_request', 'both');
create index on upkeep.help_request (company_id, branch_id, expires_at);
