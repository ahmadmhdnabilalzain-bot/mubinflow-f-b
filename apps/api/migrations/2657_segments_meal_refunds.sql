-- Unused prepaid meal money given back to its holder.
alter table segments.meal_movement drop constraint meal_movement_kind_check;
alter table segments.meal_movement add constraint meal_movement_kind_check
  check (kind in ('top_up', 'meal', 'refund', 'bill_paid', 'given_back'));
