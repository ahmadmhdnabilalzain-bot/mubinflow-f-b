-- The venue's own way of doing things, which staff search and the help assistant answers from.
create table people.procedure (
  id uuid primary key,
  company_id uuid not null,
  title text not null,
  body text not null,
  archived boolean not null default false
);
select platform.register_table('people.procedure', 'both');
