-- VAT the business declares on itself, and what of it is claimed back. Also the VAT inside fees taken out of payouts.
alter table tax.purchase add column reverse_charge text check (reverse_charge in ('goods_import', 'services'));
alter table tax.purchase add column rc_vat_fils bigint not null default 0;
alter table tax.purchase add column rc_recoverable_fils bigint not null default 0;
alter table tax.purchase drop constraint purchase_source_type_check;
alter table tax.purchase add constraint purchase_source_type_check
  check (source_type in ('bill', 'supplier_credit', 'expense', 'settlement'));
