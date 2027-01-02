-- Couriers of other companies: who may be called, each booking, and their invoices as they were checked.
create table channels.courier (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  provider text not null check (provider in ('practice')),
  -- Called by itself when no driver of our own is free.
  auto boolean not null default false,
  active boolean not null default true
);
select platform.register_table('channels.courier', 'both');
create index on channels.courier (company_id, branch_id);

create table channels.courier_job (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  courier_id uuid not null references channels.courier (id),
  order_id uuid not null,
  order_number integer not null,
  -- The courier's own number for the booking: what their invoice names.
  reference text not null,
  state text not null check (state in ('booked', 'rider_assigned', 'picked_up', 'delivered', 'cancelled', 'failed')),
  quoted_fils integer not null check (quoted_fils >= 0),
  cost_fils integer not null check (cost_fils >= 0),
  tracking_url text,
  rider jsonb,
  proof jsonb,
  -- The sale without VAT and what its food cost, as they were when it was booked.
  sales_fils integer not null,
  food_fils integer not null,
  cost_incomplete boolean not null,
  business_day date not null,
  booked_at timestamptz not null,
  closed_at timestamptz
);
select platform.register_table('channels.courier_job', 'up');
create index on channels.courier_job (company_id, branch_id, business_day);
create unique index on channels.courier_job (branch_id, order_id) where state not in ('cancelled', 'failed');

create table channels.courier_invoice (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  courier_id uuid not null references channels.courier (id),
  number text not null,
  -- [{reference, billedFils}]
  lines jsonb not null,
  checked_by uuid,
  checked_at timestamptz not null,
  unique (company_id, branch_id, courier_id, number)
);
select platform.register_table('channels.courier_invoice', 'both', true);
