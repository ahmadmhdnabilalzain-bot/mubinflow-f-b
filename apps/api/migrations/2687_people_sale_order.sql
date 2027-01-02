-- Which order a sale and its tips came from, so that a delivery's tip can go to its rider.
alter table people.sale add column order_id uuid;
