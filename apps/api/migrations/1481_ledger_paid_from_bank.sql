-- A cost paid in full from the bank is kept beside the cheques, for the VAT it claims, and is not one.
alter table ledger.cheque add column transfer boolean not null default false;
