-- Gift cards bought by a guest on the restaurant's page, for a friend.

-- Whether a branch offers them.
create table payments.gift_page (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  online boolean not null default false
);
select platform.register_table('payments.gift_page', 'both');
create unique index on payments.gift_page (company_id, branch_id);
create index on payments.gift_page (branch_id);

-- What a buyer asked for. The card itself is made only when the money has arrived.
create table payments.gift_order (
  -- The buyer's own id for this purchase, so that pressing Pay again is the same purchase.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  amount_fils integer not null check (amount_fils > 0),
  buyer_name text not null,
  buyer_phone text not null,
  friend_name text not null,
  -- Forgotten once the message is written.
  friend_phone text,
  note text,
  language text not null check (language in ('en', 'ar')),
  -- The page the buyer pays on, and the card that came of it.
  payment_id uuid,
  account_id uuid,
  created_at timestamptz not null
);
select platform.register_table('payments.gift_order', 'both');
