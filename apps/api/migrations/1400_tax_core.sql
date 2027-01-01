-- Tax: what a branch must charge, and the legal documents it issues.
create schema tax;

create table tax.fee_profile (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  valid_from date not null,
  service_charge_bp integer not null default 0 check (service_charge_bp between 0 and 10000),
  -- Channels that carry the service charge. Empty means eating in only.
  service_charge_channels text[] not null default '{}',
  municipality_fee_bp integer not null default 0 check (municipality_fee_bp between 0 and 10000),
  fee_on_service_charge boolean not null default false,
  vat_on_fee boolean not null default false,
  price_basis text not null default 'all_inclusive'
    check (price_basis in ('all_inclusive', 'vat_inclusive', 'exclusive')),
  -- Who decided and why. The law is unclear in places, so the answer is kept.
  note text,
  unique (branch_id, valid_from)
);
select platform.register_table('tax.fee_profile', 'both');

-- The front part of document numbers, so two branches or servers never give out the same one.
create table tax.number_series (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null unique,
  prefix text not null,
  unique (company_id, prefix)
);
select platform.register_table('tax.number_series', 'both');

create table tax.invoice (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number text not null,
  kind text not null check (kind in ('simplified', 'full', 'receipt')),
  business_day date not null,
  issued_at timestamptz not null,
  check_id uuid,
  order_id uuid,
  order_number text,
  channel text not null,
  guest_id uuid,
  staff_id uuid,
  table_name text,
  covers integer,
  buyer jsonb,
  -- Who sold, as printed: names, TRN, licence, address. Later changes must not alter old invoices.
  seller jsonb not null,
  fee_profile jsonb not null,
  vat_breakdown jsonb not null,
  payments jsonb not null,
  net_fils integer not null,
  discount_fils integer not null,
  service_charge_fils integer not null,
  municipality_fee_fils integer not null,
  vat_fils integer not null,
  rounding_fils integer not null,
  total_fils integer not null,
  unique (company_id, number),
  unique (check_id),
  check (total_fils = net_fils + service_charge_fils + municipality_fee_fils + vat_fils + rounding_fils)
);
select platform.register_table('tax.invoice', 'up', true);
create index on tax.invoice (company_id, branch_id, business_day);
create index on tax.invoice (order_id);
create index on tax.invoice (guest_id) where guest_id is not null;

create table tax.invoice_line (
  id uuid primary key,
  company_id uuid not null,
  invoice_id uuid not null references tax.invoice (id),
  position integer not null,
  line_id uuid not null,
  menu_item_id uuid,
  name text not null,
  name_ar text,
  type text not null,
  qty bigint not null,
  sold_by text not null,
  unit_price_fils integer not null,
  options jsonb not null,
  gross_fils integer not null,
  discount_fils integer not null,
  amount_fils integer not null,
  net_fils integer not null,
  vat_fils integer not null,
  vat_category text not null,
  chargeable boolean not null
);
select platform.register_table('tax.invoice_line', 'up', true);
create index on tax.invoice_line (invoice_id);
create index on tax.invoice_line (company_id, menu_item_id);

create table tax.credit_note (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number text not null,
  invoice_id uuid not null references tax.invoice (id),
  business_day date not null,
  issued_at timestamptz not null,
  reason text not null,
  staff_id uuid,
  vat_breakdown jsonb not null,
  net_fils integer not null,
  discount_fils integer not null,
  service_charge_fils integer not null,
  municipality_fee_fils integer not null,
  vat_fils integer not null,
  rounding_fils integer not null,
  total_fils integer not null,
  unique (company_id, number),
  check (total_fils = net_fils + service_charge_fils + municipality_fee_fils + vat_fils + rounding_fils)
);
select platform.register_table('tax.credit_note', 'up', true);
create index on tax.credit_note (invoice_id);

create table tax.credit_note_line (
  id uuid primary key,
  company_id uuid not null,
  credit_note_id uuid not null references tax.credit_note (id),
  invoice_line_id uuid not null references tax.invoice_line (id),
  position integer not null,
  qty bigint not null,
  gross_fils integer not null,
  discount_fils integer not null,
  amount_fils integer not null,
  net_fils integer not null,
  vat_fils integer not null
);
select platform.register_table('tax.credit_note_line', 'up', true);
create index on tax.credit_note_line (credit_note_id);
