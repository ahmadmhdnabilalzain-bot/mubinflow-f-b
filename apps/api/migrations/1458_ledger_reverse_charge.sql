-- Kept with a bill so that a credit on it gives back its share.
alter table ledger.bill add column rc_vat_fils bigint not null default 0;
alter table ledger.bill add column rc_recoverable_fils bigint not null default 0;
