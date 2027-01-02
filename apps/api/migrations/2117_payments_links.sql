-- A link staff send so that somebody pays from their own phone: a bill, a booking's deposit or a house account.
-- The address is signed, not stored: see ordering's guest links. The link only says what to ask for. What was paid is counted from the payments that carry its number.
create table payments.pay_link (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  purpose text not null check (purpose in ('check', 'deposit', 'house_account')),
  -- The bill, the reservation or the account.
  reference_id uuid not null,
  amount_fils integer not null check (amount_fils > 0),
  language text not null default 'en' check (language in ('en', 'ar')),
  expires_at timestamptz not null,
  created_by text,
  created_at timestamptz not null,
  -- The last digits of the phone it was last sent to.
  sent_to text,
  sent_at timestamptz,
  withdrawn_at timestamptz,
  withdrawn_by text
);
select platform.register_table('payments.pay_link', 'up', false);
create index on payments.pay_link (branch_id, reference_id);

alter table payments.attempt add column link_id uuid;
alter table payments.payment add column link_id uuid;
create index on payments.attempt (link_id) where link_id is not null;
create index on payments.payment (link_id) where link_id is not null;
