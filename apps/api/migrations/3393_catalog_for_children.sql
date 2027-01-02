-- A dish for children: shown on their picture menu and cooked before the grown-ups'.
alter table catalog.item add column for_children boolean not null default false;
