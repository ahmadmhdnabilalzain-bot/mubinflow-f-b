-- A day off given for a rest day or public holiday that was worked and not paid extra (Decree-Law 33/2021). Only added.
create table people.substitute_day (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  worked_on date not null,
  given_on date not null,
  recorded_by text not null,
  recorded_at timestamptz not null
);
select platform.register_table('people.substitute_day', 'both', true);
create index on people.substitute_day (company_id, staff_id);

-- Leave of a kind the company added itself. Name and pay are kept as they were when the leave was recorded.
alter table people.leave_request add column type_id uuid;
alter table people.leave_request add column type_name text;
alter table people.leave_request add column type_name_ar text;
alter table people.leave_request add column type_paid text check (type_paid in ('full', 'half', 'unpaid'));
