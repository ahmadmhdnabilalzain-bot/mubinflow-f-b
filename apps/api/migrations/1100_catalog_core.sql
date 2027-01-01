-- Catalog: what is sold, for how much, when and where.
create schema catalog;

create table catalog.menu (
  id uuid primary key,
  company_id uuid not null,
  brand_id uuid not null,
  name text not null,
  name_ar text,
  -- Empty means every channel, null means every branch.
  channels text[] not null default '{}',
  branch_ids uuid[],
  schedule jsonb,
  position integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'live', 'archived'))
);
select platform.register_table('catalog.menu', 'both');

create table catalog.section (
  id uuid primary key,
  company_id uuid not null,
  menu_id uuid not null references catalog.menu (id) on delete cascade,
  name text not null,
  name_ar text,
  position integer not null default 0
);
select platform.register_table('catalog.section', 'both');
create index on catalog.section (menu_id);

create table catalog.item (
  id uuid primary key,
  company_id uuid not null,
  brand_id uuid not null,
  name text not null,
  name_ar text,
  description text,
  description_ar text,
  type text not null default 'food' check (type in ('food', 'drink', 'alcohol', 'shisha', 'retail', 'service')),
  sold_by text not null default 'portion' check (sold_by in ('portion', 'weight', 'open')),
  -- Per portion, or per kilogram when sold by weight.
  price_fils integer not null check (price_fils >= 0),
  vat_category text not null default 'S' check (vat_category in ('S', 'Z', 'E', 'O')),
  prep_area text not null default 'kitchen',
  image_file_id uuid,
  allergens text[] not null default '{}',
  -- Someone confirmed the allergens. Needed before the item can be shown to guests.
  allergens_confirmed boolean not null default false,
  diets text[] not null default '{}',
  -- Plain words for what is in it, such as onion. Matched with what guests avoid.
  tags text[] not null default '{}',
  contains_alcohol boolean not null default false,
  contains_pork boolean not null default false,
  min_age integer,
  calories integer,
  prep_minutes integer,
  barcode text,
  sku text,
  -- The dish library entry it was copied from.
  library_key text,
  status text not null default 'active' check (status in ('active', 'archived')),
  unique nulls not distinct (company_id, sku, id)
);
select platform.register_table('catalog.item', 'both');
create index on catalog.item (company_id, brand_id);
create unique index on catalog.item (company_id, barcode) where barcode is not null and status = 'active';

create table catalog.section_item (
  id uuid primary key,
  company_id uuid not null,
  section_id uuid not null references catalog.section (id) on delete cascade,
  item_id uuid not null references catalog.item (id) on delete cascade,
  position integer not null default 0,
  unique (section_id, item_id)
);
select platform.register_table('catalog.section_item', 'both');

-- Groups of options are shared between items, for example "Milk" on every coffee.
create table catalog.option_group (
  id uuid primary key,
  company_id uuid not null,
  kind text not null check (kind in ('size', 'choice', 'extra', 'remove')),
  name text not null,
  name_ar text,
  min_choices integer not null default 0 check (min_choices >= 0),
  max_choices integer not null default 1,
  check (max_choices >= min_choices and max_choices >= 1),
  check (kind <> 'size' or (min_choices = 1 and max_choices = 1))
);
select platform.register_table('catalog.option_group', 'both');

create table catalog.option (
  id uuid primary key,
  company_id uuid not null,
  group_id uuid not null references catalog.option_group (id) on delete cascade,
  name text not null,
  name_ar text,
  price_fils integer not null default 0,
  is_default boolean not null default false,
  max_qty integer not null default 1 check (max_qty >= 1),
  adds_allergens text[] not null default '{}',
  removes_allergens text[] not null default '{}',
  removes_tag text,
  calories integer,
  position integer not null default 0,
  status text not null default 'active' check (status in ('active', 'archived'))
);
select platform.register_table('catalog.option', 'both');
create index on catalog.option (group_id);

create table catalog.item_option_group (
  id uuid primary key,
  company_id uuid not null,
  item_id uuid not null references catalog.item (id) on delete cascade,
  group_id uuid not null references catalog.option_group (id) on delete cascade,
  position integer not null default 0,
  unique (item_id, group_id)
);
select platform.register_table('catalog.item_option_group', 'both');

-- Set menus: steps such as "Starter" with the items to choose from. The set itself is an item.
create table catalog.combo_step (
  id uuid primary key,
  company_id uuid not null,
  item_id uuid not null references catalog.item (id) on delete cascade,
  name text not null,
  name_ar text,
  min_choices integer not null default 1,
  max_choices integer not null default 1,
  position integer not null default 0,
  check (max_choices >= min_choices and max_choices >= 1)
);
select platform.register_table('catalog.combo_step', 'both');
create table catalog.combo_choice (
  id uuid primary key,
  company_id uuid not null,
  step_id uuid not null references catalog.combo_step (id) on delete cascade,
  item_id uuid not null references catalog.item (id) on delete cascade,
  surcharge_fils integer not null default 0,
  position integer not null default 0,
  unique (step_id, item_id)
);
select platform.register_table('catalog.combo_choice', 'both');

-- Prices that differ by branch, channel or time. Happy hour is one of these.
create table catalog.price_rule (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  -- What it covers: single items, whole sections, or every item of a type. At least one is set.
  item_ids uuid[] not null default '{}',
  section_ids uuid[] not null default '{}',
  item_types text[] not null default '{}',
  branch_ids uuid[],
  channels text[] not null default '{}',
  schedule jsonb,
  kind text not null check (kind in ('fixed', 'percent_off', 'amount_off', 'percent_up')),
  -- fils for fixed and amount_off, basis points for the percentages
  value integer not null check (value >= 0),
  -- The highest wins. Rules never add up.
  priority integer not null default 0,
  status text not null default 'active' check (status in ('active', 'archived')),
  check (cardinality(item_ids) + cardinality(section_ids) + cardinality(item_types) > 0)
);
select platform.register_table('catalog.price_rule', 'both');

-- Sold out and countdowns, per branch. No row means available.
create table catalog.availability (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid,
  option_id uuid,
  sold_out boolean not null default false,
  -- Portions left. Counted down by sales, null when not counting.
  remaining integer check (remaining >= 0),
  -- Comes back by itself at this moment.
  until timestamptz,
  -- kitchen: set by a person. stock: set because an ingredient ran out.
  reason text not null default 'kitchen' check (reason in ('kitchen', 'stock')),
  check ((item_id is null) <> (option_id is null)),
  unique nulls not distinct (branch_id, item_id, option_id)
);
select platform.register_table('catalog.availability', 'both');
