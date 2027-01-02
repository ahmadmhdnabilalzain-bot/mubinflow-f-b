-- An event is either catering away from the venue, or a private event in one of its rooms or areas.
alter table segments.event add column at_venue boolean not null default false;
alter table segments.event add column area_id uuid;
alter table segments.event add column end_time text;
create index on segments.event (branch_id, day) where area_id is not null;
