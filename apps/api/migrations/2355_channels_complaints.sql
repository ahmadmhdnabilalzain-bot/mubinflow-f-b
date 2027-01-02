-- What a delivery app or its guest complained of, outside a payout statement, with a picture where there is one.
create table channels.complaint (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  app_id uuid not null references channels.app (id),
  -- The app's order number.
  code text not null,
  what text not null,
  amount_fils integer not null check (amount_fils >= 0),
  file_id uuid,
  state text not null check (state in ('open', 'sent', 'won', 'lost')),
  logged_by text not null,
  logged_at timestamptz not null
);
select platform.register_table('channels.complaint', 'up');
create index on channels.complaint (company_id, branch_id, state);
