-- Messages to the team. A message for one branch reaches that branch's server, one for everybody reaches all.
create table people.announcement (
  id uuid primary key,
  company_id uuid not null,
  -- Empty: every branch.
  branch_id uuid,
  job text,
  -- [{lang, title, body}]
  texts jsonb not null,
  created_by uuid,
  created_by_name text not null,
  created_at timestamptz not null,
  withdrawn_at timestamptz
);
select platform.register_table('people.announcement', 'both');

-- Who has read what. No foreign keys: a venue gets every reading, also of messages that stay elsewhere.
create table people.announcement_read (
  id uuid primary key,
  company_id uuid not null,
  announcement_id uuid not null,
  staff_id uuid not null,
  at timestamptz not null,
  unique (company_id, announcement_id, staff_id)
);
select platform.register_table('people.announcement_read', 'both', true);
