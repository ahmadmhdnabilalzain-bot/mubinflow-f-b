-- What a kitchen item is in the store room, so that sending it moves stock from the kitchen to the branch.
alter table segments.supply_item add column ingredient_id uuid;
-- Milli base units of the ingredient in one unit of the item: a 20 kg sack is 20000000.
alter table segments.supply_item add column unit_qty bigint check (unit_qty > 0);
alter table segments.internal_order add column transfer_id uuid;
