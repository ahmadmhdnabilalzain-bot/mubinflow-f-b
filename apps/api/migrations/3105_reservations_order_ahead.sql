-- Food and drinks ordered and paid with a booking.
alter table reservations.reservation
  add column ahead_order_id uuid,
  -- What was paid ahead. It counts towards the minimum spend.
  add column ahead_fils bigint not null default 0,
  -- The refund rule the guest accepted before paying: {"freeHours": 24 or null, "acceptedAt": "..."}.
  add column ahead_rule jsonb;
create index on reservations.reservation (company_id, ahead_order_id) where ahead_order_id is not null;
