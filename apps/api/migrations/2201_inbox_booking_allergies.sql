-- The call window shows what a booking says its party cannot eat.
alter table inbox.booking add column allergies text[] not null default '{}';
