-- What must be seen on the wall of a branch, and the walk round that looks at it (E93).
-- One row per thing the branch says something about: its own addition, or a rule it says it does not need.
create table compliance.wall_item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  key text not null,
  -- Only for the branch's own additions.
  title text,
  not_needed_reason text,
  unique (company_id, branch_id, key)
);
select platform.register_table('compliance.wall_item', 'up');

-- Each look at one thing, with a photo. Only added: the next look is a new row.
create table compliance.wall_check (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  key text not null,
  state text not null check (state in ('ok', 'missing', 'old', 'damaged')),
  photo_id uuid,
  note text,
  -- The certificate that was current when looked at, so that a renewal asks for a new look.
  record_id uuid,
  checked_by_name text not null,
  checked_at timestamptz not null
);
select platform.register_table('compliance.wall_check', 'up', true);
create index on compliance.wall_check (company_id, branch_id, key, checked_at);
