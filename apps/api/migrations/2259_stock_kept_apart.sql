-- Pork is stored apart, and alcohol where a room is marked for it.
alter table stock.ingredient add column contains_pork boolean not null default false;
alter table stock.place add column keeps text not null default 'any' check (keeps in ('any', 'pork', 'alcohol'));
