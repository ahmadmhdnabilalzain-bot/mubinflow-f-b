-- What the menu rules ask of a dish beyond its calories and marks. Research 02 §3.1.
alter table catalog.item
  -- The evidence behind the calorie figure (Dubai asks that it is kept).
  add column calorie_evidence_file_id uuid,
  -- A dish for children: Abu Dhabi asks that half of them are healthy options.
  add column for_children boolean not null default false,
  -- The health authority's approval of a healthy option's recipe. Cleared when the recipe changes.
  add column healthy_approved_on date,
  add column healthy_approval_ref text,
  -- Abu Dhabi's Nutri-Mark for packaged goods, where the product has one.
  add column nutri_mark text check (nutri_mark in ('a', 'b', 'c', 'd', 'e'));
