-- The deposit rule as it was when the guest booked: later changes of the rules do not change what they agreed to.
alter table reservations.reservation add column deposit_terms jsonb;
