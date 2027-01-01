-- Waiter sections: a named group of tables, and who serves it on a given day and shift.
create table floor.section (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  table_ids uuid[] not null default '{}',
  archived_at timestamptz
);
select platform.register_table('floor.section', 'both');
create index on floor.section (company_id, branch_id);

create table floor.section_assignment (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  section_id uuid not null references floor.section (id),
  day date not null,
  shift text not null check (shift in ('morning', 'afternoon', 'evening')),
  -- The person. Empty when the section was taken away again.
  user_id uuid,
  unique (company_id, section_id, day, shift)
);
select platform.register_table('floor.section_assignment', 'both');
create index on floor.section_assignment (company_id, branch_id, day);
