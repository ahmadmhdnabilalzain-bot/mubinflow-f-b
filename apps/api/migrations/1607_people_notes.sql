-- Short notes between staff, and what a model made of them in a reader's language.
create table people.note (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  from_user_id uuid,
  from_name text not null,
  -- Empty: for everyone.
  to_job text,
  lang text not null,
  body text not null,
  at timestamptz not null
);
select platform.register_table('people.note', 'both');
create index on people.note (company_id, branch_id, at);

create table people.note_translation (
  -- Made from note and language, so two readers asking at once keep one.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  note_id uuid not null references people.note (id),
  lang text not null,
  body text not null,
  unique (company_id, branch_id, note_id, lang)
);
select platform.register_table('people.note_translation', 'both');
