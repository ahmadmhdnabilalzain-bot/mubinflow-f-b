-- Suppliers are shown by their Arabic name on Arabic screens.
alter table ledger.bill add column supplier_name_ar text;
