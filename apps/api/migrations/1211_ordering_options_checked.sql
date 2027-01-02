-- Whether the allergens of a question's choices have been checked: only then may a menu call a dish free of one.
alter table catalog.option_group add column allergens_checked boolean not null default false;
