-- An offer that is changed or ended during service still holds for what was ordered while it was on. Ending it
-- sets ended_at. Changing its terms keeps the old ones as an ended row that points at the offer that replaced it.
alter table catalog.promotion add column since timestamptz;
alter table catalog.promotion add column ended_at timestamptz;
alter table catalog.promotion add column replaced_by uuid;
