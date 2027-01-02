-- Ordering: orders, their lines, checks, kitchen stations and tickets.
create schema ordering;

-- A GLOSSARY "Order". Named guest_order because order is a reserved word in SQL.
create table ordering.guest_order (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- Starts at 1 each business day, so it can be called out.
  number integer not null,
  business_day date not null,
  channel text not null,
  status text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  covers integer check (covers > 0),
  -- The names guests signed their own lines and notes with, so that they can be taken out again.
  signed_by text[] not null default '{}',
  customer_name text,
  phone text,
  address text,
  due_at timestamptz,
  note text,
  allergies text[] not null default '{}',
  guest_id uuid,
  reservation_id uuid,
  waiter_id uuid,
  waiter_name text,
  -- The charges as they were when the order opened. A change at midnight never alters a table that is eating.
  fee_profile jsonb not null,
  opened_at timestamptz not null,
  closed_at timestamptz,
  last_visit_at timestamptz not null,
  bill_asked_at timestamptz,
  bill_printed_at timestamptz,
  changed_after_bill boolean not null default false,
  unique (branch_id, reservation_id)
);
-- Not unique: when the cloud takes a Branch over from a lost server, that server may still hand in orders with
-- numbers the cloud has given out again. The number is only for calling out.
create index on ordering.guest_order (branch_id, business_day, number);
select platform.register_table('ordering.guest_order', 'up');
create index on ordering.guest_order (company_id, branch_id, status);
create index on ordering.guest_order (company_id, branch_id, business_day);
create index on ordering.guest_order (guest_id) where guest_id is not null;

create table ordering.order_table (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references ordering.guest_order (id),
  table_id uuid not null,
  released_at timestamptz
);
select platform.register_table('ordering.order_table', 'up');
create index on ordering.order_table (order_id);
-- One open order per table, whatever two phones do at the same moment.
create unique index on ordering.order_table (branch_id, table_id) where released_at is null;

create table ordering.order_line (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references ordering.guest_order (id),
  position integer not null,
  menu_item_id uuid not null,
  name text not null,
  name_ar text,
  item_type text not null,
  prep_area text not null,
  sold_by text not null,
  qty bigint not null check (qty > 0),
  unit_price_fils integer not null,
  options jsonb not null default '[]',
  -- Dishes of a set menu, each with its own station.
  parts jsonb not null default '[]',
  gross_fils integer not null,
  vat_category text not null,
  allergens text[] not null default '{}',
  contains_alcohol boolean not null default false,
  min_age integer,
  prep_minutes integer,
  seat integer,
  course integer not null default 0 check (course between 0 and 3),
  note text,
  leave_out text[] not null default '{}',
  state text not null check (state in ('draft', 'pending', 'sent', 'removed', 'cancelled')),
  allergy_conflicts text[] not null default '{}',
  allergy_confirmed_by text,
  added_by text not null,
  sent_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by text,
  cancel_reason text,
  made boolean
);
select platform.register_table('ordering.order_line', 'up');
create index on ordering.order_line (order_id);
create index on ordering.order_line (company_id, branch_id, sent_at);

create table ordering.discount (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references ordering.guest_order (id),
  line_id uuid references ordering.order_line (id),
  kind text not null check (kind in ('percent', 'amount', 'free')),
  value integer not null check (value >= 0),
  reason text not null,
  given_by text not null,
  approved_by uuid,
  approved_by_name text,
  removed_at timestamptz,
  removed_by text
);
select platform.register_table('ordering.discount', 'up');
create index on ordering.discount (order_id);
create unique index on ordering.discount (order_id, line_id) nulls not distinct where removed_at is null;

-- A GLOSSARY "Check". "rest" holds whatever was not split off.
create table ordering.guest_check (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references ordering.guest_order (id),
  number integer not null,
  rest boolean not null default false,
  status text not null default 'open' check (status in ('open', 'paid', 'void')),
  buyer jsonb,
  bill_prints integer not null default 0,
  bill_printed_at timestamptz,
  rounding_fils integer not null default 0,
  total_fils integer,
  invoice_id uuid,
  invoice_number text,
  closed_at timestamptz,
  unique (order_id, number)
);
select platform.register_table('ordering.guest_check', 'up');
create index on ordering.guest_check (order_id);
create unique index on ordering.guest_check (order_id) where rest and status = 'open';

-- The share of a line that a check carries, fixed when the check is split off or paid.
create table ordering.check_item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  check_id uuid not null references ordering.guest_check (id),
  line_id uuid not null references ordering.order_line (id),
  qty bigint not null,
  gross_fils integer not null,
  discount_fils integer not null,
  order_discount_fils integer not null,
  amount_fils integer not null,
  unique (check_id, line_id)
);
select platform.register_table('ordering.check_item', 'up');

create table ordering.check_payment (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  check_id uuid not null references ordering.guest_check (id),
  payment_id uuid not null,
  method text not null,
  amount_fils integer not null check (amount_fils >= 0),
  tip_fils integer not null default 0,
  paid_at timestamptz not null,
  unique (branch_id, payment_id)
);
select platform.register_table('ordering.check_payment', 'up', true);
create index on ordering.check_payment (check_id);

create table ordering.station (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  name_ar text,
  areas text[] not null default '{}',
  -- For the printing package.
  printer text,
  backup_printer text,
  position integer not null default 0,
  archived_at timestamptz
);
select platform.register_table('ordering.station', 'up');
create index on ordering.station (company_id, branch_id);

create table ordering.ticket (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references ordering.guest_order (id),
  -- Empty while the branch has no stations of its own: one kitchen for everything.
  station_id uuid,
  course integer not null default 0,
  state text not null check (state in ('held', 'new', 'preparing', 'ready', 'served')),
  rush boolean not null default false,
  recalled boolean not null default false,
  prep_minutes integer,
  sent_at timestamptz not null,
  -- A held ticket fires by itself at this moment.
  release_at timestamptz,
  fired_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  started_by text
);
select platform.register_table('ordering.ticket', 'up');
create index on ordering.ticket (order_id);
create index on ordering.ticket (company_id, branch_id, state) where state <> 'served';
create index on ordering.ticket (company_id, branch_id, served_at);
create index on ordering.ticket (company_id, release_at) where state = 'held';

create table ordering.ticket_line (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  ticket_id uuid not null references ordering.ticket (id),
  line_id uuid not null references ordering.order_line (id),
  position integer not null,
  name text not null,
  name_ar text,
  set_name text,
  options jsonb not null default '[]',
  ready_at timestamptz,
  cancelled_at timestamptz
);
select platform.register_table('ordering.ticket_line', 'up');
create index on ordering.ticket_line (ticket_id);
create index on ordering.ticket_line (line_id);

create table ordering.reason (
  id uuid primary key,
  company_id uuid not null,
  kind text not null check (kind in ('cancel', 'discount')),
  name text not null,
  name_ar text,
  position integer not null default 0,
  archived_at timestamptz
);
select platform.register_table('ordering.reason', 'both');
