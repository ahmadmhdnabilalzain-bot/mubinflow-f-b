-- Allergens a dish carries in one branch because the kitchen there is using something else than usual.
-- They are only ever added to what the menu says.
create table catalog.stock_allergen (
  -- Made from branch and item, so two servers write one row.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null,
  allergens text[] not null default '{}',
  unique (branch_id, item_id)
);
select platform.register_table('catalog.stock_allergen', 'both');
