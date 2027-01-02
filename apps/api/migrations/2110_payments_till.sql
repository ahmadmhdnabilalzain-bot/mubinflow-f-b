-- The till: shifts and their drawer, money given back, and payouts from card companies.

-- The tax invoice a bill ended in, so that it can be found again to print or to refund.
create table payments.receipt (
  -- The invoice's id.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  check_id uuid not null,
  number text not null,
  total_fils integer not null,
  business_day date not null,
  at timestamptz not null
);
select platform.register_table('payments.receipt', 'up', true);
create index on payments.receipt (branch_id, at);
create index on payments.receipt (check_id);

-- One person's time on one drawer, from the opening float to the counted cash.
create table payments.shift (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number integer not null,
  drawer text not null,
  user_id uuid not null,
  user_name text not null,
  business_day date not null,
  opened_at timestamptz not null,
  opening_float_fils integer not null check (opening_float_fils >= 0),
  status text not null default 'open' check (status in ('open', 'closed')),
  -- The blind count, by note and coin, and what the drawer should have held at that moment.
  notes jsonb,
  counted_fils integer,
  expected_fils integer,
  difference_reason text,
  -- What stayed in the drawer for the next shift.
  left_fils integer,
  closed_at timestamptz,
  closed_by uuid,
  closed_by_name text
);
select platform.register_table('payments.shift', 'up');
create unique index on payments.shift (branch_id, user_id) where status = 'open';
create unique index on payments.shift (branch_id, drawer) where status = 'open';
create index on payments.shift (branch_id, business_day);

-- Cash put into or taken out of a drawer for something other than a sale, and every opening without one.
create table payments.cash_movement (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  shift_id uuid not null,
  kind text not null check (kind in ('float', 'pay_in', 'pay_out', 'safe_drop', 'bank_deposit', 'no_sale')),
  -- Positive adds to the drawer.
  amount_fils integer not null,
  reason text not null,
  staff_id uuid,
  staff_name text not null,
  approved_by uuid,
  approved_by_name text,
  business_day date not null,
  at timestamptz not null
);
select platform.register_table('payments.cash_movement', 'up', true);
create index on payments.cash_movement (shift_id);

-- Money that went back. The credit note is the legal document; this is the money.
create table payments.refund (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- One request of the till, so that sending it again gives nothing back twice.
  request_id uuid not null,
  payment_id uuid not null,
  purpose text not null,
  reference_id uuid not null,
  method text not null,
  amount_fils integer not null check (amount_fils >= 0),
  tip_fils integer not null default 0 check (tip_fils >= 0),
  reason text not null,
  credit_note_id uuid,
  provider_ref text,
  shift_id uuid,
  staff_id uuid,
  staff_name text,
  approved_by uuid,
  business_day date not null,
  at timestamptz not null
);
select platform.register_table('payments.refund', 'up', true);
create index on payments.refund (branch_id, business_day);
create index on payments.refund (payment_id);
create index on payments.refund (request_id);
create index on payments.refund (shift_id);

-- What a card or online company paid into the bank. Recorded in the cloud.
create table payments.settlement (
  id uuid primary key,
  company_id uuid not null,
  method text not null check (method in ('card', 'online')),
  provider text not null,
  date date not null,
  gross_fils integer not null,
  fee_fils integer not null,
  fee_vat_fils integer not null,
  net_fils integer not null,
  recorded_by text
);
select platform.register_table('payments.settlement', 'up', true);

-- Which payments and refunds a payout covered. Each only once.
create table payments.settlement_item (
  id uuid primary key,
  company_id uuid not null,
  settlement_id uuid not null references payments.settlement (id),
  item_id uuid not null,
  unique (company_id, item_id)
);
select platform.register_table('payments.settlement_item', 'up', true);

-- A loyalty reward used on a bill, so that taking it off again gives the points back.
create table payments.reward_use (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  check_id uuid not null,
  reward_id uuid not null,
  redemption_id uuid not null,
  discount_id uuid not null,
  name text not null,
  name_ar text,
  removed_at timestamptz
);
select platform.register_table('payments.reward_use', 'up');
create index on payments.reward_use (check_id);
