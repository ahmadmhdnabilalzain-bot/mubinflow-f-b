-- A new colleague's first shift: short tasks, most of them seen by themselves, and a manager's signature. Only added.
create table people.first_day (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  staff_id uuid not null references people.staff (id),
  started_by text not null,
  started_at timestamptz not null
);
select platform.register_table('people.first_day', 'both', true);
-- One per person and branch is kept by the use case: a unique index could stop sync.
create index on people.first_day (company_id, branch_id, staff_id);

create table people.first_day_tick (
  -- Made from the first day and the task, so that two taps are one tick.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  first_day_id uuid not null references people.first_day (id),
  task text not null,
  by_name text not null,
  at timestamptz not null,
  unique (company_id, branch_id, first_day_id, task)
);
select platform.register_table('people.first_day_tick', 'both', true);

create table people.first_day_signoff (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  first_day_id uuid not null references people.first_day (id),
  by_user_id uuid not null,
  by_name text not null,
  at timestamptz not null,
  unique (company_id, branch_id, first_day_id)
);
select platform.register_table('people.first_day_signoff', 'both', true);
