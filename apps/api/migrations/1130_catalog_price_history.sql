-- Price history also tells of prices that belong to a branch, a channel or a time of day, of surcharges in set menus,
-- and of changes that were planned ahead: those carry the name of whoever planned them.
alter table catalog.price_change add column place jsonb;
alter table catalog.price_change drop constraint price_change_source_check;
alter table catalog.price_change
  add constraint price_change_source_check check (source in ('edit', 'bulk', 'import', 'offer', 'planned'));
