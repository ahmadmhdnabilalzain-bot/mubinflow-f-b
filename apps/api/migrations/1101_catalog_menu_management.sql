-- Catalog: what an owner needs to run the menu day to day.

-- A central menu with local exceptions: branches where this item is not offered at all.
alter table catalog.item add column not_in_branches uuid[] not null default '{}';

alter table catalog.option_group add column status text not null default 'active' check (status in ('active', 'archived'));

-- Where each menu picture came from. Delivery apps refuse AI pictures.
create table catalog.picture (
  id uuid primary key,
  company_id uuid not null,
  file_id uuid not null,
  origin text not null check (origin in ('own', 'licensed', 'ai')),
  credit text,
  unique (company_id, file_id)
);
select platform.register_table('catalog.picture', 'both');

-- Every change of a usual price, kept for good.
create table catalog.price_change (
  id uuid primary key,
  company_id uuid not null,
  item_id uuid not null,
  option_id uuid,
  -- Names as they were at the time.
  item_name text not null,
  option_name text,
  old_fils integer,
  new_fils integer not null,
  at timestamptz not null,
  by_name text not null,
  source text not null check (source in ('edit', 'bulk', 'import'))
);
select platform.register_table('catalog.price_change', 'both', true);
create index on catalog.price_change (company_id, at desc);
create index on catalog.price_change (company_id, item_id);

-- What stock last said about an item in a branch, one row per ingredient. The item is sold out by stock while any
-- row says out. Kept apart from what people switch by hand, so neither undoes the other. "at" is when it was said,
-- so a late delivery of an older message changes nothing.
create table catalog.stock_block (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null,
  ingredient_id uuid not null,
  out boolean not null,
  at timestamptz not null,
  unique (branch_id, item_id, ingredient_id)
);
select platform.register_table('catalog.stock_block', 'both');

create index on catalog.availability (company_id, until) where until is not null;
