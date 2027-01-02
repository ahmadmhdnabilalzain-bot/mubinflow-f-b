-- Every dirham from a payment company checked against what was agreed with it.

create table payments.fee_rule (
  id uuid primary key,
  company_id uuid not null,
  method text not null check (method in ('card', 'online')),
  -- Empty: every company.
  provider text not null default '',
  -- Null: every card.
  scheme text,
  area text check (area in ('domestic', 'international')),
  rate_bp integer not null check (rate_bp between 0 and 2000),
  fixed_fils integer not null default 0 check (fixed_fils between 0 and 10000),
  payout_days integer not null check (payout_days between 0 and 60)
);
select platform.register_table('payments.fee_rule', 'both');

-- What became of a payout that kept too much: one row per payout.
create table payments.fee_claim (
  id uuid primary key,
  company_id uuid not null,
  settlement_id uuid not null,
  state text not null check (state in ('claimed', 'recovered', 'accepted')),
  by_name text,
  at timestamptz not null,
  unique (company_id, settlement_id)
);
select platform.register_table('payments.fee_claim', 'both');

-- The card as the company or the card machine told it. Null: it did not say.
alter table payments.attempt add column card_scheme text, add column card_area text;
alter table payments.payment add column card_scheme text, add column card_area text;
alter table payments.gateway_event add column card_scheme text, add column card_area text;
