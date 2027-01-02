-- A fee that is not charged for a stretch of days, and Sharjah's limit on food a hotel gives away.
alter table tax.fee_profile
  add column relief_from date,
  add column relief_to date check (relief_to is null or relief_to >= relief_from),
  add column free_food_allowance_bp integer check (free_food_allowance_bp between 0 and 10000);
