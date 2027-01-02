-- A tab may be carried over past closing, by a manager who says why. It is asked about again the next night.
alter table nightlife.tab add column kept_day date;
alter table nightlife.tab add column kept_reason text;
