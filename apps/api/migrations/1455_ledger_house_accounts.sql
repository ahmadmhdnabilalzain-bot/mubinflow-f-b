-- Customers who pay later: a company that gets a bill at the end of the month.

create table ledger.house_account (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  trn text,
  address text,
  contact_name text,
  phone text,
  email text,
  -- The most they may owe. Null: no limit.
  limit_fils bigint check (limit_fils >= 0),
  terms_days integer not null default 30 check (terms_days between 0 and 365),
  blocked boolean not null default false,
  -- What they owed when the cloud last worked it out, for a venue server that cannot see the other branches, and what
  -- of each branch's charges that figure holds: the venue adds what it has charged beyond that.
  owed_fils bigint not null default 0,
  counted jsonb not null default '{}',
  created_at timestamptz not null
);
-- Every till needs them, at the venue too.
select platform.register_table('ledger.house_account', 'both');

-- What an account has to pay: one row for each sale, refund or older invoice.
create table ledger.charge (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  account_id uuid not null,
  source_type text not null check (source_type in ('sale', 'refund', 'opening')),
  source_id uuid not null,
  -- The payment on the bill, to find the sale again when it is refunded.
  payment_id uuid,
  number text not null,
  invoice_number text,
  date date not null,
  due_date date not null,
  -- Negative for a refund.
  amount_fils bigint not null check (amount_fils <> 0),
  created_at timestamptz not null,
  unique (company_id, source_type, source_id)
);
select platform.register_table('ledger.charge', 'up');
create index on ledger.charge (company_id, account_id, date);
create index on ledger.charge (payment_id);

-- Money an account paid, for one or several invoices.
create table ledger.receipt (
  id uuid primary key,
  company_id uuid not null,
  account_id uuid not null,
  date date not null,
  method text not null check (method in ('bank', 'cash', 'cheque')),
  reference text,
  amount_fils bigint not null check (amount_fils > 0),
  created_at timestamptz not null
);
select platform.register_table('ledger.receipt', 'up', true);

-- Which invoice a receipt or a refund paid off. A bounced cheque adds the opposite rows.
create table ledger.allocation (
  id uuid primary key,
  company_id uuid not null,
  account_id uuid not null,
  charge_id uuid not null,
  source_id uuid not null,
  kind text not null check (kind in ('receipt', 'refund', 'returned')),
  date date not null,
  amount_fils bigint not null
);
select platform.register_table('ledger.allocation', 'up', true);
create index on ledger.allocation (company_id, account_id);
-- A receipt pays an invoice once and is returned once. A refund may come back to the same invoice after a bounce.
create unique index on ledger.allocation (company_id, source_id, charge_id, kind) where kind <> 'refund';

create table ledger.reminder (
  id uuid primary key,
  company_id uuid not null,
  account_id uuid not null,
  sent_at timestamptz not null,
  sent_by text not null,
  overdue_fils bigint not null
);
select platform.register_table('ledger.reminder', 'up', true);

alter table ledger.cheque add column house_account_id uuid;
