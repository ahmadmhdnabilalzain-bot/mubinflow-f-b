-- The menu follows the stock. What stock last said about each dish and option of a branch: worked out by every server
-- for itself from its own copy of the stock, so it is not synchronised.
create table catalog.stock_state (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid,
  option_id uuid,
  -- Whole portions that can still be made. Null: stock does not limit it.
  portions integer,
  portions_packed integer,
  -- The ingredient that limits it: name, nameAr, qty in milli base units, baseUnit.
  short jsonb,
  -- A figure is negative or was never counted, so it was left out and somebody should count.
  count_needed boolean not null default false,
  -- The last delivery or count of what it is made of. A person's "we do have it" holds until the next one.
  fresh_at timestamptz,
  -- Waiting for a person to agree before it leaves the menu.
  asked boolean not null default false,
  agreed boolean not null default false,
  at timestamptz not null,
  check ((item_id is null) <> (option_id is null)),
  unique nulls not distinct (branch_id, item_id, option_id)
);
select platform.register_table('catalog.stock_state', 'none');

-- Dishes that never follow the stock.
create table catalog.stock_never (
  id uuid primary key,
  company_id uuid not null,
  item_id uuid not null,
  unique (company_id, item_id)
);
select platform.register_table('catalog.stock_never', 'both');

-- When a dish went and came back, and why: for staff, and later for what was lost.
create table catalog.stock_outage (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid,
  option_id uuid,
  went_at timestamptz not null,
  came_at timestamptz,
  short jsonb
);
select platform.register_table('catalog.stock_outage', 'up');
create index on catalog.stock_outage (branch_id, item_id, option_id) where came_at is null;

-- "We do have it": said by a person while stock said otherwise.
alter table catalog.availability add column have_it_since timestamptz;
