-- What a printed menu does with a whole section: a line under the title, one price grid with sizes as columns, a
-- frame, the extras told once, a wide picture and one dish shown big.
alter table catalog.section
  add column note text,
  add column note_ar text,
  add column layout text not null default 'list' check (layout in ('list', 'grid', 'framed')),
  add column add_group_id uuid references catalog.option_group (id) on delete set null,
  add column picture_file_id uuid,
  add column featured_item_id uuid references catalog.item (id) on delete set null;
