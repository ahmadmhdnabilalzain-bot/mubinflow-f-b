-- A price somebody chose for a line: sending it later does not put the menu's price over it.
alter table ordering.order_line add column price_set boolean not null default false;
