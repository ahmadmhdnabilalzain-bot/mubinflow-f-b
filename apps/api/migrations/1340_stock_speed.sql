-- Screens ask, for each ingredient, whether a branch ever stocked it and what its last delivery cost. Both were found
-- by reading every movement there is: millions after two years of a busy venue.
create index movement_stocked on stock.movement (branch_id, ingredient_id, kind);
create index movement_last on stock.movement (ingredient_id, kind, at desc);
