-- A named set of branches, such as one area manager's.
create table segments.branch_group (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  branch_ids uuid[] not null
);
select platform.register_table('segments.branch_group', 'both');

-- New prices for some branches from a day on.
create table segments.rollout (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  branch_ids uuid[] not null,
  prices jsonb not null,
  starts_on date not null,
  status text not null default 'planned' check (status in ('planned', 'applied', 'ended', 'cancelled')),
  applied_at timestamptz
);
select platform.register_table('segments.rollout', 'both');

-- A head office visit to a franchised branch. Only added.
create table segments.franchise_audit (
  id uuid primary key,
  company_id uuid not null,
  for_branch_id uuid not null,
  visited_on date not null,
  by_name text not null,
  answers jsonb not null,
  score_bp integer not null,
  note text,
  at timestamptz not null
);
select platform.register_table('segments.franchise_audit', 'both', true);
create index on segments.franchise_audit (company_id, for_branch_id, visited_on);
