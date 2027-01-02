-- What is in a basket not yet sent, and on which paired device it was typed, so that a spare till can take the
-- place of one that broke. Still never synced: it is for the screens of the server that takes the orders.
alter table ordering.unsent_basket add column device_id uuid;
alter table ordering.unsent_basket add column lines jsonb;
create index on ordering.unsent_basket (branch_id, device_id);
-- A sale at the counter has no order until it is paid or held, and is carried over too.
alter table ordering.unsent_basket alter column order_id drop not null;
create unique index on ordering.unsent_basket (branch_id, holder) where order_id is null;
