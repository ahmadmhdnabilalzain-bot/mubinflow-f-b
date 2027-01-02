-- What to suggest after a dish, or after anything of a category. No row: nothing is suggested.
create table catalog.upsell (
  id uuid primary key,
  company_id uuid not null,
  -- The dish or the menu section the suggestion follows.
  target_id uuid not null,
  target_kind text not null check (target_kind in ('item', 'section')),
  item_ids uuid[] not null,
  unique (company_id, target_id)
);
select platform.register_table('catalog.upsell', 'both');
