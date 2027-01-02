-- Job openings and who applied. Applicants' details stay in the cloud and are deleted after a set time.
create table people.opening (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  title text not null,
  job text not null,
  about text not null,
  open boolean not null default true
);
select platform.register_table('people.opening', 'none');

create table people.applicant (
  id uuid primary key,
  company_id uuid not null,
  opening_id uuid not null references people.opening (id),
  name text not null,
  -- Sealed: a telephone number and an email address.
  sealed_phone text not null,
  sealed_email text,
  note text,
  at timestamptz not null,
  status text not null check (status in ('new', 'declined'))
);
select platform.register_table('people.applicant', 'none');
create index on people.applicant (company_id, at);
