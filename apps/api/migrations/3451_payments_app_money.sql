-- What delivery apps took from guests for the venue, and gave back. No money passes a till or the venue's gateway, so
-- these are not payments; they are listed with them, because that is where money is looked up.
create table payments.app_money (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('payment', 'refund')),
  at timestamptz not null,
  business_day date not null,
  amount_fils integer not null check (amount_fils >= 0),
  app_name text not null,
  about text
);
select platform.register_table('payments.app_money', 'up', true);
create index on payments.app_money (company_id, branch_id, business_day);
