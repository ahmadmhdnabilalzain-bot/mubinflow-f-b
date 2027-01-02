-- Payments: money received, and everything on the way to becoming money.
create schema payments;

-- The restaurant's own account at a payment company. The money never passes through us.
create table payments.gateway (
  id uuid primary key,
  company_id uuid not null,
  provider text not null check (provider in ('ziina', 'stripe', 'test')),
  active boolean not null default false,
  test_mode boolean not null default false,
  secret_sealed text,
  webhook_sealed text,
  key_hint text,
  unique (company_id, provider)
);
select platform.register_table('payments.gateway', 'both');

-- A payment or refund that has started and is not yet known to be money: an online page a guest has open, a card
-- terminal that has the amount. Its id becomes the id of the payment.
create table payments.attempt (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('charge', 'refund')),
  method text not null check (method in ('card', 'online')),
  purpose text not null check (purpose in ('check', 'deposit', 'gift_card', 'store_credit', 'house_account')),
  check_id uuid,
  reference_id uuid,
  -- Whatever the caller wants to find it by again.
  reference text,
  amount_fils integer not null check (amount_fils > 0),
  tip_fils integer not null default 0 check (tip_fils >= 0),
  -- Who moves the money: a gateway, a card terminal, or a stand-alone terminal the cashier types into.
  provider text not null,
  provider_ref text,
  pay_url text,
  language text not null default 'en',
  state text not null default 'waiting' check (state in ('waiting', 'paid', 'failed', 'in_doubt')),
  problem text,
  guest_id uuid,
  staff_id uuid,
  taken_by uuid,
  taken_by_name text,
  shift_id uuid,
  -- For a refund: the payment the money goes back from, and why.
  payment_id uuid,
  credit_note_id uuid,
  reason text,
  started_at timestamptz not null,
  expires_at timestamptz,
  checked_at timestamptz,
  finished_at timestamptz,
  invoice_id uuid
);
select platform.register_table('payments.attempt', 'up');
create index on payments.attempt (branch_id, state) where state in ('waiting', 'in_doubt');
create index on payments.attempt (check_id);
create index on payments.attempt (company_id, provider_ref);

-- Money received. Only added to: money given back is a refund.
create table payments.payment (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  purpose text not null check (purpose in ('check', 'deposit', 'gift_card', 'store_credit', 'house_account')),
  method text not null,
  -- Towards the bill, without the tip.
  amount_fils integer not null check (amount_fils >= 0),
  tip_fils integer not null default 0 check (tip_fils >= 0),
  rounding_fils integer not null default 0,
  -- What the guest handed over in cash. The rest was change.
  tendered_fils integer,
  check_id uuid,
  order_id uuid,
  reference_id uuid not null,
  guest_id uuid,
  -- Who the tip belongs to.
  staff_id uuid,
  taken_by uuid,
  taken_by_name text,
  shift_id uuid,
  business_day date not null,
  taken_at timestamptz not null,
  provider text,
  provider_ref text,
  -- Card digits or approval code, room number, account name.
  detail text,
  -- The gift card, deposit or credit that was used.
  value_account_id uuid,
  invoice_id uuid
);
select platform.register_table('payments.payment', 'up', true);
create index on payments.payment (branch_id, business_day);
create index on payments.payment (check_id);
create index on payments.payment (reference_id);
create index on payments.payment (shift_id);

-- What a gateway told us, once per message. The cloud hears it for a venue too, and it travels down.
create table payments.gateway_event (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  provider text not null,
  event_id text not null,
  attempt_id uuid not null,
  state text not null check (state in ('pending', 'paid', 'failed')),
  amount_fils integer,
  received_at timestamptz not null
);
select platform.register_table('payments.gateway_event', 'both', true);

-- The other side of the built-in test gateway: what a real payment company would keep.
create table payments.test_session (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  amount_fils integer not null,
  state text not null default 'pending' check (state in ('pending', 'paid', 'failed', 'unreachable', 'refuses')),
  description text not null,
  language text not null default 'en',
  success_url text not null,
  cancel_url text not null
);
select platform.register_table('payments.test_session', 'both');
