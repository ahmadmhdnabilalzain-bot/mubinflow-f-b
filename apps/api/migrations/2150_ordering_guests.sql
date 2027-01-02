-- Ordering by guests: phones at tables, the online shop and kiosk tablets.

-- A line a guest sent from their own phone, and a line without service charge or fee, such as a delivery fee.
alter table ordering.order_line add column from_guest boolean not null default false;
alter table ordering.order_line add column chargeable boolean not null default true;

-- One phone (or one guest at a kiosk) from the scan until the bill is paid. The id is the session's.
create table ordering.guest_visit (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  place text not null check (place in ('table', 'shop', 'kiosk')),
  table_id uuid,
  order_id uuid,
  name text,
  started_at timestamptz not null,
  -- Set when today's code was entered.
  code_ok boolean not null default false,
  code_tries integer not null default 0,
  -- What this phone sent, so that "my dishes" can be told apart.
  line_ids uuid[] not null default '{}',
  -- When orders were sent, for the limit per phone and per table.
  sent_at timestamptz[] not null default '{}',
  -- Phone number being confirmed. Only keyed hashes are kept, and the number sealed until it is confirmed.
  phone_hash text,
  phone_sealed text,
  phone_code_hash text,
  phone_code_at timestamptz,
  phone_sent_at timestamptz[] not null default '{}',
  phone_tries integer not null default 0,
  guest_id uuid,
  -- Online payments this phone started.
  payment_ids uuid[] not null default '{}'
);
select platform.register_table('ordering.guest_visit', 'up');
create index on ordering.guest_visit (company_id, branch_id, table_id, started_at);
create index on ordering.guest_visit (company_id, phone_hash) where phone_hash is not null;

-- "Call the waiter" and "the bill, please".
create table ordering.guest_call (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  visit_id uuid not null,
  table_id uuid not null,
  order_id uuid,
  kind text not null check (kind in ('waiter', 'bill', 'bill_cash', 'bill_card')),
  at timestamptz not null,
  done_at timestamptz,
  done_by text
);
select platform.register_table('ordering.guest_call', 'up');
create index on ordering.guest_call (company_id, branch_id) where done_at is null;

-- The online shop of a branch.
create table ordering.shop (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null unique,
  settings jsonb not null,
  paused boolean not null default false
);
select platform.register_table('ordering.shop', 'both');
