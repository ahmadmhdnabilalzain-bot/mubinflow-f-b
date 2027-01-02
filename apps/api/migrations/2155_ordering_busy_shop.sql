-- A busy kitchen slows the shop down instead of only stopping it: longer times and fewer orders a quarter of an hour.
alter table ordering.shop add column busy boolean not null default false;
