-- Several proposals wait for each dish, and every made picture keeps where it came from.
alter table catalog.picture_draft
  drop constraint picture_draft_company_id_item_id_key,
  add column provider text,
  add column model text,
  add column style text,
  add column style_version integer,
  -- The venue's own photo, when the proposal is that photo improved.
  add column source_file_id uuid;
create index on catalog.picture_draft (company_id, item_id);

alter table catalog.picture
  add column provider text,
  add column model text,
  add column style text,
  add column style_version integer,
  add column source_file_id uuid;
