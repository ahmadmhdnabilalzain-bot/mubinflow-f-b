-- Imports and services on which the business declares the VAT itself: the supplier charges none.
alter table purchasing.bill add column reverse_charge text check (reverse_charge in ('goods_import', 'services'));
