-- What staff have already got ready for the occasion of a booking.
alter table reservations.reservation add column occasion_done text[] not null default '{}';
