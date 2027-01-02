-- A guest who had paid something moved to something that asks for more. Until that is paid, this is the booking they
-- had: letting the raise lapse puts it back and touches nothing of what was paid.
alter table reservations.reservation add column before_raise jsonb;
