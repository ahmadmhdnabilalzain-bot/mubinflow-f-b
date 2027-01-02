-- Purchases with claimable VAT, as the other modules announce them. The return is built from these and from invoices.
create table tax.purchase (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  source_type text not null check (source_type in ('bill', 'supplier_credit', 'expense')),
  source_id uuid not null,
  number text not null,
  date date not null,
  party text,
  net_fils bigint not null,
  vat_fils bigint not null,
  recoverable_vat_fils bigint not null,
  unique (company_id, source_type, source_id)
);
select platform.register_table('tax.purchase', 'up', true);
create index on tax.purchase (company_id, date);

-- Cash paid towards a supplier bill, for the large-cash-purchase rule.
create table tax.cash_payment (
  id uuid primary key,
  company_id uuid not null,
  source_id uuid not null,
  payment_id uuid not null,
  date date not null,
  amount_fils bigint not null,
  unique (company_id, payment_id, source_id)
);
select platform.register_table('tax.cash_payment', 'up', true);

create table tax.vat_return (
  id uuid primary key,
  company_id uuid not null,
  period_from date not null,
  period_to date not null,
  filed_at timestamptz not null,
  filed_by uuid,
  reference text,
  snapshot jsonb not null,
  net_fils bigint not null,
  unique (company_id, period_from),
  check (period_to >= period_from)
);
select platform.register_table('tax.vat_return', 'up', true);

-- Each document is declared in exactly one return.
create table tax.vat_return_item (
  id uuid primary key,
  company_id uuid not null,
  vat_return_id uuid not null references tax.vat_return (id),
  source_type text not null,
  source_id uuid not null,
  unique (company_id, source_type, source_id)
);
select platform.register_table('tax.vat_return_item', 'up', true);

create table tax.einvoice (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  document_type text not null check (document_type in ('invoice', 'credit_note')),
  document_id uuid not null,
  invoice_id uuid not null,
  number text not null,
  buyer_name text not null,
  total_fils bigint not null,
  state text not null check (state in ('incomplete', 'waiting', 'sent', 'accepted', 'rejected', 'failed')),
  problems jsonb not null default '[]',
  data jsonb,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null,
  sent_at timestamptz,
  due_by date not null,
  provider_id text,
  unique (company_id, document_type, document_id)
);
select platform.register_table('tax.einvoice', 'up');
create index on tax.einvoice (company_id, state, next_attempt_at);
-- What was sent to the authority's system is a tax record: it is never removed.
revoke delete on tax.einvoice from mubinflow_app;

create table tax.incoming_einvoice (
  id uuid primary key,
  company_id uuid not null,
  provider_id text not null,
  supplier_name text not null,
  supplier_trn text,
  number text not null,
  date date not null,
  net_fils bigint not null,
  vat_fils bigint not null,
  total_fils bigint not null,
  data jsonb not null,
  status text not null default 'new' check (status in ('new', 'used')),
  used_by uuid,
  received_at timestamptz not null,
  unique (company_id, provider_id)
);
select platform.register_table('tax.incoming_einvoice', 'up');
revoke delete on tax.incoming_einvoice from mubinflow_app;
