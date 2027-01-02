-- The key a screen gave a waste, staff meal or batch before sending it. Sent again after a lost answer, it is the same one.
alter table stock.log add column sending_key uuid;
create unique index on stock.log (company_id, sending_key) where sending_key is not null;
