-- What real menus say beside a dish: its number, how many it serves, until when it is new, from when it is served,
-- where a drink is from, its kind and strength, protein, raw food, and that no discount applies.
alter table catalog.item
  add column dish_number integer check (dish_number between 1 and 9999),
  add column serves integer check (serves between 1 and 100),
  add column new_until date,
  add column served_from text check (served_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column available_from date,
  add column origin_country text check (origin_country ~ '^[A-Z]{2}$'),
  add column drink_style text,
  add column drink_style_ar text,
  add column abv_bp integer check (abv_bp between 0 and 10000),
  add column protein_g integer check (protein_g between 0 and 2000),
  add column raw boolean not null default false,
  add column no_discounts boolean not null default false;

-- "Make it double +25": an extra written on the menu itself, not only asked when ordering.
alter table catalog.option_group add column on_menu boolean not null default false;
