-- Bags thinner than the law allows are banned whatever they are made of, so their thickness is written down.
alter table stock.ingredient add column thickness_microns integer check (thickness_microns between 1 and 5000);
