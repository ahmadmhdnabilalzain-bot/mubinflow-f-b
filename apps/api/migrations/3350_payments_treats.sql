-- A treat: somebody pays for a dish or a coffee and sends it to a friend as a link (E51).

alter table payments.gift_page
  add column treats boolean not null default false,
  add column treat_days integer not null default 30 check (treat_days between 7 and 180);

-- What was chosen. The money is a deposit (payments.payment) under this row's id: held, used on the friend's bill,
-- and sent back when it is refused or runs out.
create table payments.treat (
  -- The buyer's own id for this purchase, so that pressing Pay again is the same purchase.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  buyer_name text not null,
  friend_name text not null,
  note text,
  items jsonb not null,
  amount_fils integer not null check (amount_fils > 0),
  language text not null check (language in ('en', 'ar')),
  expires_on date not null,
  payment_id uuid,
  returned_why text check (returned_why in ('refused', 'expired')),
  created_at timestamptz not null
);
select platform.register_table('payments.treat', 'both');
create index on payments.treat (company_id, branch_id, expires_on);
