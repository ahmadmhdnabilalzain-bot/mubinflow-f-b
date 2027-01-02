-- What staff have to take or release by hand on a card terminal, kept until one of them says it is done.
create table nightlife.terminal_task (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  tab_id uuid not null references nightlife.tab (id),
  action text not null check (action in ('take', 'release')),
  name text not null,
  amount_fils bigint not null,
  code text not null,
  created_at timestamptz not null,
  done_at timestamptz,
  done_by_name text
);
select platform.register_table('nightlife.terminal_task', 'up');
create index on nightlife.terminal_task (company_id, branch_id) where done_at is null;
