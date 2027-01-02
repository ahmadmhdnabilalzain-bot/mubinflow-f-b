-- A minimum spend agreed for an ordinary booking is held by the same record as a VIP table of a night, so that what is
-- missing is charged, topped up and counted by one piece of code. Such a record has no night.
alter table nightlife.vip_booking alter column event_id drop not null;
alter table nightlife.vip_booking add column reservation_id uuid;
create index on nightlife.vip_booking (company_id, reservation_id) where reservation_id is not null;
