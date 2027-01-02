-- What is settled on the next invoice: paused days given back after they passed, and changes of plan inside a period
-- that was already invoiced.
alter table operator.pause add column credited_days integer not null default 0;
alter table operator.subscription add column adjust_fils bigint not null default 0;
