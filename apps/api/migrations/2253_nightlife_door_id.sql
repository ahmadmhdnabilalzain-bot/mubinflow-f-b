-- The age the door accepted from an ID, so that the bar does not ask the same guest again.
alter table nightlife.admission add column id_age integer check (id_age > 0);
