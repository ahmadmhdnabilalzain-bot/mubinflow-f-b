-- A portion put on the scale before it goes out: what the recipe says against what was on the plate.
create table stock.portion_check (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  at timestamptz not null,
  business_day date not null,
  menu_item_id uuid not null,
  ingredient_id uuid not null references stock.ingredient (id),
  expected_qty bigint not null check (expected_qty > 0),
  weighed_qty bigint not null check (weighed_qty >= 0),
  cook_id uuid,
  cook_name text,
  checked_by_name text
);
select platform.register_table('stock.portion_check', 'up', true);
create index on stock.portion_check (branch_id, business_day);
