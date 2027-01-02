-- Insights: the figures every report and the dashboard are read from.
create schema insights;

-- One per tax invoice and credit note, credit notes with negative amounts. Worked out from the documents on each
-- server, so it does not travel ('none') and can be built again at any time.
create table insights.sale (
  -- The invoice's or credit note's id.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  doc text not null check (doc in ('invoice', 'credit_note')),
  invoice_id uuid not null,
  number text not null,
  business_day date not null,
  issued_at timestamptz not null,
  -- Hour of the day in the UAE, 0 to 23.
  hour smallint not null,
  channel text not null,
  order_id uuid,
  staff_id uuid,
  table_name text,
  covers integer,
  -- The invoice this one took the place of, to correct the buyer. Nothing new was sold or cooked.
  replaces_invoice_id uuid,
  reason text,
  by_name text,
  net_fils bigint not null,
  discount_fils bigint not null,
  service_charge_fils bigint not null,
  municipality_fee_fils bigint not null,
  vat_fils bigint not null,
  rounding_fils bigint not null,
  total_fils bigint not null
);
select platform.register_table('insights.sale', 'none');
create index on insights.sale (company_id, business_day);
create index on insights.sale (company_id, replaces_invoice_id) where replaces_invoice_id is not null;

create table insights.sale_line (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  sale_id uuid not null references insights.sale (id),
  position integer not null,
  business_day date not null,
  channel text not null,
  line_id uuid not null,
  menu_item_id uuid,
  name text not null,
  name_ar text,
  type text not null,
  qty bigint not null,
  gross_fils bigint not null,
  discount_fils bigint not null,
  net_fils bigint not null,
  vat_fils bigint not null,
  vat_category text not null,
  -- This line's share of what its ingredients cost. Filled when the cost is known, which can be later.
  cost_fils bigint not null default 0,
  costed boolean not null default false,
  incomplete boolean not null default false
);
select platform.register_table('insights.sale_line', 'none');
create index on insights.sale_line (company_id, business_day)
  include (branch_id, menu_item_id, channel, type, qty, net_fils, cost_fils, discount_fils);
create index on insights.sale_line (company_id, line_id);
create index on insights.sale_line (sale_id);

-- How a bill was paid, and money given back.
create table insights.tender (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  source_type text not null check (source_type in ('sale', 'refund')),
  source_id uuid not null,
  business_day date not null,
  method text not null,
  -- Negative for money given back.
  amount_fils bigint not null,
  tip_fils bigint not null
);
select platform.register_table('insights.tender', 'none');
create index on insights.tender (company_id, business_day);

-- What was used up: the cost of lines sent to the kitchen, and what came back when a line was cancelled unmade.
create table insights.cost (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  line_id uuid,
  part integer not null default 0,
  menu_item_id uuid,
  channel text,
  cost_fils bigint not null,
  incomplete boolean not null default false
);
select platform.register_table('insights.cost', 'none');
create index on insights.cost (company_id, business_day);
create index on insights.cost (company_id, line_id);

-- The next four are written where the thing happens and travel to the cloud: they are the record, not a copy.
create table insights.void (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  at timestamptz not null,
  order_id uuid not null,
  menu_item_id uuid,
  name text,
  name_ar text,
  qty bigint not null,
  value_fils bigint not null,
  made boolean not null,
  after_bill boolean not null,
  reason text not null,
  channel text not null,
  by_name text
);
select platform.register_table('insights.void', 'up', true);
create index on insights.void (company_id, business_day);

create table insights.bill_print (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  at timestamptz not null,
  order_id uuid not null,
  check_id uuid not null,
  copy integer not null,
  total_fils bigint not null,
  by_name text not null
);
select platform.register_table('insights.bill_print', 'up', true);
create index on insights.bill_print (company_id, business_day);

create table insights.discount (
  -- The discount's id in ordering.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  at timestamptz not null,
  order_id uuid not null,
  kind text not null,
  value integer not null,
  reason text not null,
  by_name text not null,
  approved_by_name text,
  removed boolean not null default false
);
select platform.register_table('insights.discount', 'up');
create index on insights.discount (company_id, business_day);

create table insights.drawer_count (
  -- The shift's id.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  at timestamptz not null,
  staff_id uuid not null,
  expected_fils bigint not null,
  counted_fils bigint not null
);
select platform.register_table('insights.drawer_count', 'up', true);
create index on insights.drawer_count (company_id, business_day);
