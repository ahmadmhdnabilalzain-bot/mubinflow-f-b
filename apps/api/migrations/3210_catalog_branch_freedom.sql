-- What head office lets a branch change about the company's menu, and what the branch changed.

create table catalog.branch_freedom (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- How far the branch may move a price from the company's, up or down. 0: not at all.
  price_band_bp integer not null default 0 check (price_band_bp between 0 and 5000),
  may_hide boolean not null default false,
  unique (company_id, branch_id)
);
select platform.register_table('catalog.branch_freedom', 'both');

create table catalog.branch_item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null,
  price_fils integer check (price_fils >= 0),
  hidden boolean not null default false,
  unique (company_id, branch_id, item_id)
);
select platform.register_table('catalog.branch_item', 'both');
