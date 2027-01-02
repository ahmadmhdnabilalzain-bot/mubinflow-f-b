-- What somebody in a booked party must not eat. Goes onto their order when they sit down.
alter table reservations.reservation add column allergies text[] not null default '{}';
