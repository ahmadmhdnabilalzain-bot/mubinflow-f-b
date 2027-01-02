-- What the audit file lists for each purchase: the supplier's tax number and the lines of the bill.
alter table tax.purchase add column supplier_trn text;
alter table tax.purchase add column lines jsonb;
