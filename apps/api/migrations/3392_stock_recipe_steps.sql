-- The steps of a dish written again for cooks who read another language. source keeps the method they were written
-- from, so that steps of an older recipe are never shown.
create table stock.recipe_steps (
  id uuid primary key,
  company_id uuid not null,
  menu_item_id uuid not null,
  language text not null,
  text text not null,
  source text not null,
  by_name text not null,
  unique (company_id, menu_item_id, language)
);
select platform.register_table('stock.recipe_steps', 'both');
