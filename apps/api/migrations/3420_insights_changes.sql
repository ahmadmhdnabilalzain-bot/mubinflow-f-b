-- Before and after: changes that the system cannot see by itself, such as new opening hours, noted by a person so that
-- they can be judged a month later.
create table insights.change_note (
  id uuid primary key,
  company_id uuid not null,
  -- Null: every branch.
  branch_id uuid,
  kind text not null check (kind in ('menu', 'hours', 'staff', 'other')),
  title text not null,
  -- The first day things were different.
  day date not null,
  by_name text not null,
  removed boolean not null default false
);
select platform.register_table('insights.change_note', 'both');
create index on insights.change_note (company_id, day);
