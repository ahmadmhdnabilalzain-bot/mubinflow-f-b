-- Batches are shown by their Arabic names on Arabic screens.
alter table compliance.batch add column supplier_name_ar text, add column ingredient_name_ar text;
