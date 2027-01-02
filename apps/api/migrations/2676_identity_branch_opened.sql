-- Outlets open less than six months need not show calories yet (Abu Dhabi), so the day of opening is kept.
alter table identity.branch add column opened_on date;
