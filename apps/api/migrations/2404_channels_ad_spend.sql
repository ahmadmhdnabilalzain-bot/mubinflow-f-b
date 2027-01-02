-- What was paid to a delivery app to be shown higher, so that its profit is not flattered. Only added: a mistake is
-- taken back with an opposite entry.
create table channels.ad_spend (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  day date not null,
  amount_fils integer not null,
  note text not null,
  -- The entry this one takes back. Each can be taken back once.
  reverses uuid unique references channels.ad_spend (id),
  entered_by text not null,
  at timestamptz not null
);
select platform.register_table('channels.ad_spend', 'both', true);
create index on channels.ad_spend (company_id, day);
