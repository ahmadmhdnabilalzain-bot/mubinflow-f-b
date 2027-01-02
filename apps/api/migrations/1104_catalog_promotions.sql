-- Offers that depend on what else is on the order: buy some and get some, a package per head, and coupons.
create table catalog.promotion (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  kind text not null check (kind in ('buy_get', 'package', 'coupon')),
  -- What has to be on the order, and how many. Empty for a coupon.
  buy_item_ids uuid[] not null default '{}',
  buy_qty integer not null default 1 check (buy_qty >= 1),
  -- What gets cheaper. Empty on a coupon means everything.
  get_item_ids uuid[] not null default '{}',
  get_qty integer not null default 1 check (get_qty >= 1),
  -- Basis points off. 10000 is free. Or an amount off the whole, for a coupon.
  percent_off integer not null default 10000 check (percent_off between 0 and 10000),
  amount_off integer check (amount_off > 0),
  -- A coupon works only when this is typed on the order.
  code text,
  max_per_order integer check (max_per_order >= 1),
  max_per_day integer check (max_per_day >= 1),
  max_total integer check (max_total >= 1),
  -- Whether a dish can have another offer on top of this one.
  stackable boolean not null default false,
  priority integer not null default 0,
  branch_ids uuid[],
  channels text[] not null default '{}',
  schedule jsonb,
  status text not null default 'active' check (status in ('active', 'archived')),
  check (kind = 'coupon' or cardinality(buy_item_ids) > 0),
  check (kind <> 'coupon' or code is not null)
);
select platform.register_table('catalog.promotion', 'both');

-- The codes typed on an order.
create table catalog.order_code (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  code text not null,
  unique (branch_id, order_id, code)
);
select platform.register_table('catalog.order_code', 'up');

-- Which discounts of an order come from a promotion, and how often each was used: the caps count these.
create table catalog.promotion_use (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  promotion_id uuid not null,
  order_id uuid not null,
  -- The day it was used, in the UAE.
  used_on date not null,
  times integer not null check (times >= 0),
  discount_ids uuid[] not null default '{}',
  unique (branch_id, order_id, promotion_id)
);
select platform.register_table('catalog.promotion_use', 'up');
create index on catalog.promotion_use (company_id, promotion_id, used_on);
