-- Money a card or payment company takes back, with the evidence and how the case ended. Both ways: a venue server
-- must know, so that the same money is not refunded as well.
create table payments.chargeback (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  payment_id uuid not null,
  amount_fils integer not null check (amount_fils > 0),
  fee_fils integer not null default 0,
  received_on date not null,
  answer_by date,
  reason text not null,
  money_taken boolean not null,
  state text not null default 'open' check (state in ('open', 'won', 'lost')),
  closed_on date,
  note text,
  file_ids uuid[] not null default '{}',
  recorded_by_name text not null
);
select platform.register_table('payments.chargeback', 'both');
