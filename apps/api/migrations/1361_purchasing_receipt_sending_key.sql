-- The key a screen gave a delivery before sending it. Sent again after a lost answer, it is the same delivery.
alter table purchasing.receipt add column sending_key uuid;
create unique index on purchasing.receipt (company_id, sending_key) where sending_key is not null;
