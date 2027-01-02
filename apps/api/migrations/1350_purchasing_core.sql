-- Purchasing: suppliers, orders, deliveries, bills and credits.
create schema purchasing;

create table purchasing.supplier (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  trn text,
  licence_no text,
  licence_expires_on date,
  terms_days integer not null default 30,
  delivery_days integer[] not null default '{}',
  lead_days integer not null default 2,
  min_order_fils bigint not null default 0,
  contact_name text,
  phone text,
  email text,
  status text not null default 'active' check (status in ('active', 'archived'))
);
select platform.register_table('purchasing.supplier', 'both');
-- Not unique: two servers can add the same name while apart, and neither row may get stuck. The use case refuses it.
create index on purchasing.supplier (company_id, lower(name));

-- Every price ever agreed. The newest per ingredient and pack is the price list.
create table purchasing.price (
  id uuid primary key,
  company_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  ingredient_id uuid not null,
  pack_name text not null,
  pack_qty bigint not null check (pack_qty > 0),
  price_fils bigint not null check (price_fils >= 0),
  valid_from date not null,
  recorded_at timestamptz not null
);
select platform.register_table('purchasing.price', 'both', true);
create index on purchasing.price (supplier_id, ingredient_id, recorded_at desc);

create table purchasing.order (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number bigint not null,
  supplier_id uuid not null references purchasing.supplier (id),
  status text not null check (status in ('awaiting_approval', 'approved', 'sent', 'partly_received', 'received', 'cancelled')),
  expected_on date,
  note text,
  total_fils bigint not null,
  approved_by uuid
);
select platform.register_table('purchasing.order', 'up');
create index on purchasing.order (branch_id, created_at desc);

create table purchasing.order_line (
  id uuid primary key,
  company_id uuid not null,
  order_id uuid not null references purchasing.order (id) on delete cascade,
  ingredient_id uuid not null,
  ingredient_name text not null,
  ingredient_name_ar text,
  pack_name text not null,
  pack_qty bigint not null,
  packs bigint not null,
  price_fils bigint not null,
  position integer not null default 0
);
select platform.register_table('purchasing.order_line', 'up');
create index on purchasing.order_line (order_id);

create table purchasing.receipt (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number bigint not null,
  supplier_id uuid not null references purchasing.supplier (id),
  order_id uuid references purchasing.order (id),
  reference text,
  photo_file_id uuid,
  note text,
  received_on date not null,
  value_fils bigint not null,
  received_by_name text
);
select platform.register_table('purchasing.receipt', 'up', true);
create index on purchasing.receipt (branch_id, received_on desc);

create table purchasing.receipt_line (
  id uuid primary key,
  company_id uuid not null,
  receipt_id uuid not null references purchasing.receipt (id),
  order_line_id uuid references purchasing.order_line (id),
  ingredient_id uuid not null,
  ingredient_name text not null,
  ingredient_name_ar text,
  pack_name text not null,
  pack_qty bigint not null,
  packs bigint not null,
  price_fils bigint not null,
  value_fils bigint not null,
  batch_code text,
  expires_on date,
  temperature_tenth_c integer,
  refused_packs bigint not null default 0,
  refuse_reason text,
  position integer not null default 0
);
select platform.register_table('purchasing.receipt_line', 'up', true);
create index on purchasing.receipt_line (receipt_id);
create index on purchasing.receipt_line (order_line_id);

create table purchasing.bill (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  number text not null,
  -- The number without spaces and in capitals, so the same bill is not entered twice.
  number_key text not null,
  date date not null,
  due_date date not null,
  file_id uuid,
  note text,
  net_fils bigint not null,
  vat_fils bigint not null,
  total_fils bigint not null,
  recoverable_vat_fils bigint not null,
  unique (company_id, branch_id, supplier_id, number_key)
);
select platform.register_table('purchasing.bill', 'up', true);
create index on purchasing.bill (branch_id, date desc);

create table purchasing.bill_line (
  id uuid primary key,
  company_id uuid not null,
  bill_id uuid not null references purchasing.bill (id),
  account text not null,
  description text not null,
  ingredient_id uuid,
  qty bigint,
  net_fils bigint not null,
  vat_fils bigint not null,
  claim_vat boolean not null,
  receipt_line_id uuid references purchasing.receipt_line (id),
  position integer not null default 0
);
select platform.register_table('purchasing.bill_line', 'up', true);
create index on purchasing.bill_line (bill_id);
-- A delivery line can be billed only once.
create unique index on purchasing.bill_line (receipt_line_id) where receipt_line_id is not null;

create table purchasing.credit (
  id uuid primary key,
  company_id uuid not null,
  bill_id uuid not null references purchasing.bill (id),
  supplier_id uuid not null,
  number text not null,
  date date not null,
  reason text not null,
  net_fils bigint not null,
  vat_fils bigint not null,
  total_fils bigint not null,
  unique (bill_id, number)
);
select platform.register_table('purchasing.credit', 'up', true);

create table purchasing.credit_line (
  id uuid primary key,
  company_id uuid not null,
  credit_id uuid not null references purchasing.credit (id),
  bill_line_id uuid not null references purchasing.bill_line (id),
  net_fils bigint not null,
  vat_fils bigint not null,
  returned_qty bigint not null default 0
);
select platform.register_table('purchasing.credit_line', 'up', true);

create table purchasing.payment (
  id uuid primary key,
  company_id uuid not null,
  bill_id uuid not null references purchasing.bill (id),
  payment_id uuid not null,
  date date not null,
  -- Negative when the payment is taken back, such as a cheque that bounced.
  amount_fils bigint not null
);
select platform.register_table('purchasing.payment', 'up', true);
-- One payment and one reversal of it for each bill.
create unique index on purchasing.payment (payment_id, bill_id, (amount_fils < 0));
