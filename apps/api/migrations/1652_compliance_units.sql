-- So that quantities of a batch are shown and typed in kilos, litres or pieces.
alter table compliance.batch add column base_unit text check (base_unit in ('g', 'ml', 'pc'));
