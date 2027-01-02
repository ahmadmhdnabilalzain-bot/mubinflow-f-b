-- The id a till gave a tapped item, so that a basket sent again after a lost answer is not taken twice.
alter table ordering.order_line add column client_key uuid;
create index on ordering.order_line (client_key) where client_key is not null;
