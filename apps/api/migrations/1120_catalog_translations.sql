-- Names and descriptions of the menu in further languages. Guests see one only after a person approved it.
create table catalog.translation (
  id uuid primary key,
  company_id uuid not null,
  lang text not null,
  kind text not null check (kind in ('item', 'section', 'group', 'option')),
  target_id uuid not null,
  name text not null,
  description text,
  -- The English it was made from. Once that changes, the translation is not shown until it is looked at again.
  source_name text not null,
  source_description text,
  origin text not null check (origin in ('typed', 'imported', 'machine')),
  approved_at timestamptz,
  approved_by text,
  unique (company_id, lang, kind, target_id)
);
select platform.register_table('catalog.translation', 'both');
