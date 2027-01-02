-- What repair or replace needs: when a machine was bought, what a new one costs, and what each repair took.
alter table compliance.equipment
  add column bought_on date,
  add column new_price_fils bigint check (new_price_fils > 0),
  add column life_years integer check (life_years between 1 and 50);

alter table compliance.equipment_event
  add column cost_fils bigint check (cost_fils >= 0),
  add column days_out integer check (days_out between 0 and 366);
