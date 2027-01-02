-- How UAE menus price a dish beyond one figure per portion or kilogram.
alter table catalog.item
  -- How a price by weight is shown and typed. It is always stored per kilogram.
  add column price_unit text not null default 'kg' check (price_unit in ('kg', '100g')),
  -- Portions that have to be taken together, such as a platter for two.
  add column min_qty integer not null default 1 check (min_qty between 1 and 50),
  add column per_person boolean not null default false,
  -- "Market price": set for the day, typed on the till until it is.
  add column market_price boolean not null default false;

create table catalog.day_price (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null references catalog.item (id) on delete cascade,
  business_day date not null,
  price_fils bigint not null check (price_fils > 0),
  unique (branch_id, item_id, business_day)
);
select platform.register_table('catalog.day_price', 'both');
