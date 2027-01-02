-- A change to a recipe can be set to start on a day. Empty means it has applied since it was saved.
alter table stock.recipe_version add column effective_from date;
-- Versions are only added. A change called off before its day is a later row that says so.
alter table stock.recipe_version add column withdrawn boolean not null default false;
