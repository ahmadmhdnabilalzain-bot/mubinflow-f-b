-- The last time somebody asked a connection whether it works, and what it answered.
create table setup.connection_check (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  key text not null,
  ok boolean not null,
  problem text,
  at timestamptz not null,
  by_name text not null,
  unique (branch_id, key)
);
select platform.register_table('setup.connection_check', 'up');
