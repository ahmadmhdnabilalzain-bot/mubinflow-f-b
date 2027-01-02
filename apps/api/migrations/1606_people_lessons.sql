-- One-minute lessons given to a person after a mistake, or by their manager.
create table people.lesson (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  staff_id uuid not null,
  topic text not null check (topic in ('entry', 'offer', 'allergy')),
  -- What brought it: the cancelled line, or the manager's own request. Giving it twice does nothing.
  source_id uuid not null,
  given_by text,
  given_at timestamptz not null,
  read_at timestamptz,
  unique (company_id, branch_id, source_id)
);
select platform.register_table('people.lesson', 'both');
create index on people.lesson (company_id, staff_id);
