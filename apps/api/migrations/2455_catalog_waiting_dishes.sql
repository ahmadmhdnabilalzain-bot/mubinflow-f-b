-- Dishes brought in from a file for a menu that is selling. They may not go on it before somebody has checked their
-- allergens, pork and alcohol, so their place on the menu waits here.
create table catalog.waiting_place (
  id uuid primary key,
  company_id uuid not null,
  menu_id uuid not null,
  item_id uuid not null,
  section text not null,
  section_ar text,
  unique (menu_id, item_id)
);
select platform.register_table('catalog.waiting_place', 'both');
