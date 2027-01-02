-- Fixed assets, loans and what an agreement paid by cheque has claimed.

-- The day a late entry should have counted on, when the books were already closed for it.
alter table ledger.entry add column original_date date;

-- VAT claimed when a cheque was paid. Kept so that a later change of the tax number cannot shift what was booked.
alter table ledger.cheque add column claimed_vat_fils bigint;

-- Equipment and fit-out. Written off evenly, month by month.
create table ledger.asset (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  bought_on date not null,
  -- What it cost without the VAT that was claimed back.
  cost_fils bigint not null check (cost_fils > 0),
  vat_fils bigint not null check (vat_fils >= 0),
  -- Expected to be worth this at the end of its life.
  residual_fils bigint not null default 0 check (residual_fils >= 0 and residual_fils < cost_fils),
  months integer not null check (months between 1 and 240),
  paid_from text not null check (paid_from in ('bank', 'petty_cash', 'cash_safe', 'owner_capital', 'owned_before')),
  supplier_name text,
  -- The month its value was already used up to when it was entered. Nothing earlier is booked again.
  booked_from text not null,
  status text not null default 'in_use' check (status in ('in_use', 'sold', 'scrapped')),
  disposed_on date,
  -- Sale only: what the buyer paid, VAT included, and the VAT in it.
  proceeds_fils bigint,
  proceeds_vat_fils bigint,
  sale_number text,
  buyer_name text,
  buyer_trn text,
  buyer_address text,
  unique (company_id, sale_number)
);
select platform.register_table('ledger.asset', 'up');
create index on ledger.asset (company_id, status);

create table ledger.loan (
  id uuid primary key,
  company_id uuid not null,
  lender text not null,
  taken_on date not null,
  principal_fils bigint not null check (principal_fils > 0),
  rate_bp integer not null check (rate_bp between 0 and 10000),
  months integer not null check (months between 1 and 360),
  first_due date not null,
  method text not null check (method in ('equal_payments', 'equal_principal')),
  note text
);
select platform.register_table('ledger.loan', 'up');

create table ledger.instalment (
  id uuid primary key,
  company_id uuid not null,
  loan_id uuid not null references ledger.loan (id),
  number integer not null,
  due_date date not null,
  principal_fils bigint not null check (principal_fils >= 0),
  interest_fils bigint not null check (interest_fils >= 0),
  paid_on date,
  entry_id uuid references ledger.entry (id),
  unique (loan_id, number)
);
select platform.register_table('ledger.instalment', 'up');
create index on ledger.instalment (company_id, due_date) where paid_on is null;
