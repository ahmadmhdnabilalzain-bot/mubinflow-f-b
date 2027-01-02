-- Buffet sittings, cup labels, grinder settings, bags for riders, meal plans and places for a day.
create table segments.buffet_sitting (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  check_id uuid not null,
  tables text not null,
  adults integer not null,
  children integer not null,
  free_children integer not null,
  started_at timestamptz not null,
  ends_at timestamptz not null,
  warn_at timestamptz not null,
  ended_at timestamptz
);
select platform.register_table('segments.buffet_sitting', 'up');
create index on segments.buffet_sitting (branch_id) where ended_at is null;
create index on segments.buffet_sitting (order_id);

create table segments.cup (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  order_number integer not null,
  line_id uuid not null,
  position integer not null,
  of_total integer not null,
  name text,
  drink text not null,
  drink_ar text,
  options text not null,
  options_ar text not null,
  note text,
  created_at timestamptz not null,
  made_at timestamptz,
  unique (company_id, line_id, position)
);
select platform.register_table('segments.cup', 'up');
create index on segments.cup (branch_id) where made_at is null;

create table segments.calibration (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  ingredient_id uuid not null,
  qty integer not null check (qty > 0),
  shots integer not null check (shots > 0),
  at timestamptz not null,
  by_name text not null,
  business_day date not null
);
select platform.register_table('segments.calibration', 'up', true);

create table segments.bag (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  order_number integer not null,
  channel text not null,
  customer text,
  status text not null default 'packing' check (status in ('packing', 'ready', 'handed')),
  lines jsonb not null,
  rider text,
  rider_since timestamptz,
  created_at timestamptz not null,
  handed_at timestamptz,
  unique (company_id, order_id)
);
select platform.register_table('segments.bag', 'up');
create index on segments.bag (branch_id) where status <> 'handed';

-- Shared by every venue of the company: no column called branch_id.
create table segments.meal_account (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  code text not null,
  kind text not null check (kind in ('prepaid', 'company')),
  payer text,
  daily_limit_fils bigint,
  active boolean not null default true,
  unique (company_id, code)
);
select platform.register_table('segments.meal_account', 'both');

create table segments.meal_movement (
  id uuid primary key,
  company_id uuid not null,
  account_id uuid,
  payer text,
  taken_at_branch_id uuid not null,
  kind text not null check (kind in ('top_up', 'meal', 'refund', 'bill_paid')),
  -- Positive adds to what a prepaid holder has, or takes from what an employer owes.
  amount_fils bigint not null,
  payment_id uuid not null,
  check_id uuid,
  at timestamptz not null,
  business_day date not null,
  unique (company_id, payment_id, kind)
);
select platform.register_table('segments.meal_movement', 'both', true);
create index on segments.meal_movement (company_id, account_id);

create table segments.popup (
  id uuid primary key,
  company_id uuid not null,
  -- The branch made for the day. Not called branch_id: head office keeps this list.
  branch_ref uuid not null,
  name text not null,
  day date not null,
  place text not null,
  open boolean not null default true
);
select platform.register_table('segments.popup', 'up');
