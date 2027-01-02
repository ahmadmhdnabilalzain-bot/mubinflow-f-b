-- A picture a computer made, waiting for a person to approve or refuse it. Guests never see one from here.
create table catalog.picture_draft (
  id uuid primary key,
  company_id uuid not null,
  item_id uuid not null references catalog.item (id) on delete cascade,
  file_id uuid not null,
  unique (company_id, item_id)
);
select platform.register_table('catalog.picture_draft', 'both');
