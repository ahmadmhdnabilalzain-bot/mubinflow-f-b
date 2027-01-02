-- Who saved the order from a screen, to name them when an equal one is about to be made.
alter table purchasing.order add column sent_by_name text;
