create table ledger.expense (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  date date not null,
  account_id uuid not null references ledger.account (id),
  gross_fils bigint not null check (gross_fils > 0),
  vat_fils bigint not null check (vat_fils >= 0),
  paid_from text not null check (paid_from in ('bank', 'petty_cash', 'cash_safe', 'cash_other', 'owner_capital')),
  supplier_name text,
  note text,
  file_id uuid,
  entry_id uuid not null references ledger.entry (id),
  cancelled boolean not null default false
);
-- Company bookkeeping is done in the cloud, and these point at journal entries, which only travel up.
select platform.register_table('ledger.expense', 'up');
create index on ledger.expense (company_id, date);

-- Rent, licences, insurance: one agreement, spread over its months.
create table ledger.recurring (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  name text not null,
  account_id uuid not null references ledger.account (id),
  total_fils bigint not null check (total_fils > 0),
  vat_fils bigint not null check (vat_fils >= 0),
  starts_on date not null,
  months integer not null check (months between 1 and 120),
  -- True: paid each month from the bank. False: by the cheques or dates listed in ledger.cheque.
  pay_monthly boolean not null,
  -- Equipment: the monthly share is depreciation, not the use of something paid in advance.
  asset boolean not null default false,
  stopped_on date
);
select platform.register_table('ledger.recurring', 'up');

-- What suppliers are owed, as purchasing announces it.
create table ledger.bill (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  supplier_id uuid not null,
  supplier_name text not null,
  number text not null,
  date date not null,
  due_date date not null,
  total_fils bigint not null
);
select platform.register_table('ledger.bill', 'up', true);
create index on ledger.bill (company_id, due_date);

-- What reduced a bill. Its open amount is the total less these.
create table ledger.settlement (
  id uuid primary key,
  company_id uuid not null,
  bill_id uuid not null,
  source_id uuid not null,
  kind text not null check (kind in ('payment', 'credit', 'returned')),
  amount_fils bigint not null,
  unique (company_id, source_id, bill_id, kind)
);
select platform.register_table('ledger.settlement', 'up', true);
create index on ledger.settlement (bill_id);

create table ledger.payment (
  id uuid primary key,
  company_id uuid not null,
  supplier_id uuid not null,
  supplier_name text not null,
  date date not null,
  method text not null check (method in ('bank', 'cash', 'cheque')),
  reference text,
  cheque_date date,
  total_fils bigint not null check (total_fils > 0)
);
select platform.register_table('ledger.payment', 'up', true);

-- Post-dated cheques, given and received, and transfers agreed for a date.
create table ledger.cheque (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  direction text not null check (direction in ('given', 'received')),
  purpose text not null check (purpose in ('supplier', 'recurring', 'customer')),
  number text,
  bank_name text,
  date date not null,
  amount_fils bigint not null check (amount_fils > 0),
  -- The part of the amount that is VAT, claimed when it is paid.
  vat_fils bigint not null default 0,
  party text not null,
  payment_id uuid,
  recurring_id uuid,
  status text not null default 'pending' check (status in ('pending', 'cleared', 'bounced', 'cancelled')),
  cleared_on date,
  entry_id uuid references ledger.entry (id)
);
select platform.register_table('ledger.cheque', 'up');
create index on ledger.cheque (company_id, status, date);

create table ledger.bank_line (
  id uuid primary key,
  company_id uuid not null,
  date date not null,
  description text not null,
  reference text,
  amount_fils bigint not null,
  -- Recognises a line imported before. Two equal lines of one day get different numbers.
  fingerprint text not null,
  -- No foreign key: it would send unmatched lines to venue servers, and journal lines are never removed.
  matched_line_id uuid,
  unique (company_id, fingerprint),
  unique (matched_line_id)
);
select platform.register_table('ledger.bank_line', 'up');
create index on ledger.bank_line (company_id, date);

create table ledger.budget (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  month text not null,
  grp text not null check (grp in ('sales', 'food', 'staff', 'other')),
  amount_fils bigint not null,
  unique nulls not distinct (company_id, branch_id, month, grp)
);
select platform.register_table('ledger.budget', 'up');
