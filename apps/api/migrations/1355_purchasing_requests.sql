-- What somebody in the branch asks to have bought, before anybody orders it.
create table purchasing.request (
  id uuid primary key,
  company_id uuid not null,
  created_at timestamptz not null,
  branch_id uuid not null,
  requested_by_name text,
  note text,
  status text not null default 'open' check (status in ('open', 'ordered', 'declined')),
  -- Why it was declined.
  reason text,
  answered_by_name text,
  -- [{ "ingredientId": uuid, "qty": milli base units }]
  lines jsonb not null,
  -- The numbers of the orders made from it.
  order_numbers integer[] not null default '{}'
);
select platform.register_table('purchasing.request', 'up');
create index on purchasing.request (branch_id, created_at desc);
