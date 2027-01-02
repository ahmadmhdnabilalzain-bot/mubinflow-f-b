-- The call card has to say what the party booked for cannot eat, not only the caller.
alter table inbox.booking add column allergies text[] not null default '{}';
