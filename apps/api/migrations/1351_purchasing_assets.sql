-- Equipment on a supplier bill is an asset, written off over these months. Null for everything else.
alter table purchasing.bill_line add column write_off_months integer check (write_off_months between 1 and 120);
