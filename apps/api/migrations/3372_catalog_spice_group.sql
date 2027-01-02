-- A group of choices that asks how hot, lowest first, so that a guest's phone can remember the answer (docs/EXTRAS.md, E44).
alter table catalog.option_group add column spice boolean not null default false;
