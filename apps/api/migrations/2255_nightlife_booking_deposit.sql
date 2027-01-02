-- A deposit taken for a VIP table belongs to its booking, so the table's bill offers it first.
alter table nightlife.vip_booking
  add column deposit_payment_id uuid,
  add column deposit_fils bigint not null default 0;
