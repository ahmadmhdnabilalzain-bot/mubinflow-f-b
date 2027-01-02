-- The book the cooks read: photos of a dish as it should look, and the mark that a recipe is approved and locked.
create table stock.recipe_photo (
  id uuid primary key,
  company_id uuid not null,
  menu_item_id uuid not null,
  file_id uuid not null,
  unique (company_id, menu_item_id, file_id)
);
select platform.register_table('stock.recipe_photo', 'both');

create table stock.recipe_approval (
  id uuid primary key,
  company_id uuid not null,
  menu_item_id uuid not null,
  approved_by text not null,
  approved_at timestamptz not null,
  unique (company_id, menu_item_id)
);
select platform.register_table('stock.recipe_approval', 'both');
