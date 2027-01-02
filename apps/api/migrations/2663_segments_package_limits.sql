-- What a package does not cover, and when it is good. Each is optional.
alter table segments.package add column excluded_item_ids uuid[] not null default '{}';
alter table segments.package add column limit_per_bill_fils integer;
alter table segments.package add column from_time text;
alter table segments.package add column to_time text;
alter table segments.package add column child_fils integer;

-- Which item was booked, so that a child's pass is told from an adult's.
alter table segments.spot_booking add column menu_item_id uuid;
