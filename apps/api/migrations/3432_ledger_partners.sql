-- Partners of the business: each one's share, what was paid out and put in (E86). Books of the whole company, so the
-- rows never go to a venue's server ('up' with no branch).
create table ledger.partner (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  -- The partner's own sign-in, if they have one: they see their own statement and nothing else.
  user_id uuid,
  -- The first day of the month they joined, and of the last month they were one.
  from_month date not null,
  ended_month date
);
select platform.register_table('ledger.partner', 'up');

-- A share can change; a past month keeps the share it had. Only added: the newest row for a month wins.
create table ledger.partner_share (
  id uuid primary key,
  company_id uuid not null,
  partner_id uuid not null references ledger.partner(id),
  from_month date not null,
  share_bp integer not null check (share_bp between 0 and 10000),
  set_by_name text not null,
  set_at timestamptz not null
);
select platform.register_table('ledger.partner_share', 'up', true);
create index on ledger.partner_share (company_id, partner_id, from_month);

create table ledger.partner_payment (
  id uuid primary key,
  company_id uuid not null,
  partner_id uuid not null references ledger.partner(id),
  date date not null,
  kind text not null check (kind in ('paid_out', 'put_in')),
  amount_fils bigint not null check (amount_fils > 0),
  money text not null,
  note text,
  entry_id uuid not null,
  cancelled boolean not null default false,
  recorded_by_name text not null
);
select platform.register_table('ledger.partner_payment', 'up');
create index on ledger.partner_payment (company_id, partner_id, date);
