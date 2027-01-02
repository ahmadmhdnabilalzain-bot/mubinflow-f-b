-- The key a screen gave a purchase order before sending it. Sent again after a lost answer, it is the same order.
alter table purchasing.order add column sending_key uuid;
create unique index on purchasing.order (company_id, sending_key) where sending_key is not null;
