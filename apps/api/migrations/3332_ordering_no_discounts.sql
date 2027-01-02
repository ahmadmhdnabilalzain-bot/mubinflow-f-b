-- Kept on the line as it was sold, so that no later change of the dish moves money on an open bill.
alter table ordering.order_line add column no_discounts boolean not null default false;
