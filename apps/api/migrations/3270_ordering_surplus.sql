-- What is left near closing, offered at its own price for pick-up.
create table ordering.surplus (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  menu_item_id uuid not null,
  price_fils bigint not null check (price_fils >= 0),
  portions integer not null check (portions > 0),
  collect_until timestamptz not null,
  -- Read off the food safety label. Nothing is collected after it.
  use_by timestamptz not null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check (collect_until <= use_by)
);
select platform.register_table('ordering.surplus', 'both');
create index on ordering.surplus (company_id, branch_id, collect_until);

-- Which orders took from which offer. Portions of a cancelled order are free again.
create table ordering.surplus_order (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  surplus_id uuid not null,
  order_id uuid not null,
  qty integer not null check (qty > 0),
  created_at timestamptz not null default now()
);
select platform.register_table('ordering.surplus_order', 'both');
create index on ordering.surplus_order (company_id, surplus_id);
