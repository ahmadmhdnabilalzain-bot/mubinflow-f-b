-- Headings inside a section, such as "Hot" and "Cold" under "Starters": a name and the dishes under it.
alter table catalog.section add column subgroups jsonb not null default '[]';
