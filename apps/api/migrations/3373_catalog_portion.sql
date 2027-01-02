-- How much comes: weight, pieces, for how many, and a photo with a hand or fork for size (docs/EXTRAS.md, E42).
alter table catalog.item
  add column portion_grams integer check (portion_grams > 0),
  add column pieces integer check (pieces > 0),
  add column serves integer check (serves > 0),
  add column size_photo_file_id uuid;
