-- A draft can start from a supplier's e-invoice as well as from a picture; an e-invoice has no file.
alter table purchasing.bill_draft alter column file_id drop not null;
alter table purchasing.bill_draft alter column file_mime drop not null;
alter table purchasing.bill_draft add column einvoice_id uuid;
