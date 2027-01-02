-- Pictures of the venue, of an area and of a table, for the people who book. A made one waits for the owner.
create table floor.picture (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  subject text not null check (subject in ('venue', 'area', 'table')),
  -- The branch, the area or the table.
  subject_id uuid not null,
  file_id uuid not null,
  alt_en text not null,
  alt_ar text not null,
  position integer not null default 0,
  -- What is seen from the table, not the table itself.
  view boolean not null default false,
  source text not null default 'photo' check (source in ('photo', 'made')),
  status text not null default 'approved' check (status in ('approved', 'waiting')),
  -- People who can be recognised are on it, and the venue says they agreed.
  people_consent boolean not null default false,
  archived_at timestamptz
);
select platform.register_table('floor.picture', 'both');
create index on floor.picture (company_id, branch_id);
