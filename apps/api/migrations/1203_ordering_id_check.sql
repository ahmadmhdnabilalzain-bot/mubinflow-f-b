-- The age the guests at an order were checked for, and by whom. Alcohol and shisha wait for it.
alter table ordering.guest_order add column id_checked_age integer;
alter table ordering.guest_order add column id_checked_by text;
