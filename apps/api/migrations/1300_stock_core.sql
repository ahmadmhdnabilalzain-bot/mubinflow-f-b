-- Stock: ingredients, recipes, movements, counts and transfers.
create schema stock;

create table stock.ingredient (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  category text not null default 'other',
  base_unit text not null check (base_unit in ('g', 'ml', 'pc')),
  kind text not null default 'bought' check (kind in ('bought', 'prepared')),
  stocked boolean not null default false,
  usable_bp integer not null default 10000 check (usable_bp between 1 and 10000),
  allergens text[] not null default '{}',
  density_mg_per_ml integer,
  storage text not null default 'ambient' check (storage in ('ambient', 'chilled', 'frozen')),
  shelf_life_days integer,
  bottle_qty bigint,
  plastic_item text,
  recycled boolean not null default false,
  status text not null default 'active' check (status in ('active', 'archived'))
);
select platform.register_table('stock.ingredient', 'both');
-- Not unique: two servers can add the same name while apart, and neither row may get stuck. The use case refuses it.
create index on stock.ingredient (company_id, lower(name));

create table stock.pack (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id) on delete cascade,
  name text not null,
  qty bigint not null check (qty > 0),
  position integer not null default 0
);
select platform.register_table('stock.pack', 'both');
create index on stock.pack (ingredient_id);

create table stock.place (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  name_ar text,
  position integer not null default 0
);
select platform.register_table('stock.place', 'up');

-- What one branch wants to know about one ingredient.
create table stock.branch_ingredient (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id) on delete cascade,
  reorder_qty bigint check (reorder_qty >= 0),
  place_id uuid references stock.place (id),
  lead_days integer not null default 2,
  unique (branch_id, ingredient_id)
);
select platform.register_table('stock.branch_ingredient', 'up');

create table stock.batch (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id),
  code text,
  expires_on date,
  received_on date not null
);
select platform.register_table('stock.batch', 'up', true);
create index on stock.batch (branch_id, ingredient_id);

-- Every change of stock. Only added to.
create table stock.movement (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  place_id uuid not null references stock.place (id),
  ingredient_id uuid not null references stock.ingredient (id),
  batch_id uuid references stock.batch (id),
  kind text not null check (kind in ('opening', 'receipt', 'return', 'sale', 'sale_reversed', 'count', 'waste',
    'staff_meal', 'production_in', 'production_out', 'transfer_in', 'transfer_out')),
  qty bigint not null,
  -- Signed, millionths of a dirham, at the cost of that moment.
  value_micro bigint not null default 0,
  -- What caused it: an order line, a delivery, a count. Together with line_key it makes a repeat harmless.
  source_id uuid not null,
  line_key text not null default '',
  business_day date not null,
  at timestamptz not null,
  note text
);
select platform.register_table('stock.movement', 'up', true);
create unique index on stock.movement (source_id, kind, line_key, ingredient_id, place_id, batch_id) nulls not distinct;
create index on stock.movement (branch_id, ingredient_id, at desc);
create index on stock.movement (branch_id, business_day);

-- Totals, worked out from the movements. Never written by anything else.
create table stock.level (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  place_id uuid not null,
  ingredient_id uuid not null,
  batch_id uuid,
  qty bigint not null,
  unique nulls not distinct (branch_id, ingredient_id, place_id, batch_id)
);
select platform.register_table('stock.level', 'none');

create function stock.add_to_level() returns trigger language plpgsql as $$
begin
  insert into stock.level (id, company_id, branch_id, place_id, ingredient_id, batch_id, qty)
  values (platform.stable_id('level', new.branch_id::text, new.place_id::text, new.ingredient_id::text, coalesce(new.batch_id::text, '')),
          new.company_id, new.branch_id, new.place_id, new.ingredient_id, new.batch_id, new.qty)
  -- On the id, which comes from the same four columns: two inserts at the same instant then wait for each other.
  on conflict (id) do update set qty = level.qty + excluded.qty;
  return null;
end $$;
create trigger add_to_level after insert on stock.movement for each row execute function stock.add_to_level();

-- What was paid for an ingredient, from supplier bills and opening stock.
create table stock.price (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id),
  date date not null,
  net_fils bigint not null,
  qty bigint not null check (qty > 0),
  supplier_id uuid,
  supplier_name text,
  source text not null check (source in ('bill', 'opening')),
  source_id uuid not null,
  line_key text not null default '',
  -- The delivery the bill covers, when it is known: its goods may not be counted into stock yet.
  receipt_id uuid,
  unique (source_id, line_key)
);
select platform.register_table('stock.price', 'both', true);
create index on stock.price (ingredient_id, date desc);

-- The moving weighted average, kept as bills arrive so changing the method back and forth stays possible.
-- Worked out by one server only: the cloud, or a venue that has none.
create table stock.average (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id) on delete cascade,
  unit_cost_micro bigint not null,
  unique (ingredient_id)
);
select platform.register_table('stock.average', 'both');

-- Which prices are already in the average, so that a price counts once however often it is looked at.
create table stock.averaged (
  id uuid primary key,
  company_id uuid not null,
  price_id uuid not null references stock.price (id),
  unique (price_id)
);
select platform.register_table('stock.averaged', 'none', true);

create table stock.recipe_version (
  id uuid primary key,
  company_id uuid not null,
  kind text not null check (kind in ('item', 'option', 'prep')),
  -- A menu item, an option, or a prepared ingredient.
  target_id uuid not null,
  version integer not null,
  output_qty bigint not null check (output_qty > 0),
  scale_bp integer not null default 10000,
  method text,
  lines jsonb not null
);
select platform.register_table('stock.recipe_version', 'both', true);
-- Not unique: the cloud and a venue can both change a recipe while apart. Both stay, the later one is current.
create index on stock.recipe_version (kind, target_id, version desc, id desc);

-- One row for every order line sent to the kitchen, with its cost frozen.
create table stock.sale_line (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  line_id uuid not null,
  -- A set is stored as itself (0) and each dish in it, counted from 1.
  part integer not null default 0,
  order_id uuid not null,
  menu_item_id uuid,
  qty bigint not null,
  channel text not null,
  business_day date not null,
  cost_fils bigint not null,
  incomplete boolean not null default false,
  has_recipe boolean not null,
  unique (line_id, part)
);
select platform.register_table('stock.sale_line', 'up', true);
create index on stock.sale_line (branch_id, business_day);

create table stock.sale_void (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  line_id uuid not null,
  part integer not null default 0,
  event_id uuid not null,
  qty bigint not null,
  made boolean not null,
  -- False when the void arrived before the kitchen send and was taken off there instead.
  applied boolean not null,
  unique (event_id)
);
select platform.register_table('stock.sale_void', 'up', true);
create index on stock.sale_void (line_id);

create table stock.count (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('full', 'daily', 'place')),
  status text not null default 'open' check (status in ('open', 'submitted', 'approved', 'cancelled')),
  started_by uuid,
  started_by_name text
);
select platform.register_table('stock.count', 'up');

create table stock.count_line (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  count_id uuid not null references stock.count (id) on delete cascade,
  ingredient_id uuid not null references stock.ingredient (id),
  place_id uuid not null references stock.place (id),
  counted_qty bigint,
  -- What the books said at the moment it was counted, so sales during the count do not distort it.
  expected_qty bigint,
  counted_by_name text,
  unique (count_id, ingredient_id, place_id)
);
select platform.register_table('stock.count_line', 'up');

-- Waste, staff meals and preparation, as the people recorded them.
create table stock.log (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  at timestamptz not null,
  kind text not null check (kind in ('waste', 'staff_meal', 'production')),
  ingredient_id uuid references stock.ingredient (id),
  menu_item_id uuid,
  qty bigint not null,
  reason text,
  note text,
  photo_file_id uuid,
  by_name text,
  value_micro bigint not null
);
select platform.register_table('stock.log', 'up', true);
create index on stock.log (branch_id, at desc);

create table stock.transfer (
  id uuid primary key,
  company_id uuid not null,
  number bigint not null,
  from_branch_id uuid not null,
  to_branch_id uuid not null,
  status text not null check (status in ('requested', 'sent', 'received', 'cancelled')),
  note text,
  check (from_branch_id <> to_branch_id)
);
select platform.register_table('stock.transfer', 'both');

create table stock.transfer_line (
  id uuid primary key,
  company_id uuid not null,
  transfer_id uuid not null references stock.transfer (id) on delete cascade,
  ingredient_id uuid not null references stock.ingredient (id),
  requested_qty bigint,
  sent_qty bigint,
  received_qty bigint,
  -- Cost of one base unit when it left, used when it arrives.
  unit_cost_micro bigint,
  unique (transfer_id, ingredient_id)
);
select platform.register_table('stock.transfer_line', 'both');
