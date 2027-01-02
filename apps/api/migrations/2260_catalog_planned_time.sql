-- A planned change may wait for a time of day, such as Friday 18:00, and not only for the start of a day.
alter table catalog.planned_change add column at_time time;
