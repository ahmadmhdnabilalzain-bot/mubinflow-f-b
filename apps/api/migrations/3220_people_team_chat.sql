-- Team messages can go to the people on one day's shifts, or back to one person.
alter table people.note add column to_day date;
alter table people.note add column to_user_id uuid;
